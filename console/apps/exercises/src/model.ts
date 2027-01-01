import type { Expectation, ExpectationState, Run, Scenario, ScenarioInput, Step, StepState } from "./api";

/** What the stations show, so the platform can raise an alarm for it. */
const SIGNS: ReadonlySet<Step["kind"]> = new Set(["quakes", "tremor", "explosion", "gas"]);
export const isSign = (s: Step) => SIGNS.has(s.kind);

export type Sign = { step: Step; state: StepState; /** Seconds from the sign to its alarm and to the person. */ detected: number | null; noticed: number | null };
export type Decision = { expected: Expectation; state: ExpectationState; after: Step | null; /** Seconds it took. */ took: number | null };

export const secondsBetween = (from: string | null, to: string | null) => (from && to ? (Date.parse(to) - Date.parse(from)) / 1000 : null);

export function signsOf(r: Run): Sign[] {
  return (r.scenario?.steps ?? []).flatMap((step) => {
    const state = r.steps.find((x) => x.id === step.id);
    return state ? [{ step, state, detected: secondsBetween(state.at, state.detected_at), noticed: secondsBetween(state.at, state.noticed_at) }] : [];
  });
}

export function decisionsOf(r: Run): Decision[] {
  const steps = r.scenario?.steps ?? [];
  return (r.scenario?.expectations ?? []).flatMap((expected) => {
    const state = r.expectations.find((x) => x.id === expected.id);
    return state ? [{ expected, state, after: steps.find((x) => x.id === expected.after_step) ?? null, took: secondsBetween(state.from, state.at) }] : [];
  });
}

export type Summary = { signs: number; noticed: number; typical: number | null; decisions: number; inTime: number; missed: number };

/** Signs that appeared and decisions that were needed; `typical` is the median time to notice. */
export function summaryOf(r: Run): Summary {
  const signs = signsOf(r).filter((x) => isSign(x.step) && x.state.at && x.state.status !== "skipped");
  const times = signs.flatMap((x) => (x.noticed === null ? [] : [x.noticed])).sort((a, b) => a - b);
  const mid = times.length >> 1;
  const judged = r.expectations.filter((x) => x.status !== "not_needed" && x.status !== "waiting");
  const inTime = judged.filter((x) => x.status === "done").length;
  return {
    signs: signs.length,
    noticed: times.length,
    typical: times.length === 0 ? null : times.length % 2 ? times[mid]! : (times[mid - 1]! + times[mid]!) / 2,
    decisions: judged.length,
    inTime,
    missed: judged.length - inTime,
  };
}

/** The scenarios to choose from: every own one, and those of the platform in the reader's language. */
export const forLocale = (all: Scenario[], locale: string) => all.filter((x) => !x.built_in || x.language === locale);

type Numbers = "at_min" | "duration_min" | "per_hour" | "depth_km" | "size" | "so2_t_d" | "height_m";
export type DraftStep = Omit<Step, Numbers> & Record<Numbers, string>;
export type DraftExpectation = Omit<Expectation, "within_min"> & { within_min: string };
export type Draft = { title: string; description: string; language: Scenario["language"]; duration_min: string; replay: boolean; replay_from: string | null; steps: DraftStep[]; expectations: DraftExpectation[] };

/** The number fields of each kind of step, with their limits. */
export const FIELDS: Record<Step["kind"], readonly Numbers[]> = {
  quakes: ["duration_min", "per_hour", "depth_km", "size"],
  tremor: ["duration_min", "size"],
  explosion: ["size"],
  gas: ["duration_min", "so2_t_d"],
  observation: ["height_m"],
  message: [],
};
export const LIMITS: Record<Numbers | "within_min", readonly [number, number]> = {
  at_min: [0, 1440], duration_min: [1, 1440], per_hour: [1, 360], depth_km: [0, 15], size: [1, 20], so2_t_d: [0, 100_000], height_m: [0, 20_000], within_min: [1, 1440],
};
export const says = (kind: Step["kind"]) => kind === "observation" || kind === "message";

const BLANK = { duration_min: "10", quake: "vt", per_hour: "60", depth_km: "2", size: "8", so2_t_d: "2000", height_m: "0", drift: "", colour: "", from: "", text: "" };

const freeId = (prefix: string, d: Draft) => {
  const used = new Set([...d.steps, ...d.expectations].map((x) => x.id));
  let i = 1;
  while (used.has(`${prefix}-${i}`)) i++;
  return `${prefix}-${i}`;
};
export const newStep = (d: Draft): DraftStep => ({ id: freeId("step", d), kind: "quakes", title: "", at_min: d.steps.at(-1)?.at_min ?? "1", ...BLANK });
export const newExpectation = (d: Draft): DraftExpectation => ({ id: freeId("decision", d), title: "", action: "acknowledge", after_step: d.steps.at(-1)?.id ?? "", within_min: "15", level: "waspada", colour: "", avoid: false });

