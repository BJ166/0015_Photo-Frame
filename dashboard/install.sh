#!/usr/bin/env bash
# Install the desk dashboard on a Raspberry Pi running Raspberry Pi OS (desktop).
#
#   curl -fsSL https://raw.githubusercontent.com/BJ166/0015_Photo-Frame/claude/project-thread-120h5t/dashboard/install.sh | bash
#
# What it does:
#   1. installs git, Chromium and the Python calendar packages
#   2. puts the code in ~/desk-dashboard (or updates it if already there)
#   3. runs the dashboard server as a service that starts at boot
#   4. opens the dashboard full screen (kiosk mode) when the desktop starts
#   5. stops the screen from blanking
# Run it again at any time to update.

set -euo pipefail

REPO="https://github.com/BJ166/0015_Photo-Frame.git"
BRANCH="${DASHBOARD_BRANCH:-claude/project-thread-120h5t}"
DIR="$HOME/desk-dashboard"
APP="$DIR/dashboard"
VENV="$DIR/.venv"
PORT=8080
URL="http://localhost:$PORT/"

say() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

if [ "$(id -u)" -eq 0 ]; then
  echo "Run this as your normal user (not with sudo); it asks for sudo when needed." >&2
  exit 1
fi

say "Installing packages"
sudo apt-get update -y
CHROMIUM_PKG=chromium
apt-cache show chromium >/dev/null 2>&1 || CHROMIUM_PKG=chromium-browser
sudo apt-get install -y git python3-venv "$CHROMIUM_PKG"
CHROMIUM_BIN="$(command -v chromium || command -v chromium-browser)"

say "Getting the dashboard code ($BRANCH)"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch --depth 1 origin "$BRANCH"
  git -C "$DIR" checkout -q -B "$BRANCH" FETCH_HEAD
else
  git clone --depth 1 --branch "$BRANCH" "$REPO" "$DIR"
fi

say "Setting up Python packages"
[ -d "$VENV" ] || python3 -m venv "$VENV"
"$VENV/bin/pip" install --quiet --upgrade icalendar recurring_ical_events

if [ ! -f "$APP/config.json" ]; then
  cp "$APP/config.example.json" "$APP/config.json"
  echo "Created $APP/config.json (edit it to add your calendar link)."
fi

say "Installing the dashboard service"
sudo tee /etc/systemd/system/desk-dashboard.service >/dev/null <<EOF
[Unit]
Description=Desk dashboard server
After=network-online.target
Wants=network-online.target

[Service]
User=$USER
WorkingDirectory=$APP
ExecStart=$VENV/bin/python $APP/server.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now desk-dashboard.service
sudo systemctl restart desk-dashboard.service

say "Setting up kiosk mode"
KIOSK="$DIR/kiosk.sh"
cat > "$KIOSK" <<EOF
#!/usr/bin/env bash
# Wait for the server, then open the dashboard full screen.
for i in \$(seq 1 60); do
  curl -fs "$URL" >/dev/null && break
  sleep 1
done
exec "$CHROMIUM_BIN" --kiosk --noerrdialogs --disable-infobars --no-first-run \\
  --disable-session-crashed-bubble --disable-features=Translate \\
  --check-for-update-interval=31536000 --password-store=basic \\
  --ozone-platform-hint=auto --touch-events=enabled "$URL"
EOF
chmod +x "$KIOSK"

# labwc (current Raspberry Pi OS desktop)
mkdir -p "$HOME/.config/labwc"
AUTOSTART="$HOME/.config/labwc/autostart"
touch "$AUTOSTART"
grep -q "desk-dashboard/kiosk.sh" "$AUTOSTART" || echo "$KIOSK &" >> "$AUTOSTART"

# wayfire (older Raspberry Pi OS Bookworm desktop)
WAYFIRE="$HOME/.config/wayfire.ini"
if [ -f "$WAYFIRE" ] && ! grep -q "desk-dashboard/kiosk.sh" "$WAYFIRE"; then
  if grep -q "^\[autostart\]" "$WAYFIRE"; then
    sed -i "/^\[autostart\]/a dashboard = $KIOSK" "$WAYFIRE"
  else
    printf '\n[autostart]\ndashboard = %s\n' "$KIOSK" >> "$WAYFIRE"
  fi
fi

say "Turning off screen blanking and enabling desktop auto-login"
if command -v raspi-config >/dev/null; then
  sudo raspi-config nonint do_blanking 1 || true
  sudo raspi-config nonint do_boot_behaviour B4 || true
fi

say "Done"
echo "Dashboard: $URL"
echo "Settings:  $APP/config.json   (then: sudo systemctl restart desk-dashboard)"
echo "Reboot to start in kiosk mode:  sudo reboot"
