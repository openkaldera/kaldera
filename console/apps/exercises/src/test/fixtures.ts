import type { ExpectationState, Run, Scenario, Status, Step, StepState } from "../api";

const START = Date.parse("2026-11-20T02:00:00Z");
export const at = (min: number, sec = 0) => new Date(START + (min * 60 + sec) * 1000).toISOString();

const step = (p: Partial<Step> & Pick<Step, "id" | "kind" | "title" | "at_min">): Step => ({
  duration_min: 0, quake: "", per_hour: 0, depth_km: 0, size: 0, so2_t_d: 0, height_m: 0, drift: "", colour: "", from: "", text: "", ...p,
});
export const scenario = (p: Partial<Scenario> = {}): Scenario => ({
  id: "dome-unrest-en", title: "Unrest that ends in an explosion", description: "Earthquakes, then tremor, then an explosion.", language: "en", built_in: true, duration_min: 90, replay_from: null, version: 1, updated_at: at(0), updated_by: "",
  steps: [
    step({ id: "deep", kind: "quakes", title: "Swarm of deep earthquakes", at_min: 1, duration_min: 30, quake: "vt", per_hour: 70, depth_km: 3, size: 7 }),
    step({ id: "felt", kind: "message", title: "The district asks about the shaking", at_min: 15, from: "District office", text: "People felt earthquakes. What is happening?" }),
    step({ id: "boom", kind: "explosion", title: "Explosion", at_min: 70, size: 12 }),
  ],
  expectations: [
    { id: "ack", title: "Someone on duty takes the alarm", action: "acknowledge", after_step: "deep", within_min: 15, level: "", colour: "", avoid: false },
    { id: "level-2", title: "The level is raised to level 2", action: "level", after_step: "deep", within_min: 30, level: "waspada", colour: "", avoid: false },
    { id: "answer", title: "The district gets an answer", action: "manual", after_step: "felt", within_min: 10, level: "", colour: "", avoid: false },
  ],
  ...p,
});
const state = (id: string, p: Partial<StepState> = {}): StepState => ({ id, status: "waiting", at: null, error: "", detected_at: null, alarm_id: "", alarm_title: "", noticed_at: null, noticed_by: "", marked_by: "", sent: 0, ...p });
const judged = (id: string, p: Partial<ExpectationState> = {}): ExpectationState => ({ id, status: "waiting", from: null, due: null, at: null, by: "", what: "", note: "", marked_by: "", ...p });

const deep = state("deep", { status: "done", at: at(1), detected_at: at(3, 20), alarm_id: "al_1", alarm_title: "Earthquake swarm", noticed_at: at(7), noticed_by: "user:ana@office.example" });
export const done = (p: Partial<Run> = {}): Run => ({
  id: "ex_done", title: "November exercise", status: "ended", volcano: { id: "volcano1", display_name: "Volcano One" }, scenario: scenario(), started_at: at(0), started_by: "rudi@office.example", ends_at: at(90), ended_at: at(90), ended_by: "",
  steps: [deep, state("felt", { status: "done", at: at(15) }), state("boom", { status: "done", at: at(70) })],
  expectations: [
    judged("ack", { status: "done", from: at(1), due: at(16), at: at(7), by: "ana@office.example", what: "Earthquake swarm" }),
    judged("level-2", { status: "late", from: at(1), due: at(31), at: at(40), by: "budi@office.example", what: "waspada" }),
    judged("answer", { status: "missed", from: at(15), due: at(25), note: "Nobody called back.", marked_by: "rudi@office.example" }),
  ],
  messages: [{ id: "m1", at: at(15), from: "District office", text: "People felt earthquakes. What is happening?", step_id: "felt", sent_by: "" }],
  notes: [{ id: "n1", at: at(20), by: "ana@office.example", text: "The phone list was out of date." }],
  debrief: { went_well: "The first alarm was taken quickly.", improve: "Agree who answers the district.", by: "rudi@office.example", at: at(120) }, problems: [], ...p,
});
/** Started 20 minutes ago. */
export const live = (p: Partial<Run> = {}): Run => {
  const now = Date.now();
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  return done({
    id: "ex_live", title: "Morning exercise", status: "running", started_at: ago(20), ends_at: ago(-70), ended_at: null,
    steps: [{ ...deep, status: "running", at: ago(19), detected_at: ago(17), noticed_at: null, noticed_by: "" }, state("felt", { status: "done", at: ago(5) }), state("boom")],
    expectations: [judged("ack", { from: ago(19), due: ago(4), status: "missed" }), judged("level-2", { from: ago(19), due: ago(-11) }), judged("answer", { from: ago(5), due: ago(-5) })],
    messages: [{ id: "m1", at: ago(5), from: "District office", text: "People felt earthquakes. What is happening?", step_id: "felt", sent_by: "" }],
    notes: [], debrief: { went_well: "", improve: "", by: "", at: null }, ...p,
  });
};
/** A running exercise as someone who takes part sees it. */
export const forTeam = (r: Run): Run => ({ ...r, scenario: null, steps: [], expectations: [], problems: [] });
const SOURCE_IDS = ["registry", "ingest", "fdsnws", "alarms", "events", "aviation", "broadcast", "obslog", "gas"] as const;
export const status = (p: Partial<Status> = {}): Status => ({ feed: { streams: 12, sent_to: new Date().toISOString(), error: "" }, sources: SOURCE_IDS.map((id) => ({ id, configured: true, error: "", at: at(0) })), running: "ex_live", standing_alarms: [], ...p });

export type ExercisesOptions = { runs?: Run[]; scenarios?: Scenario[]; status?: Status };
const json = (v: unknown, code = 200) => new Response(JSON.stringify(v), { status: code, headers: { "Content-Type": "application/json" } });
const OWN = scenario({ id: "sc_1", built_in: false, title: "Our own scenario", updated_by: "rudi@office.example" });

/** The exercises service's answers, or null for an address of another service. */
export function exercisesApi(url: string, init?: RequestInit, o: ExercisesOptions = {}): Response | null {
  const u = new URL(url, "http://x");
  if (!u.pathname.startsWith("/api/exercises/v1/")) return null;
  const [kind, id] = u.pathname.slice("/api/exercises/v1/".length).split("/");
  const { runs = [live(), done()], scenarios = [scenario(), scenario({ id: "dome-unrest-id", language: "id", title: "Kegelisahan yang berakhir letusan" }), OWN], status: st = status() } = o;
  if (init?.method === "DELETE") return new Response(null, { status: 204 });
  if (kind === "status") return json(st);
  if (kind === "scenarios") return json(init?.method === "POST" || init?.method === "PUT" ? OWN : { scenarios });
  if (!id) return json(init?.method === "POST" ? live() : { runs });
  const run = runs.find((r) => r.id === id);
  return run ? json(run) : json({ detail: "not found" }, 404);
}
