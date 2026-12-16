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
    renderAgenda();
    renderStatus();
  }

  /** Events that fall on day `k` (YYYY-MM-DD), sorted, all-day first. */
  function eventsOn(k) {
    const out = [];
    for (const ev of events) {
      const start = parseWhen(ev.start, ev.all_day);
      const end = parseWhen(ev.end, ev.all_day);
      const on = ev.all_day ? (ev.start <= k && ev.end > k) : dayKey(start) === k;
      if (on) out.push({ ev, start, end });
    }
    return out.sort((a, b) => (b.ev.all_day - a.ev.all_day) || (a.start - b.start));
  }

  function evHtml({ ev, start, end }, now, small) {
    const cls = ["ev"];
    if (small) cls.push("small");
    if (!ev.all_day && end <= now) cls.push("past");
    if (!ev.all_day && start <= now && end > now) cls.push("now");
    let t = ev.all_day ? "All day" : timeShort(start);
    if (!ev.all_day && !small && end > start) t += " – " + timeShort(end);
    if (cls.includes("now")) t += " · now";
    const loc = !small && ev.location ? `<div class="l">${escapeHtml(ev.location)}</div>` : "";
    return `<div class="${cls.join(" ")}"><span class="bar" style="background:${ev.color || "#4f8cff"}"></span>` +
      `<div><div class="t">${t}</div><div class="n">${escapeHtml(ev.title)}</div>${loc}</div></div>`;
  }

  function renderAgenda() {
    const now = new Date();
    const today = dayKey(now);
    const tomorrow = addDays(today, 1);
    const todays = eventsOn(today);
    const left = todays.filter(x => x.ev.all_day || x.end > now).length;

    $("today-title").innerHTML = `Today <span>${todays.length ? left + " to go" : ""}</span>`;

    let html = todays.length
      ? todays.map(x => evHtml(x, now, false)).join("")
      : `<div class="empty">Nothing on today</div>`;

    // Following days (swipe up to see them).
    for (let d = 1; d <= 7; d++) {
      const k = addDays(today, d);
      const list = eventsOn(k);
      if (!list.length) continue;
      const label = d === 1 ? "Tomorrow" :
        new Date(k + "T12:00:00").toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "short" });
      html += `<div class="day-h">${label}</div>` + list.map(x => evHtml(x, now, true)).join("");
    }
    const box = $("agenda"), top = box.scrollTop;
    box.innerHTML = html;
    box.scrollTop = top;
  }

  // After a minute without touching the list, scroll it back to today.
  let agendaIdle = null;
  $("agenda").addEventListener("scroll", () => {
    clearTimeout(agendaIdle);
    agendaIdle = setTimeout(() => $("agenda").scrollTo({ top: 0, behavior: "smooth" }), 60000);
  }, { passive: true });

  // Drag-to-scroll. The Pi's touch screen sends touches as mouse events
  // (labwc mouse emulation), which don't scroll natively, so handle the
  // drag ourselves for mouse and pen; real touch keeps native scrolling.
  (() => {
    const box = $("agenda");
    let startY = 0, startTop = 0, dragging = false, lastY = 0, lastT = 0, v = 0, raf = 0;
    box.addEventListener("pointerdown", e => {
      if (e.pointerType === "touch") return;
      cancelAnimationFrame(raf);
      dragging = true; startY = lastY = e.clientY; startTop = box.scrollTop; lastT = performance.now(); v = 0;
      box.setPointerCapture(e.pointerId);
    });
    box.addEventListener("pointermove", e => {
      if (!dragging) return;
      const now = performance.now();
      v = (lastY - e.clientY) / Math.max(1, now - lastT);
      lastY = e.clientY; lastT = now;
      box.scrollTop = startTop + (startY - e.clientY);
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      const glide = () => {            // a little momentum after letting go
        if (Math.abs(v) < 0.02) return;
        box.scrollTop += v * 16; v *= 0.95;
        raf = requestAnimationFrame(glide);
      };
      glide();
    };
    box.addEventListener("pointerup", end);
    box.addEventListener("pointercancel", end);
  })();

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

  // ---------- photo slideshow ----------
  // Every `every_minutes`, show `count` random photos for `seconds_each`
  // seconds each, then return to the dashboard. Tap to return early.
  // Add ?slideshow to the URL to start one straight away (for testing).

  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let slideTimer = null, slideRunning = false;

  async function runSlideshow() {
    if (slideRunning || document.body.classList.contains("night")) return;
    const p = cfg.photos || {};
    let list = [];
    try {
      const r = await fetch("api/photos", { cache: "no-store" });
      list = (await r.json()).photos || [];
    } catch (_) { return; }
    if (!list.length) return;

    const picks = shuffle(list.slice()).slice(0, p.count || 5);
    const show = $("slideshow"), imgs = [$("slide-a"), $("slide-b")];
    slideRunning = true;
    let i = 0;

    const load = (img, name) => new Promise(res => {
      img.onload = img.onerror = res;
      img.src = "photos/" + encodeURIComponent(name);
    });

    const step = async () => {
      if (!slideRunning) return;
      if (i >= picks.length) return stopSlideshow();
      const img = imgs[i % 2], other = imgs[(i + 1) % 2];
      await load(img, picks[i]);
      if (!slideRunning) return;
      img.classList.add("show");
      other.classList.remove("show");
      show.classList.add("on");
      i++;
      slideTimer = setTimeout(step, (p.seconds_each || 10) * 1000);
    };
    step();
  }

  function stopSlideshow() {
    slideRunning = false;
    clearTimeout(slideTimer);
    $("slideshow").classList.remove("on");
    setTimeout(() => {
      for (const img of [$("slide-a"), $("slide-b")]) { img.classList.remove("show"); img.removeAttribute("src"); }
    }, 1200);
  }
  $("slideshow").addEventListener("pointerdown", e => { e.stopPropagation(); stopSlideshow(); });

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
    const every = (cfg.photos && cfg.photos.every_minutes) || 5;
    setInterval(runSlideshow, every * 60000);
    if (params.has("slideshow")) setTimeout(runSlideshow, 1500);
  }

  start();
})();
