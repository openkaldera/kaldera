import type { FullRun, Grid, PlaceForecast, Run, Scenario, Volcano } from "../api";

const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const VENT = { lat: -7.54, lon: 100.446, elevation_m: 2900 };
const PLACES = [
  ["village-1", "Village 1", -7.571, 100.453], ["village-3", "Village 3", -7.512, 100.408], ["village-6", "Village 6", -7.598, 100.376], ["village-7", "Village 7", -7.483, 100.521], ["north-town", "North Town", -7.33, 100.49],
  ["west-town", "West Town", -7.475, 100.217], ["east-town", "East Town", -7.53, 100.6], ["south-city", "South City", -7.797, 100.37], ["airport", "Airport", -7.516, 100.757],
] as const;
export const SIZES = [
  { id: "as_small", title: "Small", column_m: [5000, 7000], duration_h: [0.5, 2], reach: 9 },
  { id: "as_medium", title: "Medium", column_m: [9000, 13000], duration_h: [1, 4], reach: 22 },
  { id: "as_large", title: "Large", column_m: [15000, 20000], duration_h: [3, 8], reach: 45 },
] as const;

const wind = (over: Partial<Volcano["wind"]> = {}): Volcano["wind"] => ({
  state: "ok", fetched_at: iso(Date.now() - 2 * HOUR), until: iso(Date.now() + 144 * HOUR), source: "simulated", model: "", attribution: "", attribution_url: "", problem: "", ...over,
});

export const volcano = (over: Partial<Volcano> = {}): Volcano => ({
  id: "volcano1", display_name: "Volcano 1", ...VENT, wind: wind(),
  settings: {
    levels: [1, 10, 100], half_km: 80, members: 30, outlook: { enabled: true, days: 3, every_h: 6 },
    model: { diffusion_m2s: 1000, fall_time_s: 3600, eddy_m2s: 0.04, lithic_kgm3: 2600, pumice_kgm3: 1000, alpha: 3, beta: 2, mass_spread: 0.3 },
    places: PLACES.map(([id, name, lat, lon]) => ({ id, name, lat, lon, elevation_m: null })),
  },
  settings_version: 1, settings_updated_by: "service:ashfall", settings_updated_at: iso(Date.now() - 48 * HOUR), validation: { validated: false, note: "", by: "", at: null }, ...over,
});

export const scenario = (i: number, over: Partial<Scenario> = {}): Scenario => {
  const { id, title, column_m, duration_h } = SIZES[i]!;
  return {
    id, volcano: "volcano1", version: 2, state: "approved", title, reason: "Sample values for the demonstration.",
    eruption: { column_m: [...column_m], duration_h: [...duration_h], mass_kg: null, grain: { median_phi: 1, sigma_phi: 2 } },
    created_by: "ana@office.example", created_at: iso(Date.now() - 72 * HOUR), updated_by: "ana@office.example", updated_at: iso(Date.now() - 72 * HOUR), approved_by: "budi@office.example", approved_at: iso(Date.now() - 60 * HOUR), ...over,
  };
};

/** Percent at a point east and north of the summit, km, for a deposit blown towards `deg`. */
function chanceAt(x: number, y: number, reach: number, deg: number, level: number): number {
  const a = (deg * Math.PI) / 180;
  const along = x * Math.sin(a) + y * Math.cos(a);
  const across = x * Math.cos(a) - y * Math.sin(a);
  const r = reach / 3 ** level;
  const d = Math.hypot((along - r * 0.7) / r, across / (r * 0.55));
  return Math.round(100 / (1 + Math.exp((d - 1) * 5)));
}

