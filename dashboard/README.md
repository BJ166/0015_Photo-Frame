# Desk dashboard

A full-screen weather and calendar page for the Raspberry Pi 5 with the
Raspberry Pi 7" Touch Display (800×480, landscape).

- Clock and date
- Current weather, the next 8 hours and a 5-day forecast from
  [Open-Meteo](https://open-meteo.com/) (free, no account or API key)
- Month calendar with dots on days that have events, plus an agenda of what's coming up
- Dims overnight (tap the screen to brighten it for a minute)

## Try it on any computer

```bash
cd dashboard
python3 server.py
```

Open http://localhost:8080. Add `?mock` to the address
(http://localhost:8080/?mock) to use the sample weather in `web/mock/weather.json`
instead of the live forecast.

Until a calendar is set up it shows sample events.

## Settings

Copy `config.example.json` to `config.json` and edit it. `config.json` is kept
out of git because it holds your private calendar link.

| Setting | What it does |
| --- | --- |
| `location` | Name, latitude and longitude for the weather (default Auckland) |
| `timezone` | Time zone for the clock and calendar |
| `units` | `celsius`/`fahrenheit`, `kmh`/`ms`/`mph`/`kn` |
| `clock_24h` | `true` for a 24-hour clock |
| `night` | `start` and `end` times (24-hour) for dimming; remove to turn off |
| `calendars` | List of calendars, each with a `name`, `color` and `ics_url` |

### Calendar packages

Reading real calendars needs two Python packages:

```bash
pip install icalendar recurring_ical_events
```

(The Pi install script in a later step does this for you.)

## Install on the Raspberry Pi

On the Pi (Raspberry Pi OS with desktop), open a terminal and run:

```bash
curl -fsSL https://raw.githubusercontent.com/BJ166/0015_Photo-Frame/claude/project-thread-120h5t/dashboard/install.sh | bash
sudo reboot
```

After the reboot the Pi opens the dashboard full screen. Run the same command
again later to update. To get back to the desktop, plug in a keyboard and
press Alt+F4.

## Photo slideshow

Every 5 minutes the screen shows 5 random photos for 10 seconds each, then
returns to the dashboard (tap to return early). Photos are read from
`~/desk-dashboard/photos` on the Pi; change the timings under `photos` in
`config.json`. Add `?slideshow` to the address to test it straight away.

## Getting to the desktop with touch only

Hold your finger on the clock for 5 seconds. The full-screen dashboard
closes and the desktop appears (for example to change Wi-Fi from the
network icon). Restart the Pi to bring the dashboard back.
