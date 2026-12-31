import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiFetch } from "@openkaldera/sdk";

const n = z.number();
const s = z.string();
const time = s.nullable();
const range = z.tuple([n, n]);

export const windSchema = z.object({ state: z.enum(["ok", "stale", "none"]), fetched_at: time, until: time, source: z.enum(["", "online", "file", "simulated"]), model: s, attribution: s, attribution_url: s, problem: s });
export const eruptionSchema = z.object({ column_m: range, duration_h: range, mass_kg: range.nullable(), grain: z.object({ median_phi: n, sigma_phi: n }) });
export const placeSchema = z.object({ id: s, name: s, lat: n, lon: n, elevation_m: n.nullable() });
export const settingsSchema = z.object({
  levels: z.array(n), half_km: n, members: n, outlook: z.object({ enabled: z.boolean(), days: n, every_h: n }),
  model: z.object({ diffusion_m2s: n, fall_time_s: n, eddy_m2s: n, lithic_kgm3: n, pumice_kgm3: n, alpha: n, beta: n, mass_spread: n }), places: z.array(placeSchema),
});
export const volcanoSchema = z.object({
  id: s, display_name: s, lat: n, lon: n, elevation_m: n.nullable(), wind: windSchema, settings: settingsSchema, settings_version: n, settings_updated_by: s, settings_updated_at: time,
  validation: z.object({ validated: z.boolean(), note: s, by: s, at: time }),
});
export const scenarioSchema = z.object({
  id: s, volcano: s, version: n, state: z.enum(["draft", "approved", "archived"]), title: s, reason: s, eruption: eruptionSchema,
  created_by: s, created_at: s, updated_by: s, updated_at: s, approved_by: s, approved_at: time,
});
export const placeForecastSchema = z.object({
  id: s, name: s, lat: n, lon: n, elevation_m: n, distance_km: n, direction_deg: n, chance: z.array(n), load_p10: n, load_p50: n, load_p90: n, arrival_min: n.nullable(),
});
export const gridSchema = z.object({
  half_km: n, side: n, chance: z.array(z.array(n)), load_p50: z.array(n), mass_kg: z.object({ estimated: z.boolean(), low: n, middle: n, high: n }),
});
export const runSchema = z.object({
  id: s, kind: z.enum(["eruption", "outlook"]), volcano: s, start: s, window_h: n, status: z.enum(["queued", "running", "done", "failed"]), error: s, note: s, created_by: s, created_at: s,
  finished_at: time, model_version: s, scenario: z.object({ id: s, version: n, title: s }).nullable(), vent: z.object({ lat: n, lon: n, elevation_m: n }), eruption: eruptionSchema,
  members: n, levels: z.array(n), ground: z.enum(["tiles", "none"]), wind: windSchema, places: z.array(placeForecastSchema),
});
const fullRunSchema = runSchema.extend({ result: gridSchema.nullable() });

export type Wind = z.infer<typeof windSchema>;
export type Eruption = z.infer<typeof eruptionSchema>;
export type Place = z.infer<typeof placeSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type Volcano = z.infer<typeof volcanoSchema>;
export type Scenario = z.infer<typeof scenarioSchema>;
export type PlaceForecast = z.infer<typeof placeForecastSchema>;
export type Grid = z.infer<typeof gridSchema>;
export type Run = z.infer<typeof runSchema>;
export type FullRun = z.infer<typeof fullRunSchema>;

const API = "/api/ashfall/v1";
const MINUTE = 60_000;
const path = (...parts: string[]) => [API, ...parts.map(encodeURIComponent)].join("/");
const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const unfinished = (r: Pick<Run, "status">) => r.status === "queued" || r.status === "running";

export const useVolcanoes = (enabled: boolean) =>
  useQuery({ queryKey: ["ashfall", "volcanoes"], queryFn: () => apiFetch(`${API}/volcanoes`, z.object({ volcanoes: z.array(volcanoSchema) })), enabled, refetchInterval: 5 * MINUTE });

const smallestFirst = (d: { scenarios: Scenario[] }) => ({ scenarios: [...d.scenarios].sort((a, b) => a.eruption.column_m[1] - b.eruption.column_m[1]) });
export const useScenarios = (volcano: string) =>
  useQuery({ queryKey: ["ashfall", "scenarios", volcano], queryFn: () => apiFetch(`${API}/scenarios?${new URLSearchParams({ volcano })}`, z.object({ scenarios: z.array(scenarioSchema) })), select: smallestFirst });

export const useOutlook = (volcano: string) =>
  useQuery({
    queryKey: ["ashfall", "outlook", volcano],
    queryFn: () => apiFetch(`${API}/outlook?${new URLSearchParams({ volcano })}`, z.object({ runs: z.array(runSchema), updated_at: time })),
    refetchInterval: MINUTE,
  });

export const useRuns = (volcano: string) =>
  useQuery({
    queryKey: ["ashfall", "runs", volcano],
    queryFn: () => apiFetch(`${API}/runs?${new URLSearchParams({ volcano, kind: "eruption", limit: "50" })}`, z.object({ runs: z.array(runSchema) })),
    refetchInterval: (q) => (q.state.data?.runs.some(unfinished) ? 3000 : MINUTE),
  });

export const useRun = (id: string) =>
  useQuery({ queryKey: ["ashfall", "run", id], queryFn: () => apiFetch(path("runs", id), fullRunSchema), refetchInterval: (q) => (q.state.data && !unfinished(q.state.data) ? false : 3000) });

function useSend<V, T>(fn: (v: V) => Promise<T>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: ["ashfall"] }) });
}

export type RunInput = { volcano: string; start: string; eruption: Eruption; note: string; confirm_old_wind: boolean };
export const useCreateRun = () => useSend((v: RunInput) => apiFetch(`${API}/runs`, runSchema, send("POST", v)));

export type ScenarioInput = { title: string; reason: string; eruption: Eruption };
export const useSaveScenario = (volcano: string, was: Scenario | null) =>
  useSend((v: ScenarioInput) => (was ? apiFetch(path("scenarios", was.id), scenarioSchema, send("PUT", { ...v, version: was.version })) : apiFetch(`${API}/scenarios`, scenarioSchema, send("POST", { ...v, volcano }))));
export const useApproveScenario = () => useSend((v: Scenario) => apiFetch(path("scenarios", v.id, "approve"), scenarioSchema, send("POST", { version: v.version })));
export const useArchiveScenario = () => useSend((v: Scenario) => apiFetch(path("scenarios", v.id), scenarioSchema, send("DELETE")));

export const useSaveSettings = (id: string) => useSend((v: { version: number; settings: Settings }) => apiFetch(path("volcanoes", id, "settings"), volcanoSchema, send("PUT", v)));
export const useSaveValidation = (id: string) => useSend((v: { validated: boolean; note: string }) => apiFetch(path("volcanoes", id, "validation"), volcanoSchema, send("PUT", v)));
