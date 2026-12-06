#!/usr/bin/env python3
"""
Folio scanner agent for Raspberry Pi.

Captures a document with the Pi camera and uploads it to the dashboard's
POST /api/scan endpoint, where it appears on Live capture in real time.

Captures are written to a local queue folder first and uploaded from there,
so nothing is lost if the network or the dashboard is down: the agent keeps
retrying until the upload is accepted.

Triggers (pick one with --trigger):
  button    press a push button wired to a GPIO pin (default pin 17)
  key       press Enter in the terminal
  interval  capture every N seconds
  watch     no camera: upload any image dropped into a folder
Testing:
  --once FILE [FILE...]   upload existing image files and exit

Only the Python standard library is needed for uploading. The camera uses
Picamera2 (python3-picamera2) if installed, otherwise the rpicam-still /
libcamera-still command. The button uses gpiozero (python3-gpiozero).
"""

from __future__ import annotations

import argparse
import json
import logging
import mimetypes
import os
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path

log = logging.getLogger("scanner")

IMAGE_TYPES = {".jpg", ".jpeg", ".png", ".webp", ".pdf"}
MAX_BYTES = 15 * 1024 * 1024  # the dashboard rejects larger files
PERMANENT_HTTP_ERRORS = {400, 413, 415}  # retrying won't help


# --------------------------------------------------------------------------- upload


def build_multipart(fields: dict[str, str], file_field: str, path: Path) -> tuple[bytes, str]:
    boundary = f"----folio{uuid.uuid4().hex}"
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    parts: list[bytes] = []
    for name, value in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
        )
    parts.append(
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{file_field}"; filename="{path.name}"\r\n'
            f"Content-Type: {mime}\r\n\r\n"
        ).encode()
        + path.read_bytes()
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


class PermanentError(Exception):
    """The dashboard rejected the file; retrying won't change that."""


# Extraction schema to request (id or name); empty means the dashboard's active schema.
SCHEMA = ""
# Device key from the dashboard's Devices screen; it decides which workspace scans go to.
KEY = ""


