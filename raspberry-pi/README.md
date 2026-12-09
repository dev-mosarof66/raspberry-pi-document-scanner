# Raspberry Pi scanner agent

`scanner_agent.py` runs on the Raspberry Pi. Each time you trigger a capture, it
takes a photo with the Pi camera and uploads it to the Folio dashboard. The scan
shows up on **Live capture**, moves through the processing steps, and the
finished document appears in **Documents**.

```
Pi camera ──► scanner_agent.py ──► HTTPS POST /api/scan ──► Folio dashboard
                 │                  Authorization: Bearer folio_…
                 └── ~/scans/queue   captures wait here until the upload succeeds
```

The Pi only makes outgoing requests. It needs no open ports, port forwarding or
static IP. If the internet or the dashboard is down, captures stay in the queue
folder and upload automatically once the dashboard is reachable again.

## Quick start with `folio.sh`

`folio.sh` sets up and starts the agent in one go. Once you have the dashboard
address (step 1) and a device key (step 2), run this on the Pi:

```bash
mkdir -p ~/folio && cd ~/folio
curl -fLO https://raw.githubusercontent.com/dev-mosarof66/raspberry-pi-document-scanner/main/raspberry-pi/folio.sh
chmod +x folio.sh
./folio.sh
```

The script:

1. Asks for the dashboard address and the device key.
2. Downloads `scanner_agent.py` into the current folder if it isn't there already.
3. Installs `python3-picamera2` and `python3-gpiozero` if the camera libraries
   are missing. It runs `sudo apt` for this, so it may ask for your password.
4. Asks for a device ID, such as `Scanner Pi 01`.
5. Starts the agent with the Enter-key trigger, autofocus off, and a capture size
   that fits the Vercel upload limit (`--width 2048 --height 1536 --quality 85`).

Press Enter to scan, and Ctrl+C to stop. The answers aren't saved, so the
script asks again each time. To start the agent on boot without prompts, use
the systemd service (step 5). The rest of this guide covers the manual setup.

## What you need

- A Raspberry Pi with Raspberry Pi OS (Bookworm or newer) and a Pi camera module
- Internet access on the Pi (or, for a local dashboard, the same network as the computer running it)
- A Folio account, and a device key from the dashboard (step 2)
- Optional: a push button between a GPIO pin (default **GPIO 17**, physical pin 11) and ground

## 1. Find the dashboard address

**Hosted (for example on Vercel):** use the site's URL, such as
`https://your-app.vercel.app`.

**Local (`npm run dev` on your computer):** the dev server prints a **Network**
line, for example `http://10.29.217.7:3001`. The Pi must be on the same network,
and the computer's firewall must allow port 3001.

Check that the Pi can reach it:

```bash
curl -s https://your-app.vercel.app/api/jobs
```

A `{"error":"Sign in to continue."}` reply means the Pi can reach the dashboard.
If it hangs, check the address, the Pi's network, and (for a local dashboard)
the firewall.

## 2. Create a device key

Each device sends scans with a key that belongs to your workspace. The key
decides which workspace the scans go to.

1. Sign in to the dashboard and open **Devices**.
2. Enter a name for this Pi, such as `Front desk Pi`, and choose **Create key**.
3. Copy the key (it starts with `folio_`). **It is shown only once.**

Create one key per device, so you can revoke one without affecting the others.
If a Pi is lost, revoke its key on the Devices screen and it stops uploading
straight away.

Treat the key like a password: don't commit it to git or share it in screenshots.

## 3. Set up the Pi

```bash
sudo apt update
sudo apt install -y python3-picamera2 python3-gpiozero

# Check the camera works
rpicam-still -o test.jpg

mkdir -p ~/folio
```

Copy the agent over, from the computer with this repository (or use a USB stick):

```bash
scp raspberry-pi/scanner_agent.py <user>@<pi-address>:~/folio/
```

The agent uses only the Python standard library, plus Picamera2 for the camera
and gpiozero for the button.

## 4. Try it

Open **Live capture** on the dashboard so you can watch scans arrive. Then, on the Pi:

```bash
cd ~/folio
export FOLIO_SERVER=https://your-app.vercel.app
export FOLIO_KEY=folio_xxxxxxxxxxxxxxxx

# Upload an existing photo first, no camera needed
python3 scanner_agent.py --once test.jpg

# Press Enter to scan
python3 scanner_agent.py --device-id "Scanner Pi 01"

# Or use the push button on GPIO 17
python3 scanner_agent.py --device-id "Scanner Pi 01" --trigger button
```

`--once` prints the job id of each upload. If it says `HTTP 401`, the key is
wrong or has been revoked.

