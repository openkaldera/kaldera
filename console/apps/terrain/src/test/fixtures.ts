import type { Comparison, FullRun, Growth, Scenario, Survey, SurveyMap, Volcano } from "../api";

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const SUMMIT = { lat: -7.54, lon: 100.446 };
const AREA = { west: 100.444, south: -7.542, east: 100.448, north: -7.538 };
const SIDE = 16;

const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
/** Numbers as the service packs them: 0 where unknown, else 1 to 65535 from low to high. */
export function pack(values: (number | null)[], low: number, high: number): string {
  const out = new Uint8Array(values.length * 2);
  values.forEach((v, i) => {
    const n = v === null ? 0 : 1 + Math.round(((v - low) / (high - low)) * 65534);
    out[2 * i] = n & 255;
    out[2 * i + 1] = n >> 8;
  });
  return encode(out);
}
const cells = (f: (x: number, y: number) => number) => Array.from({ length: SIDE * SIDE }, (_, i) => f((i % SIDE) - (SIDE - 1) / 2, Math.floor(i / SIDE) - (SIDE - 1) / 2));

export const volcano = (over: Partial<Volcano> = {}): Volcano => ({
  id: "volcano1", display_name: "Volcano 1", ...SUMMIT, elevation_m: 2900, ground_map: "sv_ground",
  settings: {
    flow: { half_km: 15, members: 100, terrain_error_m: 5, spread: 0.3, pyroclastic: { section: 0.05, planimetric: 35, speed_ms: [15, 50] }, lahar: { section: 0.05, planimetric: 200, speed_ms: [4, 12] } },
    dome: { outline: [[100.445, -7.541], [100.447, -7.541], [100.447, -7.539], [100.445, -7.539]], margin_m: 50, alike_m: 20, reference: "" },
    places: [{ id: "village-1", name: "Village 1", lat: -7.571, lon: 100.453, population: 1200 }],
  },
  settings_version: 3, flow_settings: "a1", settings_updated_by: "ana@office.example", settings_updated_at: ago(3), validation: { validated: false, note: "", by: "", at: null }, ...over,
});

export const survey = (id: string, kind: Survey["kind"], days: number, over: Partial<Survey> = {}): Survey => ({
  id, volcano: "volcano1", kind, title: kind === "ground" ? "Whole volcano" : `Flight ${id.slice(3)}`, method: kind === "ground" ? "lidar" : "drone", accuracy_m: 0.3, note: "", excluded: "", surveyed_at: ago(days), file_name: `${id}.tif`, file_bytes: 4_200_000,
  step_m: kind === "ground" ? 10 : 1, area: AREA, low_m: 2700, high_m: 2950, known: 0.98, created_by: "ana@office.example", created_at: ago(days - 1), ...over,
});
export const SURVEYS = [survey("sv_ground", "ground", 200), survey("sv_1", "dome", 60), survey("sv_2", "dome", 30), survey("sv_3", "dome", 2)];

const compared = (volume: number, over: Partial<Comparison> = {}): Comparison => ({
  covered: 0.97, volume_m3: volume, plus_minus_m3: 4200, added_m3: volume + 9000, removed_m3: 9000, error_m: 0.25, highest_rise_m: 22, shift: { east_m: 0.4, north_m: -0.2, up_m: 0.1 }, top_m: [2931, 2948], ...over,
});
export const growth = (over: Partial<Growth> = {}): Growth => ({
  outline: true, reference: "sv_1", pending: 0,
  surveys: [
    { survey: "sv_1", at: SURVEYS[1]!.surveyed_at, since_reference: null, before: null, since_before: null, rate: null },
    { survey: "sv_2", at: SURVEYS[2]!.surveyed_at, since_reference: compared(310_000), before: "sv_1", since_before: compared(310_000), rate: { days: 30, m3_per_day: 10_333, plus_minus: 140 } },
    { survey: "sv_3", at: SURVEYS[3]!.surveyed_at, since_reference: compared(842_000), before: "sv_2", since_before: compared(532_000), rate: { days: 28, m3_per_day: 19_000, plus_minus: 150 } },
  ],
  ...over,
});

