import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiFetch } from "@openkaldera/sdk";

const n = z.number();
const s = z.string();
const time = s.nullable();
const range = z.tuple([n, n]);

const valuesSchema = z.object({ section: n, planimetric: n, speed_ms: range });
export const placeSchema = z.object({ id: s, name: s, lat: n, lon: n, population: n.nullable() });
export const settingsSchema = z.object({
  flow: z.object({ half_km: n, members: n, terrain_error_m: n, spread: n, pyroclastic: valuesSchema, lahar: valuesSchema }),
  dome: z.object({ outline: z.array(range), margin_m: n, alike_m: n, reference: s }),
  places: z.array(placeSchema),
});
export const volcanoSchema = z.object({
  id: s, display_name: s, lat: n, lon: n, elevation_m: n.nullable(), ground_map: time, settings: settingsSchema, settings_version: n, flow_settings: s, settings_updated_by: s, settings_updated_at: time,
  validation: z.object({ validated: z.boolean(), note: s, by: s, at: time }),
});
export const METHODS = ["drone", "lidar", "aircraft", "satellite", "ground", "other"] as const;
const areaSchema = z.object({ west: n, south: n, east: n, north: n });
export const surveySchema = z.object({
  id: s, volcano: s, kind: z.enum(["ground", "dome"]), title: s, method: z.enum(METHODS), accuracy_m: n, note: s, excluded: s, surveyed_at: s, file_name: s, file_bytes: n,
  step_m: n, area: areaSchema, low_m: n, high_m: n, known: n, created_by: s, created_at: s,
});
const shiftSchema = z.object({ east_m: n, north_m: n, up_m: n });
export const surveyMapSchema = z.object({ area: areaSchema, cols: n, rows: n, step_m: n, low: n, high: n, values: s, shift: shiftSchema.nullable() });
export const profileSchema = z.object({ distance_m: z.array(n), elevation_m: z.array(n.nullable()), against_m: z.array(n.nullable()).nullable() });
export const comparisonSchema = z.object({
  covered: n, volume_m3: n.nullable(), plus_minus_m3: n.nullable(), added_m3: n.nullable(), removed_m3: n.nullable(), error_m: n.nullable(), highest_rise_m: n.nullable(),
  shift: shiftSchema.nullable(), top_m: z.tuple([n.nullable(), n.nullable()]),
});
export const growthPointSchema = z.object({
  survey: s, at: s, since_reference: comparisonSchema.nullable(), before: time, since_before: comparisonSchema.nullable(), rate: z.object({ days: n, m3_per_day: n, plus_minus: n }).nullable(),
});
export const growthSchema = z.object({ outline: z.boolean(), reference: time, pending: n, surveys: z.array(growthPointSchema) });

export const flowSchema = z.object({
  kind: z.enum(["pyroclastic", "lahar"]),
  volume_m3: range,
  start: z.discriminatedUnion("type", [
    z.object({ type: z.literal("sector"), azimuth_deg: n, spread_deg: n, distance_m: n }),
    z.object({ type: z.literal("river"), river: s, distance_km: n, name: s.optional() }),
  ]),
  surge: range.nullable(),
});
export const placeReachedSchema = z.object({
  id: s, name: s, kind: s, lat: n, lon: n, population: n.nullable(), river: s, distance_km: n.nullable(), chance: n, surge: n.nullable(), covered: z.boolean(), arrival_min: range.nullable(),
});
export const riverReachedSchema = z.object({ id: s, name: s, chance: n, furthest_km: range.nullable() });
export const summarySchema = z.object({
  summit: z.object({ lat: n, lon: n }), members: n, ground: z.object({ source: z.enum(["map", "tiles"]), id: s, title: s, step_m: n, half_km: n }), flow_settings: s,
  runout_m: z.tuple([n, n, n]), left_percent: n, places: z.array(placeReachedSchema), rivers: z.array(riverReachedSchema),
});
export const runSchema = z.object({
  id: s, volcano: s, scenario: s, scenario_version: n, flow: flowSchema, status: z.enum(["queued", "running", "done", "failed"]), error: s, created_by: s, created_at: s, finished_at: time,
  model_version: s, summary: summarySchema.nullable(),
});
export const runMapSchema = z.object({ e0_m: n, n0_m: n, step_m: n, cols: n, rows: n, flow: s, surge: time });
const fullRunSchema = runSchema.extend({ result: runMapSchema.nullable() });
export const scenarioSchema = z.object({
  id: s, volcano: s, version: n, state: z.enum(["draft", "approved", "archived"]), title: s, reason: s, flow: flowSchema,
  created_by: s, created_at: s, updated_by: s, updated_at: s, approved_by: s, approved_at: time, run: runSchema.nullable(),
});
const inputsSchema = z.object({ rivers: z.array(z.object({ id: s, name: s, line: z.array(range) })) });
const riversSchema = z.object({ rivers: z.array(z.object({ id: s, display_name: s })) });

export type Place = z.infer<typeof placeSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type Volcano = z.infer<typeof volcanoSchema>;
export type Survey = z.infer<typeof surveySchema>;
export type SurveyMap = z.infer<typeof surveyMapSchema>;
export type Profile = z.infer<typeof profileSchema>;
export type Comparison = z.infer<typeof comparisonSchema>;
export type GrowthPoint = z.infer<typeof growthPointSchema>;
export type Growth = z.infer<typeof growthSchema>;
export type Flow = z.infer<typeof flowSchema>;
export type PlaceReached = z.infer<typeof placeReachedSchema>;
export type Summary = z.infer<typeof summarySchema>;
export type Run = z.infer<typeof runSchema>;
export type FullRun = z.infer<typeof fullRunSchema>;
export type RunMap = z.infer<typeof runMapSchema>;
export type Scenario = z.infer<typeof scenarioSchema>;
export type River = { id: string; line: [number, number][] };

