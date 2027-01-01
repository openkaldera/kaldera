import { typedNumber, type PlaceNumber } from "@openkaldera/registry";
import type { LonLat } from "@openkaldera/ui";
import type { Flow, PlaceReached, RunMap, SurveyMap, Volcano } from "./api";

export const MILLION = 1e6;

// Places on the map. The service works in metres east and north of the summit.

const LAT_M = 110_574;
const LON_M = 111_320;
const lonMetres = (lat: number) => LON_M * Math.cos((lat * Math.PI) / 180);

export const fromLocal = (c: LonLat, e: number, n: number): LonLat => ({ lon: c.lon + e / lonMetres(c.lat), lat: c.lat + n / LAT_M });
export const toLocal = (c: LonLat, p: LonLat): [e: number, n: number] => [(p.lon - c.lon) * lonMetres(c.lat), (p.lat - c.lat) * LAT_M];

export type Area = SurveyMap["area"];
export const cornersOf = (a: Area): LonLat[] => [{ lon: a.west, lat: a.south }, { lon: a.east, lat: a.north }];

/** The area a run's map covers, its outer cells included. */
export function runArea(m: RunMap, summit: LonLat): Area {
  const half = m.step_m / 2;
  const sw = fromLocal(summit, m.e0_m - half, m.n0_m - half);
  const ne = fromLocal(summit, m.e0_m + (m.cols - 0.5) * m.step_m, m.n0_m + (m.rows - 0.5) * m.step_m);
  return { west: sw.lon, south: sw.lat, east: ne.lon, north: ne.lat };
}