export const run = (over: Partial<FullRun> = {}): FullRun => ({
  id: "run_1", volcano: "volcano1", scenario: "fs_1", scenario_version: 2, status: "done", error: "", created_by: "ana@office.example", created_at: ago(2), finished_at: ago(2), model_version: "flow-path 1",
  flow: { kind: "pyroclastic", volume_m3: [500_000, 2_000_000], start: { type: "sector", azimuth_deg: 225, spread_deg: 20, distance_m: 500 }, surge: [0.3, 0.45] },
  summary: {
    summit: SUMMIT, members: 100, ground: { source: "map", id: "sv_ground", title: "Whole volcano", step_m: 30, half_km: 15 }, flow_settings: "a1", runout_m: [3200, 4700, 6900], left_percent: 0,
    places: [
      { id: "village-6", name: "Village 6", kind: "gauge", lat: -7.56, lon: 100.43, population: null, river: "West River", distance_km: 4, chance: 64, surge: 80, covered: true, arrival_min: [1.4, 5.2] },
      { id: "village-1", name: "Village 1", kind: "place", lat: -7.571, lon: 100.453, population: 1200, river: "", distance_km: null, chance: 2, surge: 12, covered: true, arrival_min: null },
      { id: "south-city", name: "South City", kind: "place", lat: -7.9, lon: 100.37, population: 50_000, river: "", distance_km: null, chance: 0, surge: null, covered: false, arrival_min: null },
    ],
    rivers: [{ id: "west-river", name: "West River", chance: 88, furthest_km: [2.1, 5.6] }, { id: "east-river", name: "East River", chance: 0, furthest_km: null }],
  },
  result: {
    e0_m: -3000, n0_m: -3000, step_m: 400, cols: SIDE, rows: SIDE,
    flow: encode(Uint8Array.from(cells((x, y) => (Math.abs(x - y) < 1.5 && x < 0 ? 70 : 0)))), surge: encode(Uint8Array.from(cells((x, y) => (Math.abs(x - y) < 4 && x < 1 ? 85 : 0)))),
  },
  ...over,
});

export function scenario(over: Partial<Scenario> = {}): Scenario {
  const { result: _, ...r } = run();
  return {
    id: "fs_1", volcano: "volcano1", version: 2, state: "approved", title: "Dome collapse to the south-west", reason: "Sample values for the demonstration.", flow: r.flow,
    created_by: "ana@office.example", created_at: ago(9), updated_by: "ana@office.example", updated_at: ago(3), approved_by: "budi@office.example", approved_at: ago(2), run: r, ...over,
  };
}
export const SCENARIOS = [
  scenario(),
  scenario({ id: "fs_2", title: "Lahar down the West River", state: "draft", approved_by: "", approved_at: null, flow: { kind: "lahar", volume_m3: [100_000, 300_000], start: { type: "river", river: "west-river", distance_km: 2, name: "West River" }, surge: null } }),
];

const surveyMap = (change: boolean): SurveyMap => {
  const [low, high] = change ? [-5, 25] : [2700, 2950];
  const bump = (x: number, y: number) => Math.exp(-(x * x + y * y) / 20);
  return { area: AREA, cols: SIDE, rows: SIDE, step_m: 28, low, high, values: pack(cells((x, y) => (change ? 22 * bump(x, y) : 2760 + 170 * bump(x, y))), low, high), shift: change ? { east_m: 0.4, north_m: -0.2, up_m: 0.1 } : null };
};

export type TerrainOptions = { volcanoes?: Volcano[]; scenarios?: Scenario[]; surveys?: Survey[]; growth?: Growth; run?: FullRun };
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

/** The terrain service's answers, or null for an address of another service. */
export function terrainApi(url: string, init?: RequestInit, o: TerrainOptions = {}): Response | null {
  const u = new URL(url, "http://x");
  if (!u.pathname.startsWith("/api/terrain/v1/")) return null;
  const [kind, id, part] = u.pathname.slice("/api/terrain/v1/".length).split("/");
  const { volcanoes = [volcano()], scenarios = SCENARIOS, surveys = SURVEYS, growth: g = growth(), run: r = run() } = o;
  const body = typeof init?.body === "string" ? (JSON.parse(init.body) as object) : {};
  if (init?.method === "DELETE" && kind === "surveys") return new Response(null, { status: 204 });
  if (init?.method && init.method !== "GET") return json(kind === "scenarios" ? { ...(scenarios.find((s) => s.id === id) ?? scenario({ id: "fs_new" })), ...body, state: "draft" } : kind === "surveys" ? { ...(surveys.find((s) => s.id === id) ?? survey("sv_new", "dome", 1)), ...body } : volcanoes[0]);
  if (kind === "volcanoes") return json(part === "growth" ? g : { volcanoes });
  if (kind === "scenarios") return json({ scenarios });
  if (kind === "runs")
    return json(part === "inputs" ? { rivers: [{ id: "west-river", name: "West River", line: [[100.44, -7.545], [100.42, -7.565]] }] } : r);
  if (kind === "surveys" && !id) return json({ surveys });
  if (part === "map") return json(surveyMap(u.searchParams.has("against")));
  if (part === "profile") {
    const at = Array.from({ length: 40 }, (_, i) => i * 10);
    const z = (top: number) => at.map((d) => 2760 + top * Math.exp(-(((d - 195) / 80) ** 2)));
    return json({ distance_m: at, elevation_m: z(180), against_m: u.searchParams.has("against") ? z(160) : null });
  }
  return null;
}
