import { typedNumber, type PlaceNumber } from "@openkaldera/registry";
import type { LonLat } from "@openkaldera/ui";
import type { Eruption, Grid, Run } from "./api";

export const HOUR = 3_600_000;

// The grid on the map

/** Metres per degree, as the service's grid is laid out: level around the summit. */
const LAT_M = 110_574;
const LON_M = 111_320;

export function gridPoint(vent: LonLat, grid: Pick<Grid, "half_km" | "side">, col: number, row: number): LonLat {
  const step = (2 * grid.half_km * 1000) / (grid.side - 1);
  const half = grid.half_km * 1000;
  return { lon: vent.lon + (col * step - half) / (LON_M * Math.cos((vent.lat * Math.PI) / 180)), lat: vent.lat + (row * step - half) / LAT_M };
}

export type Ring = [col: number, row: number][];

/** The area where a grid's value reaches `from`, as pieces that meet without gaps: a square split where the value crosses. */
export function areaFrom(values: number[], side: number, from: number): Ring[] {
  const at = (c: number, r: number) => values[r * side + c] ?? 0;
  const out: Ring[] = [];
  for (let r = 0; r < side - 1; r++) {
    let run = -1;
    const flush = (end: number) => {
      if (run >= 0) out.push([[run, r], [end, r], [end, r + 1], [run, r + 1]]);
      run = -1;
    };
    for (let c = 0; c < side - 1; c++) {
      const corners: [number, number][] = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]];
      const inside = corners.map(([x, y]) => at(x, y) >= from);
      if (inside.every(Boolean)) {
        if (run < 0) run = c;
        continue;
      }
      flush(c);
      if (!inside.some(Boolean)) continue;
      const ring: Ring = [];
      corners.forEach((a, i) => {
        const b = corners[(i + 1) % 4]!;
        if (inside[i]) ring.push(a);
        if (inside[i] !== inside[(i + 1) % 4]) {
          const va = at(...a);
          const f = (from - va) / (at(...b) - va);
          ring.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
        }
      });
      out.push(ring);
    }
    flush(side - 1);
  }
  return out;
}

/** Whether a value of `from` or more lies on the outer line of the grid, so the area goes on beyond it. */
export const reachesEdge = (values: number[], side: number, from: number): boolean =>
  values.some((v, i) => v >= from && (i < side || i >= side * (side - 1) || i % side === 0 || i % side === side - 1));

/** The grid's value at a position, between its four neighbours; null outside the area. */
export function valueAt(values: number[], vent: LonLat, grid: Pick<Grid, "half_km" | "side">, p: LonLat): number | null {
  const step = (2 * grid.half_km * 1000) / (grid.side - 1);
  const x = ((p.lon - vent.lon) * LON_M * Math.cos((vent.lat * Math.PI) / 180) + grid.half_km * 1000) / step;
  const y = ((p.lat - vent.lat) * LAT_M + grid.half_km * 1000) / step;
  const last = grid.side - 1;
  if (x < 0 || y < 0 || x > last || y > last) return null;
  const c = Math.min(last - 1, Math.floor(x));
  const r = Math.min(last - 1, Math.floor(y));
  const at = (i: number, j: number) => values[j * grid.side + i] ?? 0;
  const [fx, fy] = [x - c, y - r];
  return (at(c, r) * (1 - fx) + at(c + 1, r) * fx) * (1 - fy) + (at(c, r + 1) * (1 - fx) + at(c + 1, r + 1) * fx) * fy;
}

// The outlook

/** The slot people care about first: the one now, or the next. */
export function firstSlot(runs: Pick<Run, "start" | "window_h">[], now: number): string | null {
  const starts = [...runs].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return (starts.find((r) => Date.parse(r.start) + r.window_h * HOUR > now) ?? starts.at(-1))?.start ?? null;
}

// Eruption values

export const TONNES = 1e9; // kg in a million tonnes
export const MAX_COLUMN_M = 45_000;
export const LEAST_ABOVE_M = 200;

export type Draft = { colLo: string; colHi: string; durLo: string; durHi: string; massKnown: boolean; massLo: string; massHi: string; median: string; sigma: string };

export const EMPTY: Draft = { colLo: "", colHi: "", durLo: "1", durHi: "3", massKnown: false, massLo: "", massHi: "", median: "1", sigma: "2" };

const text = (v: number) => String(Number(v.toPrecision(6)));

export const draftOf = (e: Eruption): Draft => ({
  colLo: text(e.column_m[0]), colHi: text(e.column_m[1]), durLo: text(e.duration_h[0]), durHi: text(e.duration_h[1]),
  massKnown: e.mass_kg !== null, massLo: e.mass_kg ? text(e.mass_kg[0] / TONNES) : "", massHi: e.mass_kg ? text(e.mass_kg[1] / TONNES) : "",
  median: text(e.grain.median_phi), sigma: text(e.grain.sigma_phi),
});

/** An observed height above the summit is uncertain by about a fifth either way. */
export function draftFromHeight(aboveSummitM: number, summitM: number): Draft {
  const top = (f: number) => String(Math.min(MAX_COLUMN_M, Math.max(Math.ceil((summitM + LEAST_ABOVE_M) / 100) * 100, Math.round((summitM + aboveSummitM * f) / 100) * 100)));
  return { ...EMPTY, colLo: top(0.8), colHi: top(1.2) };
}

export type DraftProblem = "number" | "order" | "low" | "range";
export type DraftProblems = Partial<Record<"column" | "duration" | "mass" | "median" | "sigma", DraftProblem>>;

function pair(lo: string, hi: string, least: number, most: number): [number, number] | DraftProblem {
  const [a, b] = [typedNumber(lo), typedNumber(hi)];
  if (a === null || b === null) return "number";
  if (a > b) return "order";
  return a < least || b > most ? "range" : [a, b];
}

export function readDraft(d: Draft, summitM: number): { eruption: Eruption | null; problems: DraftProblems } {
  const problems: DraftProblems = {};
  const keep = (k: "column" | "duration" | "mass", v: [number, number] | DraftProblem) => {
    if (typeof v !== "string") return v;
    problems[k] = v;
    return null;
  };
  const column = keep("column", pair(d.colLo, d.colHi, 0, MAX_COLUMN_M));
  if (column && column[0] < summitM + LEAST_ABOVE_M) problems.column = "low";
  const duration = keep("duration", pair(d.durLo, d.durHi, 0.05, 48));
  const mass = d.massKnown ? keep("mass", pair(d.massLo, d.massHi, 1e-4, 1e6)) : null;
  const median = typedNumber(d.median);
  const sigma = typedNumber(d.sigma);
  if (median === null || median < -4 || median > 7) problems.median = median === null ? "number" : "range";
  if (sigma === null || sigma < 0.3 || sigma > 4) problems.sigma = sigma === null ? "number" : "range";
  if (Object.keys(problems).length || !column || !duration || median === null || sigma === null) return { eruption: null, problems };
  return { eruption: { column_m: column, duration_h: duration, mass_kg: mass ? [mass[0] * TONNES, mass[1] * TONNES] : null, grain: { median_phi: median, sigma_phi: sigma } }, problems };
}

/** A place list may also give each place's height, metres above sea level. */
export const HEIGHT: PlaceNumber = { columns: ["elevation_m", "elevation", "height", "alt", "altitude", "ketinggian", "elevasi"], low: -430, high: 9000 };