### Options

Every option can also be set with an environment variable.

| Option | Environment variable | Default | Meaning |
| --- | --- | --- | --- |
| `--server` | `FOLIO_SERVER` | `http://localhost:3001` | Dashboard address |
| `--key` | `FOLIO_KEY` | none, **required** | Device key from the **Devices** screen |
| `--device-id` | `FOLIO_DEVICE_ID` | the Pi's hostname | Name shown in the dashboard |
| `--schema` | `FOLIO_SCHEMA` | the workspace's active schema | Extraction schema id or name, e.g. `Invoice` |
| `--trigger` | `FOLIO_TRIGGER` | `key` | `button`, `key`, `interval` or `watch` |
| `--button-pin` | `FOLIO_BUTTON_PIN` | `17` | GPIO (BCM) pin of the button |
| `--interval` | `FOLIO_INTERVAL` | `30` | Seconds between captures with `--trigger interval` |
| `--watch-dir` | `FOLIO_WATCH_DIR` | `~/scans/inbox` | With `--trigger watch`: upload any image saved here |
| `--queue-dir` | `FOLIO_QUEUE_DIR` | `~/scans/queue` | Where captures wait until uploaded |
| `--width` / `--height` | `FOLIO_WIDTH` / `FOLIO_HEIGHT` | `3280` × `2464` | Capture resolution |
| `--quality` | `FOLIO_QUALITY` | `90` | JPEG quality, 1 to 100 |
| `--no-autofocus` | | off | Skip the autofocus cycle before each shot |
| `--once FILE…` | | | Upload these files and exit |

### Image size

The dashboard accepts files up to 15 MB. **A dashboard hosted on Vercel
rejects requests over 4.5 MB**, and full-resolution captures can exceed that.
For a hosted dashboard, use a smaller capture, which is still plenty for text
recognition (about 1 MB per page):

```bash
python3 scanner_agent.py --width 2048 --height 1536 --quality 85
```

Tips for good scans: place the page flat under the camera, fill most of the
frame, and use even light without glare.

## 5. Start it automatically on boot

Edit `scanner-agent.service`:

- Set `User`, `WorkingDirectory` and the path in `ExecStart` to your Pi user
  (newer Raspberry Pi OS images have no `pi` user by default).
- Set `FOLIO_SERVER`, `FOLIO_KEY`, `FOLIO_DEVICE_ID` and `FOLIO_TRIGGER`.
- For a dashboard on Vercel, add `Environment=FOLIO_WIDTH=2048`,
  `Environment=FOLIO_HEIGHT=1536` and `Environment=FOLIO_QUALITY=85`.

Then install it:

```bash
sudo cp scanner-agent.service /etc/systemd/system/
sudo chmod 600 /etc/systemd/system/scanner-agent.service   # it contains the device key
sudo systemctl daemon-reload
sudo systemctl enable --now scanner-agent

# Follow its log
journalctl -u scanner-agent -f
```

Use `--trigger button`, `interval` or `watch` for the service. `key` needs a terminal.

After changing the key or any setting, run `sudo systemctl daemon-reload` and
`sudo systemctl restart scanner-agent`.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `No device key` at startup | Create a key on the **Devices** screen and pass `--key` or set `FOLIO_KEY`. |
| `HTTP 401: the device key is missing, invalid or revoked` | Create a new key and restart the agent. Captures stay queued and upload once the key works. |
| `Upload … failed … Retrying` | The dashboard isn't reachable. Check the address and the Pi's internet connection. Captures are kept and retried. |
| `Rejected …, moved to …/failed: HTTP 413` | The image is too large. On Vercel the limit is 4.5 MB: lower `--width`, `--height` or `--quality`. The file is kept in `~/scans/queue/failed`. |
| `Rejected …, moved to …/failed: HTTP 400` or `415` | The dashboard refused the file (unsupported type or unknown `--schema`). It's kept in `~/scans/queue/failed`. |
| `No camera available` | Check the ribbon cable, then `rpicam-still -o test.jpg`. Install `python3-picamera2`. |
| Scan arrives but processing fails | Open the scan on the dashboard to see which step failed. **Settings** shows whether the Gemini and Cloudinary keys are configured. |
| Scans go to the wrong workspace | The key belongs to another workspace. Create a key while signed in to the right one. |

## Security

- Uploads need a valid device key. Every other page and API needs a signed-in account.
- Each key belongs to one workspace, and scans can't reach any other workspace.
- Only a hash of each key is stored on the server. A lost key can be revoked,
  not recovered: create a new one.
- Use an `https://` dashboard address when the Pi uploads over the internet, so
  the key and the scans are encrypted in transit.
