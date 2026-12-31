import type { Forecast, Hour } from "../api";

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

/** Responses in the weather service's shapes, relative to now. */
export function weatherApi(url: string, over: Partial<Forecast> = {}, configured = true): Response | null {
  const u = new URL(url, "http://x");
  if (!u.pathname.startsWith("/api/weather/v1/forecasts")) return null;
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const f = forecast(over);
  if (u.pathname === "/api/weather/v1/forecasts") return reply({ configured, forecasts: configured ? [f] : [] });
  if (u.pathname.endsWith("/wind")) return reply({ volcano: "volcano1", at: u.searchParams.get("at"), height_m: Number(u.searchParams.get("height_m")), speed_ms: 7.4, direction_deg: 95, toward_deg: 275, temperature_c: 4, fetched_at: f.fetched_at, state: f.state });
  const from = Date.parse(u.searchParams.get("from")!);
  const to = Date.parse(u.searchParams.get("to")!);
  return reply({ forecast: f, from: new Date(from).toISOString(), to: new Date(to).toISOString(), hours: hours(from, (to - from) / HOUR) });
}
