import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiFetch } from "@openkaldera/sdk";

const n = z.number();
const s = z.string();
const time = s.nullable();

export const STEP_KINDS = ["quakes", "tremor", "explosion", "gas", "observation", "message"] as const;
export const QUAKES = ["vt", "mp", "lf", "rockfall"] as const;
export const ACTIONS = ["acknowledge", "level", "assessment", "eruption", "aviation", "broadcast", "manual"] as const;
export const COLOURS = ["green", "yellow", "orange", "red"] as const;
export const WINDS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW", "vertical"] as const;
export const PLUMES = ["white", "grey", "dark_grey", "black"] as const;

const stepSchema = z.object({
  id: s, at_min: n, kind: z.enum(STEP_KINDS), title: s, duration_min: n, quake: s, per_hour: n, depth_km: n, size: n, so2_t_d: n, height_m: n, drift: s, colour: s, from: s, text: s,
});
const expectationSchema = z.object({ id: s, title: s, action: z.enum(ACTIONS), after_step: s, within_min: n, level: s, colour: s, avoid: z.boolean() });
export const scenarioSchema = z.object({
  id: s, title: s, description: s, language: z.enum(["en", "id"]), built_in: z.boolean(), duration_min: n, replay_from: time,
  steps: z.array(stepSchema), expectations: z.array(expectationSchema), version: n, updated_at: s, updated_by: s,
});
const stepStateSchema = z.object({
  id: s, status: z.enum(["waiting", "running", "done", "failed", "skipped"]), at: time, error: s, detected_at: time, alarm_id: s, alarm_title: s, noticed_at: time, noticed_by: s, marked_by: s, sent: n,
});
const expectationStateSchema = z.object({
  id: s, status: z.enum(["waiting", "done", "late", "missed", "not_needed"]), from: time, due: time, at: time, by: s, what: s, note: s, marked_by: s,
});
export const runSchema = z.object({
  id: s, title: s, status: z.enum(["running", "ended"]), volcano: z.object({ id: s, display_name: s }), scenario: scenarioSchema.nullable(),
  started_at: s, started_by: s, ends_at: s, ended_at: time, ended_by: s, steps: z.array(stepStateSchema), expectations: z.array(expectationStateSchema),
  messages: z.array(z.object({ id: s, at: s, from: s, text: s, step_id: s, sent_by: s })),
  notes: z.array(z.object({ id: s, at: s, by: s, text: s })),
  debrief: z.object({ went_well: s, improve: s, by: s, at: time }), problems: z.array(s),
});
export const SOURCES = ["registry", "ingest", "fdsnws", "alarms", "events", "aviation", "broadcast", "obslog", "gas"] as const;
export const statusSchema = z.object({
  feed: z.object({ streams: n, sent_to: time, error: s }),
  sources: z.array(z.object({ id: z.enum(SOURCES), configured: z.boolean(), error: s, at: time })),
  running: time,
  standing_alarms: z.array(s),
});

export type Step = z.infer<typeof stepSchema>;
export type Expectation = z.infer<typeof expectationSchema>;
export type Scenario = z.infer<typeof scenarioSchema>;
export type StepState = z.infer<typeof stepStateSchema>;
export type ExpectationState = z.infer<typeof expectationStateSchema>;
export type Run = z.infer<typeof runSchema>;
export type Status = z.infer<typeof statusSchema>;
export type ScenarioInput = Pick<Scenario, "title" | "description" | "language" | "duration_min" | "replay_from" | "steps" | "expectations"> & { version?: number };

const API = "/api/exercises/v1";
const path = (...parts: string[]) => [API, ...parts.map(encodeURIComponent)].join("/");
const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const useStatus = (enabled = true) =>
  useQuery({ queryKey: ["exercises", "status"], queryFn: () => apiFetch(`${API}/status`, statusSchema), enabled, refetchInterval: 5000, retry: false });

export const useRuns = (enabled: boolean) =>
  useQuery({ queryKey: ["exercises", "runs"], queryFn: () => apiFetch(`${API}/runs`, z.object({ runs: z.array(runSchema) })), enabled, refetchInterval: 15_000 });

/** An ended exercise is read again too: its last decisions may still be looked up. */
export const useRun = (id: string, enabled = true) =>
  useQuery({
    queryKey: ["exercises", "run", id],
    queryFn: () => apiFetch(path("runs", id), runSchema),
    enabled: enabled && id !== "",
    refetchInterval: (q) => (q.state.data?.status === "ended" ? 30_000 : 3000),
  });

export const useScenarios = (enabled: boolean) =>
  useQuery({ queryKey: ["exercises", "scenarios"], queryFn: () => apiFetch(`${API}/scenarios`, z.object({ scenarios: z.array(scenarioSchema) })), enabled });

function useSend<V, T>(fn: (v: V) => Promise<T>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: ["exercises"] }) });
}

export const useStart = () => useSend((v: { title: string; scenario_id: string; volcano: string }) => apiFetch(`${API}/runs`, runSchema, send("POST", v)));
export const useStop = (id: string) => useSend(() => apiFetch(path("runs", id, "stop"), runSchema, send("POST")));
export const useRemoveRun = () => useSend((id: string) => apiFetch(path("runs", id), z.unknown(), send("DELETE")));
export const useSendMessage = (id: string) => useSend((v: { from: string; text: string }) => apiFetch(path("runs", id, "messages"), runSchema, send("POST", v)));
export const useAddNote = (id: string) => useSend((text: string) => apiFetch(path("runs", id, "notes"), runSchema, send("POST", { text })));
export type StepChange = { action: "start" | "skip" | "noticed" | "clear"; at?: string; by?: string };
export const useChangeStep = (id: string) => useSend(({ step, ...v }: StepChange & { step: string }) => apiFetch(path("runs", id, "steps", step), runSchema, send("POST", v)));
export type Judgement = { status: "" | "done" | "missed" | "not_needed"; at?: string; by?: string; note?: string };
export const useJudge = (id: string) =>
  useSend(({ expectation, ...v }: Judgement & { expectation: string }) => apiFetch(path("runs", id, "expectations", expectation), runSchema, send("POST", v)));
export const useWriteDebrief = (id: string) => useSend((v: { went_well: string; improve: string }) => apiFetch(path("runs", id, "debrief"), runSchema, send("PUT", v)));

export const useSaveScenario = (id: string | null) =>
  useSend((v: ScenarioInput) => apiFetch(id ? path("scenarios", id) : `${API}/scenarios`, scenarioSchema, send(id ? "PUT" : "POST", v)));
export const useRemoveScenario = () => useSend((id: string) => apiFetch(path("scenarios", id), z.unknown(), send("DELETE")));
