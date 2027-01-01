import { messages, type MessageKey } from "../messages";
import type { Endpoint, EventType } from "./api";

export const GROUPS = ["alarms", "events", "assessments"] as const satisfies readonly EventType["group"][];
const PREFIX = { alarms: "id.kaldera.alarm.", events: "id.kaldera.event.", assessments: "id.kaldera.assessment." } as const;

export const groupPattern = (g: EventType["group"]) => `${PREFIX[g]}*`;
export const wants = (patterns: string[], type: string) => patterns.some((p) => (p.endsWith("*") ? type.startsWith(p.slice(0, -1)) : p === type));
export const toggleType = (patterns: string[], type: string, on: boolean) => (on ? [...new Set([...patterns, type])] : patterns.filter((p) => p !== type));

/** An event type in words; one this console does not know is shown as it is. */
export function eventText(t: (k: MessageKey) => string, type: string): string {
  const key = `ev_${type.replace(/^id\.kaldera\./, "").replace(/\./g, "_")}`;
  return Object.hasOwn(messages.en, key) ? t(key as MessageKey) : type;
}

export function patternText(t: (k: MessageKey) => string, pattern: string): string {
  const g = GROUPS.find((x) => groupPattern(x) === pattern);
  return g ? t(`allOf_${g}`) : eventText(t, pattern);
}

export type EndpointState = "on" | "off" | "stopped" | "failing";
export const stateOf = (e: Pick<Endpoint, "active" | "stopped" | "failing_since">): EndpointState => (e.stopped ? "stopped" : !e.active ? "off" : e.failing_since ? "failing" : "on");
