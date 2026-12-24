#!/usr/bin/env python3
"""Desk dashboard server.

Serves the dashboard page from ./web and a small JSON API:

  GET /api/config   public settings for the page (location, units, refresh times)
  GET /api/events   upcoming calendar events, read from the iCal (.ics) links in
                    config.json. Shows demo events when no link is configured.

Only the Python standard library is needed to run it. Reading real calendars
needs the `icalendar` and `recurring_ical_events` packages (see README.md).

Run:  python3 server.py            (then open http://localhost:8080)
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import os
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
WEB_DIR = HERE / "web"
CONFIG_PATH = Path(os.environ.get("DASHBOARD_CONFIG", HERE / "config.json"))
EXAMPLE_CONFIG_PATH = HERE / "config.example.json"

log = logging.getLogger("dashboard")


def load_config() -> dict:
    path = CONFIG_PATH if CONFIG_PATH.exists() else EXAMPLE_CONFIG_PATH
    with open(path, encoding="utf-8") as f:
        cfg = json.load(f)
    cfg.setdefault("timezone", "Pacific/Auckland")
    cfg.setdefault("calendars", [])
    cfg.setdefault("days_ahead", 14)
    cfg.setdefault("calendar_refresh_minutes", 10)
    cfg.setdefault("port", 8080)
    photos = cfg.setdefault("photos", {})
    photos.setdefault("folder", str(Path.home() / "desk-dashboard" / "photos"))
    photos.setdefault("every_minutes", 5)
    photos.setdefault("count", 5)
    photos.setdefault("seconds_each", 10)
    return cfg


PHOTO_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}


def list_photos(folder: str) -> list[str]:
    p = Path(folder).expanduser()
    if not p.is_dir():
        return []
    return sorted(f.name for f in p.iterdir()
                  if f.is_file() and f.suffix.lower() in PHOTO_EXT and not f.name.startswith("."))


# --------------------------------------------------------------------------
# Calendar
# --------------------------------------------------------------------------

class CalendarCache:
    """Fetches and caches events so the page can poll often without hammering
    the calendar provider."""

    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.lock = threading.Lock()
        self.events: list[dict] = []
        self.fetched_at = 0.0
        self.error: str | None = None

    def get(self) -> dict:
        ttl = self.cfg["calendar_refresh_minutes"] * 60
        with self.lock:
            if time.time() - self.fetched_at > ttl:
                self._refresh()
            return {
                "events": self.events,
                "demo": not self._real_calendars(),
                "error": self.error,
                "updated": dt.datetime.fromtimestamp(self.fetched_at, dt.timezone.utc).isoformat(),
            }

    def _real_calendars(self) -> list[dict]:
        return [c for c in self.cfg["calendars"] if c.get("ics_url", "").startswith("http")]

    def _refresh(self) -> None:
        tz = ZoneInfo(self.cfg["timezone"])
        cals = self._real_calendars()
        if not cals:
            self.events = demo_events(tz)
            self.error = None
            self.fetched_at = time.time()
            return
        try:
            events = []
            for cal in cals:
                events.extend(fetch_ics_events(cal, tz, self.cfg["days_ahead"]))
            events.sort(key=lambda e: (e["start"], not e["all_day"]))
            self.events = events
            self.error = None
        except Exception as exc:  # keep showing the last good events
            log.exception("calendar refresh failed")
            self.error = str(exc)
        self.fetched_at = time.time()


def fetch_ics_events(cal: dict, tz: ZoneInfo, days_ahead: int) -> list[dict]:
    try:
        import icalendar
        import recurring_ical_events
    except ImportError as exc:
        raise RuntimeError(
            "Calendar packages missing. Run: pip install icalendar recurring_ical_events"
        ) from exc

    req = urllib.request.Request(cal["ics_url"], headers={"User-Agent": "desk-dashboard"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = resp.read()

    ical = icalendar.Calendar.from_ical(data)
    today = dt.datetime.now(tz).date()
    start = dt.datetime.combine(today, dt.time.min, tz)
    end = start + dt.timedelta(days=days_ahead + 1)

    out = []
    for ev in recurring_ical_events.of(ical).between(start, end):
        if str(ev.get("STATUS", "")).upper() == "CANCELLED":
            continue
        s = ev.decoded("DTSTART")
        e = ev.decoded("DTEND") if ev.get("DTEND") else None
        all_day = not isinstance(s, dt.datetime)
        if all_day:
            e = e or (s + dt.timedelta(days=1))
            s_iso, e_iso = s.isoformat(), e.isoformat()
        else:
            s = s if s.tzinfo else s.replace(tzinfo=tz)
            e = e or s
            e = e if e.tzinfo else e.replace(tzinfo=tz)
            s_iso, e_iso = s.astimezone(tz).isoformat(), e.astimezone(tz).isoformat()
        out.append({
            "title": str(ev.get("SUMMARY", "(no title)")),
            "location": str(ev.get("LOCATION", "")),
            "start": s_iso,
            "end": e_iso,
            "all_day": all_day,
            "calendar": cal.get("name", ""),
            "color": cal.get("color", "#4f8cff"),
        })
    return out


def demo_events(tz: ZoneInfo) -> list[dict]:
    """Sample events so the layout can be checked before a calendar is linked."""
    today = dt.datetime.now(tz).date()

    def at(day: int, h: int, m: int = 0) -> str:
        return dt.datetime.combine(today + dt.timedelta(days=day), dt.time(h, m), tz).isoformat()

    def d(day: int) -> str:
        return (today + dt.timedelta(days=day)).isoformat()

    return [
        {"title": "Team stand-up", "location": "Teams", "start": at(0, 9), "end": at(0, 9, 30),
         "all_day": False, "calendar": "Work", "color": "#4f8cff"},
        {"title": "Client review", "location": "Office", "start": at(0, 14), "end": at(0, 15),
         "all_day": False, "calendar": "Work", "color": "#4f8cff"},
        {"title": "Gym", "location": "", "start": at(0, 18, 30), "end": at(0, 19, 30),
         "all_day": False, "calendar": "Personal", "color": "#34c38f"},
        {"title": "Rubbish collection", "location": "", "start": d(1), "end": d(2),
         "all_day": True, "calendar": "Home", "color": "#f5a623"},
        {"title": "Design review", "location": "", "start": at(1, 10), "end": at(1, 11),
         "all_day": False, "calendar": "Work", "color": "#4f8cff"},
        {"title": "Dinner with friends", "location": "Ponsonby", "start": at(2, 19), "end": at(2, 21),
         "all_day": False, "calendar": "Personal", "color": "#34c38f"},
        {"title": "Christmas Day", "location": "", "start": d(10), "end": d(11),
         "all_day": True, "calendar": "Holidays", "color": "#e05d5d"},
    ]


# --------------------------------------------------------------------------
# HTTP
# --------------------------------------------------------------------------

def make_handler(cfg: dict, cache: CalendarCache):
    public_cfg = {
        "location": cfg.get("location", {}),
        "timezone": cfg["timezone"],
        "units": cfg.get("units", {}),
        "clock_24h": cfg.get("clock_24h", False),
        "weather_refresh_minutes": cfg.get("weather_refresh_minutes", 15),
        "calendar_refresh_minutes": cfg["calendar_refresh_minutes"],
        "night": cfg.get("night", {}),
        "theme_hours": cfg.get("theme_hours", 5),
        "photos": {k: v for k, v in cfg["photos"].items() if k != "folder"},
    }
    photo_dir = Path(cfg["photos"]["folder"]).expanduser()

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(WEB_DIR), **kw)

        def log_message(self, fmt, *args):
            log.debug("%s - %s", self.address_string(), fmt % args)

        def _json(self, obj, status=200):
            body = json.dumps(obj).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            if path == "/api/config":
                return self._json(public_cfg)
            if path == "/api/events":
                return self._json(cache.get())
            if path == "/api/photos":
                return self._json({"photos": list_photos(str(photo_dir))})
            if path.startswith("/photos/"):
                return self._send_photo(urllib.parse.unquote(path[len("/photos/"):]))
            return super().do_GET()

        def _send_photo(self, name: str):
            f = photo_dir / name
            if "/" in name or "\\" in name or name.startswith(".") or not f.is_file() \
                    or f.suffix.lower() not in PHOTO_EXT:
                self.send_error(404)
                return
            data = f.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(str(f)))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            path = self.path.split("?", 1)[0]
            if path == "/api/exit-kiosk":
                # Close the full-screen browser so the desktop (Wi-Fi menu etc.)
                # can be reached by touch. It comes back on the next reboot.
                self._json({"ok": True})
                subprocess.Popen(["sh", "-c", "sleep 1; pkill -f -- '--kiosk'"])
                return
            self.send_error(404)

        def end_headers(self):
            if not self.path.startswith("/api/"):
                self.send_header("Cache-Control", "no-cache")
            super().end_headers()

    return Handler


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cfg = load_config()
    cache = CalendarCache(cfg)
    port = int(os.environ.get("PORT", cfg["port"]))
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(cfg, cache))
    log.info("Dashboard on http://localhost:%d (config: %s)", port,
             CONFIG_PATH if CONFIG_PATH.exists() else EXAMPLE_CONFIG_PATH)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    sys.exit(main())