def upload(server: str, device_id: str, path: Path, timeout: float = 60) -> dict:
    fields = {"deviceId": device_id}
    if SCHEMA:
        fields["schema"] = SCHEMA
    body, content_type = build_multipart(fields, "image", path)
    headers = {"Content-Type": content_type, "User-Agent": "folio-scanner-agent/1.0"}
    if KEY:
        headers["Authorization"] = f"Bearer {KEY}"
    req = urllib.request.Request(
        f"{server.rstrip('/')}/api/scan",
        data=body,
        method="POST",
        headers=headers,
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as err:
        detail = err.read().decode(errors="replace")[:300]
        if err.code == 401:
            # Kept in the queue: it uploads once a valid key is set and the agent restarts.
            raise ConnectionError(f"HTTP 401: the device key is missing, invalid or revoked. Create one on the dashboard's Devices screen and pass --key. {detail}") from err
        if err.code in PERMANENT_HTTP_ERRORS:
            raise PermanentError(f"HTTP {err.code}: {detail}") from err
        raise ConnectionError(f"HTTP {err.code}: {detail}") from err


class Uploader(threading.Thread):
    """Uploads queued files oldest-first, retrying with backoff while the server is unreachable."""

    def __init__(self, server: str, device_id: str, queue_dir: Path):
        super().__init__(daemon=True, name="uploader")
        self.server = server
        self.device_id = device_id
        self.queue_dir = queue_dir
        self.failed_dir = queue_dir / "failed"
        self.wake = threading.Event()
        self.stopping = threading.Event()

    def pending(self) -> list[Path]:
        files = [p for p in self.queue_dir.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_TYPES]
        return sorted(files, key=lambda p: p.name)

    def run(self) -> None:
        backoff = 2.0
        while not self.stopping.is_set():
            files = self.pending()
            if not files:
                self.wake.wait(timeout=30)
                self.wake.clear()
                continue
            path = files[0]
            try:
                result = upload(self.server, self.device_id, path)
                path.unlink(missing_ok=True)
                backoff = 2.0
                log.info("Uploaded %s → %s (%s/live-capture)", path.name, result.get("jobId", "?"), self.server)
            except PermanentError as err:
                self.failed_dir.mkdir(exist_ok=True)
                shutil.move(str(path), self.failed_dir / path.name)
                log.error("Rejected %s, moved to %s: %s", path.name, self.failed_dir, err)
            except (OSError, ConnectionError) as err:  # URLError is an OSError
                log.warning("Upload of %s failed (%s). Retrying in %.0fs; %d queued.", path.name, err, backoff, len(files))
                self.stopping.wait(backoff)
                backoff = min(backoff * 2, 60.0)


def enqueue(src: Path, queue_dir: Path, uploader: Uploader | None, move: bool = False) -> Path | None:
    """Copy (or move) a finished capture into the queue under a sortable name."""
    if src.stat().st_size > MAX_BYTES:
        log.error("%s is larger than 15 MB; the dashboard would reject it. Skipped.", src.name)
        return None
    name = f"{datetime.now():%Y%m%d-%H%M%S-%f}-{src.name}"
    tmp = queue_dir / f".{name}.part"
    (shutil.move if move else shutil.copyfile)(str(src), tmp)
    dest = queue_dir / name
    tmp.rename(dest)  # atomic: the uploader never sees a half-written file
    if uploader:
        uploader.wake.set()
    return dest


# --------------------------------------------------------------------------- camera


class Camera:
    """Picamera2 if available, otherwise the rpicam-still / libcamera-still command."""

    def __init__(self, width: int, height: int, quality: int, autofocus: bool):
        self.width, self.height, self.quality, self.autofocus = width, height, quality, autofocus
        self.picam = None
        self.command: str | None = None
        try:
            from picamera2 import Picamera2  # type: ignore

            self.picam = Picamera2()
            config = self.picam.create_still_configuration(main={"size": (width, height)})
            self.picam.configure(config)
            self.picam.options["quality"] = quality
            self.picam.start()
            time.sleep(1.5)  # let exposure and white balance settle
            log.info("Camera ready (Picamera2, %dx%d)", width, height)
        except Exception as err:  # not installed, or no camera attached
            self.picam = None
            self.command = shutil.which("rpicam-still") or shutil.which("libcamera-still")
            if not self.command:
                raise RuntimeError(
                    "No camera available. Install python3-picamera2 (sudo apt install python3-picamera2) "
                    f"and check the camera cable. Picamera2 said: {err}"
                ) from err
            log.info("Camera ready (%s, %dx%d)", Path(self.command).name, width, height)

    def capture(self, dest: Path) -> None:
        if self.picam is not None:
            if self.autofocus:
                try:
                    self.picam.autofocus_cycle()  # Camera Module 3 and other AF cameras
                except Exception:
                    pass  # fixed-focus camera
            self.picam.capture_file(str(dest))
        else:
            cmd = [self.command, "-n", "-t", "1500", "-o", str(dest),
                   "--width", str(self.width), "--height", str(self.height), "-q", str(self.quality)]
            if self.autofocus:
                cmd += ["--autofocus-on-capture"]
            subprocess.run(cmd, check=True, capture_output=True, timeout=30)

    def close(self) -> None:
        if self.picam is not None:
            self.picam.stop()
            self.picam.close()


# --------------------------------------------------------------------------- triggers


def make_capture(camera: Camera, work_dir: Path, queue_dir: Path, uploader: Uploader):
    lock = threading.Lock()

    def capture() -> None:
        if not lock.acquire(blocking=False):
            log.info("Already capturing; ignored.")
            return
        try:
            shot = work_dir / f"scan-{datetime.now():%Y%m%d-%H%M%S}.jpg"
            log.info("Capturing…")
            camera.capture(shot)
            dest = enqueue(shot, queue_dir, uploader, move=True)
            if dest:
                log.info("Captured %s (%d KB), queued for upload", dest.name, dest.stat().st_size // 1024)
        except Exception as err:
            log.error("Capture failed: %s", err)
        finally:
            lock.release()

    return capture


def watch_folder(folder: Path, queue_dir: Path, uploader: Uploader, stop: threading.Event) -> None:
    """Upload every new image that appears in `folder` once it stops growing."""
    folder.mkdir(parents=True, exist_ok=True)
    sizes: dict[Path, int] = {}
    log.info("Watching %s for new images", folder)
    while not stop.is_set():
        for path in folder.iterdir():
            if not path.is_file() or path.suffix.lower() not in IMAGE_TYPES:
                continue
            size = path.stat().st_size
            if sizes.get(path) == size and size > 0:  # unchanged since last look: finished writing
                sizes.pop(path)
                if enqueue(path, queue_dir, uploader, move=True):
                    log.info("Queued %s", path.name)
            else:
                sizes[path] = size
        stop.wait(1.0)


# --------------------------------------------------------------------------- main


def main() -> int:
    env = os.environ.get
    p = argparse.ArgumentParser(description="Capture documents on a Raspberry Pi and send them to the Folio dashboard.")
    p.add_argument("--server", default=env("FOLIO_SERVER", "http://localhost:3001"), help="dashboard URL, e.g. http://192.168.1.20:3001 (env FOLIO_SERVER)")
    p.add_argument("--device-id", default=env("FOLIO_DEVICE_ID", socket.gethostname()), help="name shown in the dashboard (env FOLIO_DEVICE_ID, default: hostname)")
    p.add_argument("--key", default=env("FOLIO_KEY", ""), help="device key from the dashboard's Devices screen (env FOLIO_KEY), required")
    p.add_argument("--schema", default=env("FOLIO_SCHEMA", ""), help="extraction schema id or name, e.g. Invoice (env FOLIO_SCHEMA, default: the dashboard's active schema)")
    p.add_argument("--trigger", choices=["button", "key", "interval", "watch"], default=env("FOLIO_TRIGGER", "key"), help="what starts a capture (env FOLIO_TRIGGER)")
    p.add_argument("--button-pin", type=int, default=int(env("FOLIO_BUTTON_PIN", "17")), help="GPIO (BCM) pin of the capture button (env FOLIO_BUTTON_PIN)")
    p.add_argument("--interval", type=float, default=float(env("FOLIO_INTERVAL", "30")), help="seconds between captures for --trigger interval")
    p.add_argument("--watch-dir", type=Path, default=Path(env("FOLIO_WATCH_DIR", "~/scans/inbox")).expanduser(), help="folder to watch for --trigger watch")
    p.add_argument("--queue-dir", type=Path, default=Path(env("FOLIO_QUEUE_DIR", "~/scans/queue")).expanduser(), help="where captures wait until uploaded")
    p.add_argument("--width", type=int, default=int(env("FOLIO_WIDTH", "3280")))
    p.add_argument("--height", type=int, default=int(env("FOLIO_HEIGHT", "2464")))
    p.add_argument("--quality", type=int, default=int(env("FOLIO_QUALITY", "90")), help="JPEG quality 1-100")
    p.add_argument("--no-autofocus", action="store_true", help="skip the autofocus cycle before each capture")
    p.add_argument("--once", nargs="+", type=Path, metavar="FILE", help="upload these files and exit (no camera)")
    args = p.parse_args()
    global SCHEMA, KEY
    SCHEMA = args.schema.strip()
    KEY = args.key.strip()
    if not KEY:
        print("No device key. Create one on the dashboard's Devices screen, then pass --key or set FOLIO_KEY.", file=sys.stderr)
        return 2

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")

    if args.once:
        failures = 0
        for path in args.once:
            try:
                result = upload(args.server, args.device_id, path)
                print(f"{path.name}: {result.get('jobId')} → {args.server}/live-capture")
            except Exception as err:
                failures += 1
                print(f"{path.name}: failed: {err}", file=sys.stderr)
        return 1 if failures else 0

    args.queue_dir.mkdir(parents=True, exist_ok=True)
    work_dir = args.queue_dir / "capturing"
    work_dir.mkdir(exist_ok=True)

    uploader = Uploader(args.server, args.device_id, args.queue_dir)
    uploader.start()
    queued = len(uploader.pending())
    log.info("Device %r → %s%s", args.device_id, args.server, f" ({queued} queued from before)" if queued else "")

    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())

    camera: Camera | None = None
    try:
        if args.trigger == "watch":
            watch_folder(args.watch_dir, args.queue_dir, uploader, stop)
            return 0

        camera = Camera(args.width, args.height, args.quality, autofocus=not args.no_autofocus)
        capture = make_capture(camera, work_dir, args.queue_dir, uploader)

        if args.trigger == "button":
            from gpiozero import Button  # type: ignore

            button = Button(args.button_pin, bounce_time=0.15)
            button.when_pressed = lambda: threading.Thread(target=capture, daemon=True).start()
            log.info("Press the button on GPIO %d to scan. Ctrl+C to quit.", args.button_pin)
            stop.wait()
        elif args.trigger == "interval":
            log.info("Capturing every %.0fs. Ctrl+C to quit.", args.interval)
            while not stop.is_set():
                capture()
                stop.wait(args.interval)
        else:
            log.info("Press Enter to scan, or type q and Enter to quit.")
            while not stop.is_set():
                line = sys.stdin.readline()
                if not line or line.strip().lower() in {"q", "quit", "exit"}:
                    break
                capture()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        uploader.stopping.set()
        uploader.wake.set()
        if camera:
            camera.close()
        left = len(uploader.pending())
        if left:
            log.info("%d capture(s) still queued in %s; they upload next time the agent runs.", left, args.queue_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
