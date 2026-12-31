import type { Forecast, Hour, Reading, Station } from "../api";

const HOUR = 3_600_000;
const LEVELS = [[1000, 110], [850, 1500], [700, 3110], [600, 4380], [500, 5840], [400, 7560], [300, 9640], [250, 10900], [200, 12380], [150, 14180], [100, 16610], [70, 18700], [50, 20700], [30, 23950], [10, 31200]] as const;

export function hours(from: number, count: number): Hour[] {
  return Array.from({ length: count }, (_, i) => {
    const at = from + i * HOUR;
    const h = new Date(at).getUTCHours();
    return {
      at: new Date(at).toISOString(), rain_mm: h >= 7 && h <= 10 ? 3.5 : 0, temperature_c: 14, speed_ms: 3, direction_deg: 100,
      levels: LEVELS.map(([pressure_hpa, height_m]) => {
        const jet = Math.exp(-(((height_m / 1000 - 12.5) / 4.5) ** 2));
        const u = -5 + 30 * jet - (height_m > 18000 ? 9 : 0);
        const v = 2 * Math.sin((i / 24) * Math.PI);
        return { pressure_hpa, height_m, speed_ms: Math.round(Math.hypot(u, v) * 10) / 10, direction_deg: Math.round((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360, temperature_c: Math.round(27 - 6.3 * Math.min(16.6, height_m / 1000)) };
      }),
    };
  });
}

export const forecast = (over: Partial<Forecast> = {}): Forecast => ({
  volcano: "volcano1", display_name: "Volcano 1", elevation_m: 2900, source: "simulated", model: "", attribution: "", attribution_url: "", state: "ok",
  fetched_at: new Date(Date.now() - 50 * 60_000).toISOString(), until: new Date(Date.now() + 6 * 24 * HOUR).toISOString(), problem: "", ...over,
});

const TEN = 600_000;

export const readings = (from: number, to: number): Reading[] =>
  Array.from({ length: Math.max(0, Math.floor((to - from) / TEN)) }, (_, i) => {
    const at = from + i * TEN;
    const h = new Date(at).getUTCHours();
    return { at: new Date(at).toISOString(), speed_ms: 4, gust_ms: 7.5, direction_deg: 90, temperature_c: 18.5, humidity_pct: 82, pressure_hpa: 871.2, rain_mm: h >= 7 && h <= 10 ? 0.4 : 0 };
  });

export const station = (over: Partial<Station> = {}): Station => ({
  id: "ws-post", display_name: "Post Bravo", volcano: "volcano1", site_id: "site-pos-bravo", station: "WX01", lat: -7.48, lon: 100.42, elevation_m: 1300,
  channels: { wind_speed: "wind-speed", wind_gust: "wind-gust", wind_direction: "wind-direction", temperature: "air-temp", humidity: "humidity", pressure: "pressure", rain: "rain" },
  rain_total: false, active: true, state: "ok", last_at: new Date(Date.now() - 60_000).toISOString(), problems: [],
  latest: { ...readings(Date.now() - TEN, Date.now())[0]!, rain_1h_mm: 1.2, rain_24h_mm: 9.6 }, ...over,
});

export const stations = (): Station[] => [
  station(),
  station({ id: "ws-summit", display_name: "Summit east", station: "WX02", site_id: null, lat: -7.52, lon: 100.46, elevation_m: 2280, channels: { wind_speed: "ws", wind_direction: "wd", rain: "rain" }, rain_total: true, state: "late",
    last_at: new Date(Date.now() - 50 * 60_000).toISOString(), problems: ['channel rain has the unit "V", which is not one for rain'] }),
];

/** Responses in the weather service's shapes, relative to now. */
export function weatherApi(url: string, over: Partial<Forecast> = {}, configured = true): Response | null {
  const u = new URL(url, "http://x");
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (u.pathname === "/api/weather/v1/stations") return reply({ configured: true, simulated: false, stations: stations() });
  const own = u.pathname.match(/^\/api\/weather\/v1\/stations\/([^/]+)\/(records|wind)$/);
  if (own?.[2] === "wind") return reply({ station: own[1], from: u.searchParams.get("from"), to: u.searchParams.get("to"), speed_ms: 4.2, gust_ms: 7.5, direction_deg: 90, toward_deg: 270, records: 3 });
  if (own) return reply({ station: own[1], step_minutes: 10, records: readings(Date.parse(u.searchParams.get("from")!), Math.min(Date.now(), Date.parse(u.searchParams.get("to")!))) });
  if (!u.pathname.startsWith("/api/weather/v1/forecasts")) return null;
  const f = forecast(over);
  if (u.pathname === "/api/weather/v1/forecasts") return reply({ configured, forecasts: configured ? [f] : [] });
  if (u.pathname.endsWith("/wind")) return reply({ volcano: "volcano1", at: u.searchParams.get("at"), height_m: Number(u.searchParams.get("height_m")), speed_ms: 7.4, direction_deg: 95, toward_deg: 275, temperature_c: 4, fetched_at: f.fetched_at, state: f.state });
  const from = Date.parse(u.searchParams.get("from")!);
  const to = Date.parse(u.searchParams.get("to")!);
  return reply({ forecast: f, from: new Date(from).toISOString(), to: new Date(to).toISOString(), hours: hours(from, (to - from) / HOUR) });
}