export const EMPTY: Draft = { title: "", description: "", language: "en", duration_min: "60", replay: false, replay_from: null, steps: [], expectations: [] };

export function draftOf(x: Scenario): Draft {
  return {
    title: x.title, description: x.description, language: x.language, duration_min: String(x.duration_min), replay: x.replay_from !== null, replay_from: x.replay_from,
    steps: x.steps.map((s) => {
      const used = new Set<Numbers>([...FIELDS[s.kind], "at_min"]);
      const num = (k: Numbers) => (used.has(k) ? String(s[k]) : BLANK[k as keyof typeof BLANK]);
      return {
        ...s, quake: s.quake || BLANK.quake, at_min: num("at_min"), duration_min: num("duration_min"), per_hour: num("per_hour"), depth_km: num("depth_km"), size: num("size"), so2_t_d: num("so2_t_d"), height_m: num("height_m"),
      };
    }),
    expectations: x.expectations.map((e) => ({ ...e, level: e.level || "waspada", within_min: String(e.within_min) })),
  };
}

export type Problem = "required" | "nothing" | readonly [number, number];
/** Problems by field: "title", "steps", or an item's id and field ("felt.text"). */
export type Problems = Record<string, Problem>;

export function readDraft(d: Draft): { input: ScenarioInput | null; problems: Problems } {
  const problems: Problems = {};
  const number = (key: string, v: string, [low, high]: readonly [number, number]) => {
    const x = Number(v);
    if (v.trim() === "" || !Number.isFinite(x) || x < low || x > high) problems[key] = [low, high];
    return x;
  };
  const words = (key: string, v: string) => {
    if (!v.trim()) problems[key] = "required";
    return v.trim();
  };
  const title = words("title", d.title);
  const duration = number("duration_min", d.duration_min, LIMITS.duration_min);
  const last = Number.isFinite(duration) && duration > 0 ? duration : 1440;
  const steps = d.steps.map((x): Step => {
    const key = (f: string) => `${x.id}.${f}`;
    const num = (k: Numbers) => (FIELDS[x.kind].includes(k) ? number(key(k), x[k], LIMITS[k]) : 0);
    const seen = x.kind === "observation";
    return {
      id: x.id, kind: x.kind, title: words(key("title"), x.title), at_min: number(key("at_min"), x.at_min, [0, last]), duration_min: num("duration_min"), per_hour: num("per_hour"), depth_km: num("depth_km"),
      size: num("size"), so2_t_d: num("so2_t_d"), height_m: num("height_m"), quake: x.kind === "quakes" ? x.quake : "", drift: seen ? x.drift : "", colour: seen ? x.colour : "",
      from: says(x.kind) ? words(key("from"), x.from) : "", text: says(x.kind) ? words(key("text"), x.text) : "",
    };
  });
  const expectations = d.expectations.map((x): Expectation => ({
    id: x.id, title: words(`${x.id}.title`, x.title), action: x.action, after_step: steps.some((s) => s.id === x.after_step) ? x.after_step : "", within_min: number(`${x.id}.within_min`, x.within_min, LIMITS.within_min),
    level: x.action === "level" ? x.level : "", colour: x.action === "aviation" ? x.colour : "", avoid: x.avoid,
  }));
  if (d.replay && !d.replay_from) problems.replay_from = "required";
  if (!d.replay && steps.length === 0) problems.steps = "nothing";
  const input = { title, description: d.description.trim(), language: d.language, duration_min: duration, replay_from: d.replay ? d.replay_from : null, steps, expectations };
  return { input: Object.keys(problems).length ? null : input, problems };
}

/** One row for each sign, decision, message and note, for a spreadsheet. Times are UTC, durations seconds. */
export function csvRows(r: Run): (string | number)[][] {
  const at = (v: string | null) => v ?? "";
  const took = (v: number | null) => (v === null ? "" : Math.round(v));
  return [
    ["type", "title", "status", "began_at", "due_at", "alarm_at", "alarm_after_s", "done_at", "done_after_s", "by", "marked_by", "detail"],
    ...signsOf(r).map(({ step, state, detected, noticed }) => [
      isSign(step) ? "sign" : "news", step.title, state.status, at(state.at), "", at(state.detected_at), took(detected), at(state.noticed_at), took(noticed), state.noticed_by, state.marked_by, state.error || state.alarm_title,
    ]),
    ...decisionsOf(r).map(({ expected, state, took: s }) => ["decision", expected.title, state.status, at(state.from), at(state.due), "", "", at(state.at), took(s), state.by, state.marked_by, [state.what, state.note].filter(Boolean).join("; ")]),
    ...r.messages.map((m) => ["message", m.from, "", m.at, "", "", "", "", "", m.sent_by, "", m.text]),
    ...r.notes.map((m) => ["note", "", "", m.at, "", "", "", "", "", m.by, "", m.text]),
  ];
}
