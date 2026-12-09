
#!/bin/bash

# Folio Raspberry Pi Scanner Launcher

set -e

echo "======================================"
echo "       FOLIO DOCUMENT SCANNER"
echo "======================================"
echo

# Step 1: Get server URL
read -rp "Enter Folio Server URL: " FOLIO_SERVER

# Remove trailing slash if provided
FOLIO_SERVER="${FOLIO_SERVER%/}"

if [[ ! "$FOLIO_SERVER" =~ ^https?:// ]]; then
    echo "Error: Please provide a valid server URL starting with http:// or https://"
    exit 1
fi

# Step 2: Get device key
read -rp "Enter Folio Device Key: " FOLIO_KEY
echo

if [[ -z "$FOLIO_KEY" ]]; then
    echo "Error: Device key cannot be empty."
    exit 1
fi

export FOLIO_SERVER
export FOLIO_KEY

echo
echo "Server and device key configured successfully."

# Step 3: Check scanner agent
if [ ! -f "scanner_agent.py" ]; then
    echo
    echo "Scanner agent not found. Downloading..."

    curl -fL -o scanner_agent.py \
    "https://raw.githubusercontent.com/dev-mosarof66/raspberry-pi-document-scanner/main/raspberry-pi/scanner_agent.py"

    echo "Scanner agent downloaded successfully."
else
    echo
    echo "Scanner agent already exists."
fi

# Step 4: Check camera and install dependencies
echo
echo "Checking camera..."

if ! command -v rpicam-still &> /dev/null && \
   ! python3 -c "from picamera2 import Picamera2" &> /dev/null; then

    echo "Camera libraries not found."
    echo "Installing camera and GPIO libraries. Please wait..."

    sudo apt update
    sudo apt install -y python3-picamera2 python3-gpiozero

    echo "Camera libraries installed successfully."
else
    echo "Camera libraries are already available."
fi

# Step 5: Get device ID
echo
read -rp "Enter Device ID (e.g. Scanner Pi 01): " DEVICE_ID

if [[ -z "$DEVICE_ID" ]]; then
    echo "Error: Device ID cannot be empty."
    exit 1
fi

# Step 6: Launch scanner
echo
echo "======================================"
echo "       STARTING FOLIO SCANNER"
echo "======================================"
echo
echo "Device ID: $DEVICE_ID"
echo "Server: $FOLIO_SERVER"
echo

python3 scanner_agent.py \
    --device-id "$DEVICE_ID" \
    --no-autofocus \
    --width 2048 \
    --height 1536 \
    --quality 85