function bytes(b64: string): Uint8Array {
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** The chance at each cell, from the south-west. */
export const chances = (b64: string): Uint8Array => bytes(b64);

/** The chance at a position, 0 outside the map. */
export function chanceAt(m: RunMap, values: Uint8Array, summit: LonLat, p: LonLat): number {
  const [e, n] = toLocal(summit, p);
  const c = Math.round((e - m.e0_m) / m.step_m);
  const r = Math.round((n - m.n0_m) / m.step_m);
  return c < 0 || r < 0 || c >= m.cols || r >= m.rows ? 0 : (values[r * m.cols + c] ?? 0);
}

/** Heights or height changes at each cell, from the south-west; NaN where unknown. */
export function heights(m: Pick<SurveyMap, "values" | "low" | "high">): Float32Array {
  const b = bytes(m.values);
  const out = new Float32Array(b.length / 2);
  for (let i = 0; i < out.length; i++) {
    const v = b[2 * i]! | (b[2 * i + 1]! << 8);
    out[i] = v === 0 ? NaN : m.low + ((v - 1) / 65534) * (m.high - m.low);
  }
  return out;
}

/** The ends of a change map's colours: the change that all but the outermost hundredth stay within. */
export function changeLimit(v: Float32Array): number {
  const known = v.filter((x) => !Number.isNaN(x)).map(Math.abs).sort();
  return Math.max(0.5, known[Math.floor(known.length * 0.99)] ?? 0);
}

// The dome's outline

export type Ring = [lon: number, lat: number][];

export function circle(c: LonLat, radiusM: number): Ring {
  return Array.from({ length: 24 }, (_, i) => {
    const a = (i * Math.PI) / 12;
    const p = fromLocal(c, radiusM * Math.sin(a), radiusM * Math.cos(a));
    return [Number(p.lon.toFixed(7)), Number(p.lat.toFixed(7))];
  });
}

/** A line across the outline's middle, a third longer than the dome on each side. */
export function across(ring: Ring, way: "we" | "ns"): [Ring[number], Ring[number]] {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [w, e, s, n] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [x, y] = [(w + e) / 2, (s + n) / 2];
  return way === "we" ? [[w - (e - w) / 3, y], [e + (e - w) / 3, y]] : [[x, s - (n - s) / 3], [x, n + (n - s) / 3]];
}

// A scenario's values

export type Draft = {
  kind: Flow["kind"]; volLo: string; volHi: string; from: "sector" | "river"; azimuth: string; spread: string; distance: string; river: string; km: string; cloud: boolean; lineLo: string; lineHi: string;
};
export const EMPTY: Draft = { kind: "pyroclastic", volLo: "", volHi: "", from: "sector", azimuth: "", spread: "20", distance: "500", river: "", km: "2", cloud: true, lineLo: "0.3", lineHi: "0.45" };

const text = (v: number) => String(Number(v.toPrecision(6)));

export function draftOf(f: Flow): Draft {
  const s = f.start;
  return {
    ...EMPTY, kind: f.kind, volLo: text(f.volume_m3[0] / MILLION), volHi: text(f.volume_m3[1] / MILLION), from: s.type,
    ...(s.type === "sector" ? { azimuth: text(s.azimuth_deg), spread: text(s.spread_deg), distance: text(s.distance_m) } : { river: s.river, km: text(s.distance_km) }),
    cloud: f.surge !== null, ...(f.surge ? { lineLo: text(f.surge[0]), lineHi: text(f.surge[1]) } : {}),
  };
}

export type DraftProblem = "number" | "order" | "range" | "required";
export type DraftProblems = Partial<Record<"volume" | "azimuth" | "spread" | "distance" | "river" | "km" | "line", DraftProblem>>;
export const LIMITS = { volume: [0.001, 10_000], azimuth: [0, 360], spread: [0, 180], distance: [0, 20_000], km: [0, 30], line: [0.05, 1.5] } as const;

export function readDraft(d: Draft): { flow: Flow | null; problems: DraftProblems } {
  const problems: DraftProblems = {};
  const one = (k: "azimuth" | "spread" | "distance" | "km", v: string): number => {
    const x = typedNumber(v);
    if (x === null) problems[k] = "number";
    else if (x < LIMITS[k][0] || x > LIMITS[k][1]) problems[k] = "range";
    return x ?? 0;
  };
  const two = (k: "volume" | "line", lo: string, hi: string): [number, number] => {
    const [a, b] = [typedNumber(lo), typedNumber(hi)];
    if (a === null || b === null) problems[k] = "number";
    else if (a > b) problems[k] = "order";
    else if (a < LIMITS[k][0] || b > LIMITS[k][1]) problems[k] = "range";
    return [a ?? 0, b ?? 0];
  };
  const [lo, hi] = two("volume", d.volLo, d.volHi);
  if (d.from === "river" && !d.river) problems.river = "required";
  const start: Flow["start"] =
    d.from === "river"
      ? { type: "river", river: d.river, distance_km: one("km", d.km) }
      : { type: "sector", azimuth_deg: one("azimuth", d.azimuth), spread_deg: one("spread", d.spread), distance_m: one("distance", d.distance) };
  const surge = d.kind === "pyroclastic" && d.cloud ? two("line", d.lineLo, d.lineHi) : null;
  return Object.keys(problems).length ? { flow: null, problems } : { flow: { kind: d.kind, volume_m3: [lo * MILLION, hi * MILLION], start, surge }, problems };
}

// Results

/** Most likely first; places no flow reached follow, the nearest to the ash cloud's reach first. */
export const byChance = (a: PlaceReached, b: PlaceReached) => b.chance - a.chance || (b.surge ?? 0) - (a.surge ?? 0) || a.name.localeCompare(b.name);

/** Whether the settings or the elevation map changed after a run was made. */
export const outdated = (v: Volcano, s: { flow_settings: string; ground: { source: "map" | "tiles"; id: string } }): boolean =>
  s.flow_settings !== v.flow_settings || (s.ground.source === "map" ? s.ground.id : null) !== v.ground_map;

/** A place list may also give how many people live there. */
export const PEOPLE: PlaceNumber = { columns: ["population", "people", "inhabitants", "penduduk", "jiwa", "populasi"], low: 0, high: 100_000_000, whole: true };
