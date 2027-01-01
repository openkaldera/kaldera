import { BACKLOG_ATTENTION_BYTES, REJECTION_REASONS, type AgentRequest, type FleetStation, type Observation, type Rejection, type RejectionReason, type StationRow } from "@openkaldera/sdk";
import type { Freshness } from "@openkaldera/ui";
import { computerTroubles, type ComputerPart } from "../computer/measures";

/** How far back the page looks for refused requests and rejected readings. */
export const PROBLEM_SECONDS = 3600;
/** A refusal this recent is still happening: the agent retries at least every 30 seconds. */
const RECENT_MS = 2 * 60_000;

export const CHECKS = ["heartbeat", "access", "requests", "readings", "rejected", "backlog", "parts", "computer", "logs"] as const;
export type CheckId = (typeof CHECKS)[number];

export type Check = {
  id: CheckId;
  state: Freshness;
  /** Which of the check's texts to show. */
  text: "ok" | "none" | "some" | "bad" | "unknown";
  count?: number;
  total?: number;
  names?: string[];
  /** What is short or hot on the station's computer. */
  troubles?: ComputerPart[];
};

export type CheckInput = {
  station: StationRow;
  /** Drivers, programs and the computer, once known. */
  parts: Pick<FleetStation, "components" | "programs" | "computer" | "disk_forecast"> | undefined;
  /** Refused requests and those with rejected readings, newest first; undefined when not known. */
  problems: AgentRequest[] | undefined;
  /** Per channel of the station, as useLatestReadings answers. */
  latest: (Observation | null | undefined)[];
  /** The station's services with log lines; undefined when not known. */
  logServices: string[] | undefined;
  now: number;
};

export const isAccessRefusal = (r: AgentRequest) => r.status === 401 || r.status === 403;

/** How many seconds back a channel's newest reading may be: three intervals, and at least two minutes. */
export const readingWindow = (sampleMs: number) => Math.max(120, Math.ceil((3 * sampleMs) / 1000));

export function agentChecks({ station, parts, problems, latest, logServices, now }: CheckInput): Check[] {
  const refusals = (match: (r: AgentRequest) => boolean): Omit<Check, "id"> => {
    if (!problems) return { state: "unknown", text: "unknown" };
    const found = problems.filter((r) => r.status >= 400 && match(r));
    if (found.length === 0) return station.status === "never_seen" ? { state: "unknown", text: "none" } : { state: "ok", text: "ok" };
    return { state: now - Date.parse(found[0]!.time) < RECENT_MS ? "stopped" : "late", text: "bad", count: found.length };
  };
  const readings = (): Omit<Check, "id"> => {
    const total = latest.length;
    if (total === 0) return { state: "unknown", text: "none" };
    if (latest.some((o) => o === undefined)) return { state: "unknown", text: "unknown" };
    const count = latest.filter(Boolean).length;
    return { state: count === total ? "ok" : count === 0 ? "stopped" : "late", text: count === total ? "ok" : count === 0 ? "bad" : "some", count, total };
  };
  const rejected = (): Omit<Check, "id"> => {
    if (!problems) return { state: "unknown", text: "unknown" };
    const count = problems.reduce((n, r) => n + (r.rejected ?? 0), 0);
    if (count > 0) return { state: "late", text: "bad", count };
    return station.status === "never_seen" ? { state: "unknown", text: "none" } : { state: "ok", text: "ok" };
  };
  const broken = parts && [...parts.components.filter((c) => !c.ok).map((c) => c.name), ...parts.programs.filter((p) => p.run !== "running").map((p) => p.name)];
  const seen = station.status !== "never_seen";
  const computer = (): Omit<Check, "id"> => {
    if (!parts?.computer || !seen) return { state: "unknown", text: "unknown" };
    const found = computerTroubles(parts.computer, parts.disk_forecast);
    if (found.length === 0) return { state: "ok", text: "ok" };
    return { state: found.some((f) => f.state === "stopped") ? "stopped" : "late", text: "bad", troubles: found.map((f) => f.part) };
  };
  return [
    { id: "heartbeat", state: station.status === "online" ? "ok" : "stopped", text: station.status === "online" ? "ok" : seen ? "bad" : "none" },
    { id: "access", ...refusals(isAccessRefusal) },
    { id: "requests", ...refusals((r) => !isAccessRefusal(r)) },
    { id: "readings", ...readings() },
    { id: "rejected", ...rejected() },
    !seen
      ? { id: "backlog", state: "unknown", text: "unknown" }
      : station.pending_bytes > BACKLOG_ATTENTION_BYTES
        ? { id: "backlog", state: "late", text: "bad" }
        : { id: "backlog", state: "ok", text: "ok" },
    !broken || !seen ? { id: "parts", state: "unknown", text: "unknown" } : broken.length > 0 ? { id: "parts", state: "late", text: "bad", names: broken } : { id: "parts", state: "ok", text: "ok" },
    { id: "computer", ...computer() },
    !logServices ? { id: "logs", state: "unknown", text: "unknown" } : logServices.length > 0 ? { id: "logs", state: "ok", text: "ok" } : { id: "logs", state: "unknown", text: "none" },
  ];
}

export type RejectedChannel = Rejection & { last: string };

/** Rejected readings by channel and reason, the most first, with the newest example of each. */
export function rejectedChannels(problems: AgentRequest[]): RejectedChannel[] {
  const by = new Map<string, RejectedChannel>();
  for (const r of problems) {
    for (const x of r.rejections) {
      const key = `${x.channel_id}\u0000${x.reason}`;
      const had = by.get(key);
      if (!had) by.set(key, { ...x, last: r.time });
      else {
        had.count += x.count;
        if (r.time > had.last) Object.assign(had, { last: r.time, detail: x.detail });
      }
    }
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.channel_id.localeCompare(b.channel_id));
}

export const knownReason = (reason: string): RejectionReason | null => REJECTION_REASONS.find((r) => r === reason) ?? null;

const ADVICE = [400, 401, 403, 404, 413, 415, 422] as const;
export type AdviceStatus = (typeof ADVICE)[number] | 500;

/** The status whose advice fits a refusal: its own, or 500 for any failure of the platform's. */
export function adviceFor(status: number): AdviceStatus | null {
  return status >= 500 ? 500 : (ADVICE.find((s) => s === status) ?? null);
}
