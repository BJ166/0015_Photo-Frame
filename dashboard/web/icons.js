/* Inline SVG weather icons keyed by WMO weather code (as used by Open-Meteo).
   Drawn in a 64x64 box so they need no icon font or emoji font on the Pi. */

const WX = (() => {
  const SUN = "#ffb547", MOON = "#d9e2f2", CLOUD = "#cfd8e6", CLOUD_D = "#8b96a8",
        RAIN = "#5aa9ff", SNOW = "#eaf2ff", BOLT = "#ffd54a", FOG = "#9aa6b8";

  const sun = (cx = 32, cy = 32, r = 11) => {
    let rays = "";
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const x1 = cx + Math.cos(a) * (r + 5), y1 = cy + Math.sin(a) * (r + 5);
      const x2 = cx + Math.cos(a) * (r + 10), y2 = cy + Math.sin(a) * (r + 10);
      rays += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
    }
    return `<g stroke="${SUN}" stroke-width="3.5" stroke-linecap="round">${rays}</g>` +
           `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${SUN}"/>`;
  };
  const moon = (cx = 32, cy = 30, r = 13) =>
    `<path d="M${cx + r * 0.35} ${cy - r} a${r} ${r} 0 1 0 ${r * 0.65} ${r * 1.55} a${r * 0.95} ${r * 0.95} 0 0 1 ${-r * 0.65} ${-r * 1.55}z" fill="${MOON}"/>`;
  const cloud = (dx = 0, dy = 0, fill = CLOUD) =>
    `<path transform="translate(${dx} ${dy})" fill="${fill}" d="M18 50h30a10 10 0 0 0 1-20 14 14 0 0 0-27-3 11 11 0 0 0-4 23z"/>`;
  const drops = (n = 3, color = RAIN) => {
    let s = "";
    const xs = n === 2 ? [26, 38] : [21, 32, 43];
    xs.forEach(x => { s += `<line x1="${x}" y1="54" x2="${x - 3}" y2="61"/>`; });
    return `<g stroke="${color}" stroke-width="3.5" stroke-linecap="round">${s}</g>`;
  };
  const flakes = () =>
    [22, 32, 42].map(x => `<circle cx="${x}" cy="58" r="2.8" fill="${SNOW}"/>`).join("");
  const bolt = () => `<path d="M34 46l-7 10h6l-3 8 9-12h-6l3-6z" fill="${BOLT}"/>`;
  const fog = () =>
    `<g stroke="${FOG}" stroke-width="3.5" stroke-linecap="round"><line x1="12" y1="26" x2="52" y2="26"/><line x1="8" y1="36" x2="48" y2="36"/><line x1="16" y1="46" x2="56" y2="46"/></g>`;

  const wrap = body => `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;

  function icon(code, isDay = true) {
    const orb = isDay ? sun(22, 22, 9) : moon(22, 20, 10);
    switch (true) {
      case code === 0:
        return wrap(isDay ? sun() : moon());
      case code === 1:
      case code === 2:
        return wrap(orb + cloud(4, 2));
      case code === 3:
        return wrap(cloud(-6, -6, CLOUD_D) + cloud(2, 2));
      case code === 45 || code === 48:
        return wrap(fog());
      case code >= 51 && code <= 57:
        return wrap(cloud(0, -6) + drops(2));
      case code >= 61 && code <= 67:
        return wrap(cloud(0, -6) + drops(3));
      case code >= 80 && code <= 82:
        return wrap(orb + cloud(4, -4) + drops(3));
      case (code >= 71 && code <= 77) || code === 85 || code === 86:
        return wrap(cloud(0, -6) + flakes());
      case code >= 95:
        return wrap(cloud(0, -8, CLOUD_D) + bolt() + drops(2));
      default:
        return wrap(cloud());
    }
  }

  const DESC = {
    0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast",
    45: "Fog", 48: "Freezing fog",
    51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
    61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
    80: "Light showers", 81: "Showers", 82: "Heavy showers",
    85: "Snow showers", 86: "Snow showers",
    95: "Thunderstorm", 96: "Thunder & hail", 99: "Thunder & hail",
  };

  return { icon, describe: code => DESC[code] ?? "—" };
})();
