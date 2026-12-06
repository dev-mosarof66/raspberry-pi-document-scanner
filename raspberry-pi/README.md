# Raspberry Pi scanner agent

`scanner_agent.py` runs on the Raspberry Pi. Each time you trigger a capture, it
takes a photo with the Pi camera and uploads it to the dashboard. The scan shows
up on **Live capture** and moves through the processing steps until the finished
document appears in **Documents**.

```
Pi camera ──► scanner_agent.py ──► POST /api/scan ──► dashboard (Live capture)
                 │
                 └── ~/scans/queue   captures wait here until the upload succeeds
```

If the Wi-Fi or the dashboard is down, captures stay in the queue folder and
upload automatically once the dashboard is reachable again.

## What you need

- A Raspberry Pi with Raspberry Pi OS (Bookworm or newer) and a Pi camera module
- The Pi and the computer running the dashboard on the same network
- Optional: a push button between a GPIO pin (default **GPIO 17**, physical pin 11) and ground

## 1. Find the dashboard address

On the computer running the dashboard, `npm run dev` prints a **Network** line, for example:

```
- Network:       http://10.29.217.7:3001
```

That is the address the Pi uses. Check it from the Pi:

```bash
curl -s http://10.29.217.7:3001/api/jobs | head -c 100
```

A `{"error":"Sign in to continue."}` reply means the Pi can reach the dashboard.

### Create a device key

Each device authenticates with a key for your workspace. On the dashboard, open
**Devices**, enter a name for the Pi and choose **Create key**. Copy the key
(it starts with `folio_`); it is shown only once. Revoke it there if the Pi is
lost, and the Pi stops uploading straight away.

If this hangs, the computer's firewall is blocking port 3001, or the two
devices are on different networks.

## 2. Set up the Pi

```bash
sudo apt update
sudo apt install -y python3-picamera2 python3-gpiozero

# Check the camera works
rpicam-still -o test.jpg

# Copy the agent over (run this on the dashboard computer, or use a USB stick)
scp raspberry-pi/scanner_agent.py <user>@<pi-address>:~/folio/
```

## 3. Try it

Replace the address with your dashboard's Network address, and open Live capture
on the dashboard so you can watch scans arrive.

```bash
cd ~/folio

# Press Enter to scan
python3 scanner_agent.py --server http://10.29.217.7:3001 --key folio_XXXX --device-id "Scanner Pi 01"

# Or use the push button on GPIO 17
python3 scanner_agent.py --server http://10.29.217.7:3001 --key folio_XXXX --device-id "Scanner Pi 01" --trigger button

# Or upload an existing photo, no camera needed
python3 scanner_agent.py --server http://10.29.217.7:3001 --key folio_XXXX --once test.jpg
```

| Option | Environment variable | Default | Meaning |
| --- | --- | --- | --- |
| `--server` | `FOLIO_SERVER` | `http://localhost:3001` | Dashboard address |
| `--device-id` | `FOLIO_DEVICE_ID` | the Pi's hostname | Name shown in the dashboard |
| `--key` | `FOLIO_KEY` | none, required | Device key from the dashboard's **Devices** screen. Scans go to that key's workspace |
| `--schema` | `FOLIO_SCHEMA` | the dashboard's active schema | Extraction schema id or name, e.g. `Invoice` |
| `--trigger` | `FOLIO_TRIGGER` | `key` | `button`, `key`, `interval` or `watch` |
| `--button-pin` | `FOLIO_BUTTON_PIN` | `17` | GPIO (BCM) pin of the button |
| `--interval` | `FOLIO_INTERVAL` | `30` | Seconds between captures with `--trigger interval` |
| `--watch-dir` | `FOLIO_WATCH_DIR` | `~/scans/inbox` | With `--trigger watch`: upload any image saved here |
| `--queue-dir` | `FOLIO_QUEUE_DIR` | `~/scans/queue` | Where captures wait until uploaded |
| `--width` / `--height` | `FOLIO_WIDTH` / `FOLIO_HEIGHT` | `3280` × `2464` | Capture resolution |
| `--quality` | `FOLIO_QUALITY` | `90` | JPEG quality |
| `--no-autofocus` | | off | Skip the autofocus cycle before each shot |

Tips for good scans: place the page flat under the camera, fill most of the
frame, and use even light without glare. The dashboard rejects files over 15 MB.

## 4. Start it automatically on boot

Edit `scanner-agent.service`: set `User` and the paths to your Pi user (newer
Raspberry Pi OS images have no `pi` user by default), and set `FOLIO_SERVER`, `FOLIO_KEY`,
`FOLIO_DEVICE_ID` and `FOLIO_TRIGGER`. Then:

```bash
sudo cp scanner-agent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now scanner-agent

# Follow its log
journalctl -u scanner-agent -f
```

Use `--trigger button` or `interval` for the service. `key` needs a terminal.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `No camera available` | Check the ribbon cable, then `rpicam-still -o test.jpg`. Install `python3-picamera2`. |
| `Upload … failed … Retrying` | The dashboard isn't reachable. Check the address and that `npm run dev` is running. Captures are kept and retried. |
| `Rejected …, moved to failed/` | The dashboard refused the file (wrong type or over 15 MB). It's kept in `~/scans/queue/failed`. |
| Scan arrives but processing fails | Check the dashboard: Settings shows whether the Gemini and Cloudinary keys are set. |

## Security note

The dashboard has no login yet, so anyone on the same network can open it and
upload scans. Keep it on a trusted network and don't expose port 3001 to the
internet until authentication is added.