export function run(i: number, start: number, deg: number, over: Partial<Run> = {}): Run {
  const s = scenario(i);
  const places = PLACES.map(([id, name, lat, lon]): PlaceForecast => {
    const x = (lon - VENT.lon) * 111.32 * Math.cos((VENT.lat * Math.PI) / 180);
    const y = (lat - VENT.lat) * 110.574;
    const chance = [0, 1, 2].map((l) => chanceAt(x, y, SIZES[i]!.reach, deg, l));
    const load = chance[0]! / 10;
    return {
      id, name, lat, lon, elevation_m: 500, distance_km: Math.round(Math.hypot(x, y) * 10) / 10, direction_deg: Math.round((Math.atan2(x, y) * 180) / Math.PI + 360) % 360, chance,
      load_p10: load / 6, load_p50: load, load_p90: load * 5, arrival_min: chance[0]! < 10 ? null : 12 + 2 * Math.hypot(x, y),
    };
  });
  return {
    id: `ar_${i}_${start}`, kind: "outlook", volcano: "volcano1", start: iso(start), window_h: 6, status: "done", error: "", note: "", created_by: "service:ashfall", created_at: iso(Date.now() - HOUR), finished_at: iso(Date.now() - HOUR + 9000),
    model_version: "Tephra2 2.0 (ff621c6)", scenario: { id: s.id, version: 2, title: s.title }, vent: VENT, eruption: s.eruption, members: 30, levels: [1, 10, 100], ground: "tiles", wind: wind(), places, ...over,
  };
}

function grid(i: number, deg: number): Grid {
  const side = 65;
  const at = (k: number) => (k * 160) / (side - 1) - 80;
  const chance = [0, 1, 2].map((l) => Array.from({ length: side * side }, (_, n) => chanceAt(at(n % side), at(Math.floor(n / side)), SIZES[i]!.reach, deg, l)));
  return { half_km: 80, side, chance, load_p50: chance[0]!.map((c) => c / 10), mass_kg: { estimated: true, low: 4e9 * 6 ** i, middle: 9e9 * 6 ** i, high: 2.2e10 * 6 ** i } };
}

const slotStart = () => Math.floor(Date.now() / (6 * HOUR)) * 6 * HOUR;
const direction = (slot: number) => 250 + slot * 9;
const observed = () => run(1, Date.now() - HOUR, 265, { id: "ar_now", kind: "eruption", window_h: 0, scenario: null, created_by: "ana@office.example", note: "Column seen from the west post" });

export type AshfallOptions = { volcano?: Partial<Volcano>; scenarios?: Scenario[]; runs?: Run[]; outlook?: boolean };

/** Responses in the ash fall service's shapes, relative to now. */
export function ashfallApi(url: string, init?: { method?: string; body?: unknown }, o: AshfallOptions = {}): Response | null {
  const u = new URL(url, "http://x");
  if (!u.pathname.startsWith("/api/ashfall/v1/")) return null;
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const path = u.pathname.slice("/api/ashfall/v1".length);
  const method = init?.method ?? "GET";
  const slots = Array.from({ length: 12 }, (_, k) => k);
  if (method === "POST" && path === "/runs") return reply({ ...observed(), id: "ar_new", status: "queued", places: [] }, 202);
  if (method === "PUT" && path.endsWith("/settings")) return reply(volcano({ ...o.volcano, settings: JSON.parse(String(init?.body)).settings, settings_version: 2 }));
  if (method === "PUT" && path.endsWith("/validation")) return reply(volcano(o.volcano));
  if (method !== "GET") return reply(scenario(0));
  if (path === "/volcanoes") return reply({ volcanoes: [volcano(o.volcano)] });
  if (path === "/scenarios") return reply({ scenarios: o.scenarios ?? [scenario(0), scenario(1), scenario(2, { state: "draft", version: 1, approved_by: "", approved_at: null })] });
  if (path === "/outlook") return reply(o.outlook === false ? { runs: [], updated_at: null } : { runs: slots.flatMap((k) => [0, 1].map((i) => run(i, slotStart() + k * 6 * HOUR, direction(k)))), updated_at: iso(Date.now() - HOUR) });
  if (path === "/runs") return reply({ runs: o.runs ?? [observed()] });
  const id = path.split("/")[2] ?? "";
  const known = (o.runs ?? [observed()]).find((r) => r.id === id);
  if (known) return reply({ ...known, result: known.status === "done" ? grid(1, 265) : null } satisfies FullRun);
  const [, i, start] = id.split("_");
  if (start) return reply({ ...run(Number(i), Number(start), direction((Number(start) - slotStart()) / (6 * HOUR))), result: grid(Number(i), direction((Number(start) - slotStart()) / (6 * HOUR))) } satisfies FullRun);
  return reply({ detail: "no such run" }, 404);
}