const API = "/api/terrain/v1";
const MINUTE = 60_000;
const path = (...parts: string[]) => [API, ...parts.map(encodeURIComponent)].join("/");
const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const unfinished = (r: Pick<Run, "status"> | null) => r?.status === "queued" || r?.status === "running";

export const useVolcanoes = (enabled: boolean) =>
  useQuery({ queryKey: ["terrain", "volcanoes"], queryFn: () => apiFetch(`${API}/volcanoes`, z.object({ volcanoes: z.array(volcanoSchema) })), enabled, refetchInterval: 5 * MINUTE });

export const useScenarios = (volcano: string) =>
  useQuery({
    queryKey: ["terrain", "scenarios", volcano],
    queryFn: () => apiFetch(`${API}/scenarios?${new URLSearchParams({ volcano })}`, z.object({ scenarios: z.array(scenarioSchema) })),
    refetchInterval: (q) => (q.state.data?.scenarios.some((x) => unfinished(x.run)) ? 2000 : MINUTE),
  });

export const useRun = (id: string) =>
  useQuery({ queryKey: ["terrain", "run", id], queryFn: () => apiFetch(path("runs", id), fullRunSchema), refetchInterval: (q) => (q.state.data && !unfinished(q.state.data) ? false : 2000) });

/** The valleys a run was compared with, as it read them. */
export const useRunRivers = (id: string) =>
  useQuery({ queryKey: ["terrain", "inputs", id], queryFn: () => apiFetch(path("runs", id, "inputs"), inputsSchema), select: (d): River[] => d.rivers, staleTime: Infinity });

export const useRivers = (volcano: string, enabled: boolean) =>
  useQuery({ queryKey: ["terrain", "rivers", volcano], queryFn: () => apiFetch(`/api/lahar/v1/rivers?${new URLSearchParams({ volcano })}`, riversSchema), enabled, staleTime: MINUTE });

export const useSurveys = (volcano: string) =>
  useQuery({ queryKey: ["terrain", "surveys", volcano], queryFn: () => apiFetch(`${API}/surveys?${new URLSearchParams({ volcano })}`, z.object({ surveys: z.array(surveySchema) })) });

export const useGrowth = (volcano: string) =>
  useQuery({ queryKey: ["terrain", "growth", volcano], queryFn: () => apiFetch(path("volcanoes", volcano, "growth"), growthSchema), refetchInterval: (q) => (q.state.data?.pending ? 2000 : MINUTE) });

const against = (other: string | null): Record<string, string> => (other ? { against: other } : {});
/** Heights of a survey, or with `other` the change since that one. The mark makes it read again when the dome's settings change. */
export const useSurveyMap = (id: string, other: string | null, mark: number) =>
  useQuery({ queryKey: ["terrain", "map", id, other, mark], queryFn: () => apiFetch(`${path("surveys", id, "map")}?${new URLSearchParams(against(other))}`, surveyMapSchema), staleTime: Infinity });

export const useProfile = (id: string, other: string | null, from: string, to: string) =>
  useQuery({ queryKey: ["terrain", "profile", id, other, from, to], queryFn: () => apiFetch(`${path("surveys", id, "profile")}?${new URLSearchParams({ from, to, ...against(other) })}`, profileSchema), staleTime: Infinity });

function useSend<V, T>(fn: (v: V) => Promise<T>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: ["terrain"] }) });
}

export type ScenarioInput = { title: string; reason: string; flow: Flow };
export const useSaveScenario = (volcano: string, was: Scenario | null) =>
  useSend((v: ScenarioInput) => (was ? apiFetch(path("scenarios", was.id), scenarioSchema, send("PUT", { ...v, version: was.version })) : apiFetch(`${API}/scenarios`, scenarioSchema, send("POST", { ...v, volcano }))));
export const useRunScenario = () => useSend((v: Scenario) => apiFetch(path("scenarios", v.id, "run"), scenarioSchema, send("POST", { version: v.version })));
export const useApproveScenario = () => useSend((v: Scenario) => apiFetch(path("scenarios", v.id, "approve"), scenarioSchema, send("POST", { version: v.version })));
export const useArchiveScenario = () => useSend((v: Scenario) => apiFetch(path("scenarios", v.id), scenarioSchema, send("DELETE")));

export type SurveyMeta = { kind: Survey["kind"]; title: string; surveyed_at: string; method: Survey["method"]; accuracy_m: number; note: string };
export const useUploadSurvey = (volcano: string) =>
  useSend(({ file, meta }: { file: File; meta: SurveyMeta }) =>
    apiFetch(`${API}/surveys?${new URLSearchParams({ volcano, file_name: file.name, ...meta, accuracy_m: String(meta.accuracy_m) })}`, surveySchema, { method: "POST", body: file, headers: { "Content-Type": "image/tiff" } }));
export const useUpdateSurvey = () => useSend(({ id, ...v }: { id: string } & Partial<SurveyMeta & { excluded: string }>) => apiFetch(path("surveys", id), surveySchema, send("PATCH", v)));
export const useDeleteSurvey = () => useSend((id: string) => apiFetch(path("surveys", id), z.unknown(), send("DELETE")));

export const useSaveSettings = (id: string) => useSend((v: { version: number; settings: Settings }) => apiFetch(path("volcanoes", id, "settings"), volcanoSchema, send("PUT", v)));
export const useSaveValidation = (id: string) => useSend((v: { validated: boolean; note: string }) => apiFetch(path("volcanoes", id, "validation"), volcanoSchema, send("PUT", v)));
