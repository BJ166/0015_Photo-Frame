/* Desk dashboard: clock, Open-Meteo weather and calendar agenda.
   Add ?mock to the URL to use the sample weather in mock/weather.json
   (handy for testing without internet). */

(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const MOCK = params.has("mock");

  let cfg = {
    location: { name: "Auckland", latitude: -36.8485, longitude: 174.7633 },
    timezone: "Pacific/Auckland",
    units: { temperature: "celsius", wind: "kmh" },
    clock_24h: false,
    weather_refresh_minutes: 15,
    calendar_refresh_minutes: 10,
    night: {},
  };
  let events = [];
  let weatherOk = null, eventsInfo = null;

  // ---------- time helpers (always in the configured time zone) ----------

  const fmt = (opts, d = new Date()) =>
    new Intl.DateTimeFormat("en-NZ", { timeZone: cfg.timezone, ...opts }).format(d);

  /** YYYY-MM-DD for a Date in the configured zone. */
  const dayKey = (d = new Date()) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: cfg.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

  /** Parse an event start/end: all-day events are plain dates. */
  const parseWhen = (s, allDay) => (allDay ? new Date(s + "T00:00:00") : new Date(s));

  const addDays = (key, n) => {
    const [y, m, d] = key.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return t.toISOString().slice(0, 10);
  };

  const timeShort = d => {
    const s = fmt({ hour: "numeric", minute: "2-digit", hour12: !cfg.clock_24h }, d);
    return s.replace(/\s?(am|pm)/i, (_, p) => p.toLowerCase()).replace(":00", "");
  };

  // ---------- clock ----------

  function tickClock() {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-NZ", {
      timeZone: cfg.timezone, hour: "numeric", minute: "2-digit", hour12: !cfg.clock_24h,
    }).formatToParts(now);
    const hm = parts.filter(p => p.type === "hour" || p.type === "minute" || p.type === "literal")
      .map(p => p.value).join("").replace(/\s+$/, "").trim();
    const period = parts.find(p => p.type === "dayPeriod");
    $("time").textContent = hm.replace(/\s.*$/, "");
    $("ampm").textContent = period ? period.value.toLowerCase().replace(/\./g, "") : "";
    $("date").innerHTML =
      `<b>${fmt({ weekday: "long" }, now)}</b>${fmt({ day: "numeric", month: "long" }, now)}`;

    applyNight(now);

    // Redraw date-based parts when the day changes.
    const k = dayKey(now);
    if (k !== tickClock.lastDay) {
      tickClock.lastDay = k;
      renderMonth();
      renderAgenda();
    } else if (now.getSeconds() === 0) {
      renderAgenda(); // keep past/now highlighting current
    }
  }

  // ---------- night dimming ----------

  let awakeTimer = null;
  function applyNight(now) {
    const { start, end } = cfg.night || {};
    if (!start || !end) return;
    const hm = fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, now);
    const isNight = start > end ? (hm >= start || hm < end) : (hm >= start && hm < end);
    document.body.classList.toggle("night", isNight);
  }
  document.addEventListener("pointerdown", () => {
    document.body.classList.add("awake");
    clearTimeout(awakeTimer);
    awakeTimer = setTimeout(() => document.body.classList.remove("awake"), 60000);
  });

  // ---------- weather ----------

  async function loadWeather() {
    const { latitude, longitude } = cfg.location;
    const u = cfg.units || {};
    const url = MOCK ? "mock/weather.json" :
      "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
        latitude, longitude,
        timezone: cfg.timezone,
        current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,is_day,precipitation",
        hourly: "temperature_2m,weather_code,precipitation_probability,is_day",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
        temperature_unit: u.temperature || "celsius",
        wind_speed_unit: u.wind || "kmh",
        forecast_days: 6,
      });
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      renderWeather(await r.json());
      weatherOk = new Date();
    } catch (e) {
      console.warn("weather failed", e);
      weatherOk = false;
    }
    renderStatus();
  }

  const compass = deg => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];

  function renderWeather(w) {
    const c = w.current, d = w.daily, h = w.hourly;
    const windUnit = (w.current_units && w.current_units.wind_speed_10m) || "km/h";

    $("now-icon").innerHTML = WX.icon(c.weather_code, !!c.is_day);
    $("now-temp").textContent = Math.round(c.temperature_2m);
    $("now-desc").textContent = WX.describe(c.weather_code) +
      ` · ${Math.round(d.temperature_2m_max[0])}° / ${Math.round(d.temperature_2m_min[0])}°`;
    $("now-feels").textContent = Math.round(c.apparent_temperature) + "°";
    $("now-wind").textContent = `${compass(c.wind_direction_10m)} ${Math.round(c.wind_speed_10m)} ${windUnit}`;
    $("now-hum").textContent = Math.round(c.relative_humidity_2m) + "%";
    $("now-rain").textContent = (d.precipitation_probability_max[0] ?? 0) + "%";

    // Next 8 hours, starting with the current hour.
    const nowHour = c.time.slice(0, 13);
    let i0 = h.time.findIndex(t => t.slice(0, 13) === nowHour);
    if (i0 < 0) i0 = 0;
    let hourly = "";
    for (let i = i0; i < Math.min(i0 + 8, h.time.length); i++) {
      const hr = Number(h.time[i].slice(11, 13));
      const label = i === i0 ? "Now" : cfg.clock_24h ? String(hr).padStart(2, "0")
        : `${hr % 12 || 12}${hr < 12 ? "am" : "pm"}`;
      const p = h.precipitation_probability[i];
      hourly += `<div class="hour"><div class="h">${label}</div>${WX.icon(h.weather_code[i], !!h.is_day[i])}` +
        `<div>${Math.round(h.temperature_2m[i])}°</div><div class="p">${p >= 20 ? p + "%" : ""}</div></div>`;
    }
    $("hourly").innerHTML = hourly;

    // 5 days.
    let daily = "";
    for (let i = 0; i < Math.min(5, d.time.length); i++) {
      const dt = new Date(d.time[i] + "T12:00:00");
      const name = i === 0 ? "Today" : dt.toLocaleDateString("en-NZ", { weekday: "short" });
      const p = d.precipitation_probability_max[i];
      daily += `<div class="day${i === 0 ? " today" : ""}"><div class="dn">${name}</div>` +
        `${WX.icon(d.weather_code[i], true)}` +
        `<div><span class="hi">${Math.round(d.temperature_2m_max[i])}°</span> ` +
        `<span class="lo">${Math.round(d.temperature_2m_min[i])}°</span></div>` +
        `<div class="p">${p >= 20 ? "☂ " + p + "%" : ""}</div></div>`;
    }
    $("daily").innerHTML = daily;
  }

  // ---------- calendar ----------

  async function loadEvents() {
    try {
      const r = await fetch("api/events", { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      eventsInfo = await r.json();
      events = eventsInfo.events || [];
    } catch (e) {
      console.warn("events failed", e);
      eventsInfo = { error: String(e) };
    }
    renderMonth();
    renderAgenda();
    renderStatus();
  }

  /** Set of YYYY-MM-DD keys that have at least one event. */
  function eventDays() {
    const set = new Set();
    for (const ev of events) {
      if (ev.all_day) {
        for (let k = ev.start; k < ev.end; k = addDays(k, 1)) set.add(k);
      } else {
        set.add(dayKey(new Date(ev.start)));
      }
    }
    return set;
  }

  function renderMonth() {
    const today = dayKey();
    const [y, m] = today.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const monthName = first.toLocaleDateString("en-NZ", { month: "long", timeZone: "UTC" });
    $("month-title").innerHTML = `${monthName} <span>${y}</span>`;

    const startOffset = (first.getUTCDay() + 6) % 7; // weeks start on Monday
    const has = eventDays();
    let html = ["M", "T", "W", "T", "F", "S", "S"].map(w => `<div class="wd">${w}</div>`).join("");
    const startKey = addDays(`${y}-${String(m).padStart(2, "0")}-01`, -startOffset);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    for (let i = 0; i < cells; i++) {
      const k = addDays(startKey, i);
      const dnum = Number(k.slice(8));
      const cls = ["d"];
      if (Number(k.slice(5, 7)) !== m) cls.push("other");
      if (i % 7 >= 5) cls.push("weekend");
      if (k === today) cls.push("today");
      if (has.has(k)) cls.push("has");
      html += `<div class="${cls.join(" ")}">${dnum}</div>`;
    }
    $("month-grid").innerHTML = html;
  }

  function renderAgenda() {
    const now = new Date();
    const today = dayKey(now);
    const tomorrow = addDays(today, 1);
    const groups = new Map();

    for (const ev of events) {
      const start = parseWhen(ev.start, ev.all_day);
      const end = parseWhen(ev.end, ev.all_day);
      if (!ev.all_day && end < now && dayKey(end) !== today) continue;
      let k = ev.all_day ? ev.start : dayKey(start);
      if (ev.all_day && ev.start < today && ev.end > today) k = today; // multi-day, ongoing
      if (k < today) continue;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ ev, start, end });
    }

    const keys = [...groups.keys()].sort().slice(0, 7);
    if (!keys.length) {
      $("agenda").innerHTML = `<div class="empty">Nothing coming up</div>`;
      return;
    }
    let html = "";
    for (const k of keys) {
      const label = k === today ? "Today" : k === tomorrow ? "Tomorrow" :
        new Date(k + "T12:00:00").toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "short" });
      html += `<div class="day-h">${label}</div>`;
      for (const { ev, start, end } of groups.get(k)) {
        const cls = ["ev"];
        if (!ev.all_day && end < now) cls.push("past");
        if (!ev.all_day && start <= now && end > now) cls.push("now");
        const t = ev.all_day ? "All day" : timeShort(start);
        html += `<div class="${cls.join(" ")}"><span class="bar" style="background:${ev.color || "#4f8cff"}"></span>` +
          `<span class="t">${t}</span><span class="n">${escapeHtml(ev.title)}</span></div>`;
      }
    }
    $("agenda").innerHTML = html;
  }

  const escapeHtml = s => String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function renderStatus() {
    const bits = [];
    if (eventsInfo && eventsInfo.demo) bits.push("sample events");
    if (eventsInfo && eventsInfo.error) bits.push("calendar: " + eventsInfo.error);
    if (weatherOk === false) bits.push("weather offline");
    else if (weatherOk) bits.push("weather " + timeShort(weatherOk));
    $("status").textContent = bits.join(" · ");
  }

  // ---------- start ----------

  async function start() {
    try {
      const r = await fetch("api/config", { cache: "no-store" });
      if (r.ok) cfg = { ...cfg, ...(await r.json()) };
    } catch (_) { /* page opened without the server: keep defaults */ }

    tickClock();
    setInterval(tickClock, 1000);
    loadWeather();
    setInterval(loadWeather, cfg.weather_refresh_minutes * 60000);
    loadEvents();
    setInterval(loadEvents, cfg.calendar_refresh_minutes * 60000);
  }

  start();
})();
