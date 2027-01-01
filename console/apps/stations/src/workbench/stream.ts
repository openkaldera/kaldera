import type { AgentRequest, LogLine, Observation } from "@openkaldera/sdk";

export type StreamEntry = {
  key: string;
  /** The newest of the entries folded into this one. */
  time: string;
  /** The oldest of them. */
  since: string;
  count: number;
  problem: boolean;
} & ({ kind: "request"; request: AgentRequest; accepted: number } | { kind: "log"; line: LogLine });

export type StreamShow = "all" | "requests" | "log" | "problems";
export const STREAM_SHOWS: readonly StreamShow[] = ["all", "requests", "log", "problems"];

export const isProblem = (r: AgentRequest) => r.status >= 400 || (r.rejected ?? 0) > 0;
const byNewest = (a: StreamEntry, b: StreamEntry) => Date.parse(b.time) - Date.parse(a.time) || b.time.localeCompare(a.time);

/**
 * A station's requests and log lines as one list, newest first. With `fold`, what went well between two problems makes
 * one entry per address or message, so that a healthy agent does not push the rest out of view.
 */
export function buildStream(requests: AgentRequest[], lines: LogLine[], fold: boolean): StreamEntry[] {
  const seen = new Map<string, number>();
  const lineKey = (l: LogLine) => {
    const k = `log ${l.time} ${l.service} ${l.message}`;
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return n ? `${k} ${n}` : k;
  };
  const all: StreamEntry[] = [
    ...requests.map((r): StreamEntry => ({ kind: "request", key: `req ${r.request_id} ${r.time}`, time: r.time, since: r.time, count: 1, problem: isProblem(r), request: r, accepted: r.accepted ?? 0 })),
    ...lines.map((l): StreamEntry => ({ kind: "log", key: lineKey(l), time: l.time, since: l.time, count: 1, problem: l.level === "error" || l.level === "warn", line: l })),
  ].sort(byNewest);
  if (!fold) return all;
  const out: StreamEntry[] = [];
  let run = new Map<string, StreamEntry>();
  for (const e of all) {
    if (e.problem) {
      run = new Map();
      out.push(e);
      continue;
    }
    const same = e.kind === "request" ? `${e.request.method} ${e.request.path}` : `${e.line.service} ${e.line.level} ${e.line.message}`;
    const had = run.get(same);
    if (had) {
      had.count += 1;
      had.since = e.since;
      // The oldest names the entry, so that it stays chosen while newer ones join it.
      had.key = e.key;
      if (had.kind === "request" && e.kind === "request") had.accepted += e.accepted;
    } else {
      const first = { ...e };
      run.set(same, first);
      out.push(first);
    }
  }
  return out;
}

export function matchesStream(e: StreamEntry, show: StreamShow, query: string): boolean {
  if (show === "problems" ? !e.problem : show === "requests" ? e.kind !== "request" : show === "log" ? e.kind !== "log" : false) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const text =
    e.kind === "request"
      ? [e.request.method, e.request.path, e.request.status, e.request.service, e.request.request_id, e.request.error, ...e.request.rejections.map((r) => `${r.channel_id} ${r.reason} ${r.detail}`)]
      : [e.line.level, e.line.service, e.line.message, ...Object.entries(e.line.fields).map(([k, v]) => `${k}=${v}`)];
  return text.join(" ").toLowerCase().includes(q);
}

/** The request a log line is about: its own ID, or the one the agent's errors end in. */
export function requestIdOf(l: LogLine): string | null {
  if (l.request_id) return l.request_id;
  for (const v of [l.message, ...Object.values(l.fields)]) {
    const m = /\(request ([A-Za-z0-9._-]+)\)/.exec(v);
    if (m) return m[1]!;
  }
  return null;
}

export type Activity = { ok: number; problem: number };

/** How many requests and log lines, and how many of them problems, in each of `n` equal parts of the range. */
export function activity(entries: Pick<StreamEntry, "time" | "problem">[], from: number, to: number, n: number): Activity[] {
  const out = Array.from({ length: n }, () => ({ ok: 0, problem: 0 }));
  for (const e of entries) {
    const at = Date.parse(e.time);
    if (at < from || at > to) continue;
    out[Math.min(n - 1, Math.floor(((at - from) / (to - from)) * n))]![e.problem ? "problem" : "ok"] += 1;
  }
  return out;
}

/** Each channel's readings, oldest first, become its newest one: null for none, undefined while unknown. */
export const newestOf = (series: (Observation[] | undefined)[]): (Observation | null | undefined)[] => series.map((s) => (s ? (s.at(-1) ?? null) : undefined));

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

export type Snippet = "env" | "python" | "curl";
export const SNIPPETS: readonly Snippet[] = ["env", "python", "curl"];

/** Text to paste into the agent's code or a terminal, with this station's names. Tokens and addresses stay placeholders. */
export function snippet(kind: Snippet, station: string, channel: { id: string; unit: string } | undefined, nextSeq: number): string {
  const c = channel ?? { id: "CHANNEL", unit: "UNIT" };
  if (kind === "env")
    return [`STATION_ID=${station}`, "DEVICE_TOKEN=<token>", "INGEST_URL=<ingest address>", "DEVICE_URL=<device address>", "AGENT_LOGS_URL=<device address>"].join("\n");
  if (kind === "python")
    return [
      "from datetime import datetime, timezone",
      "from kaldera_edge import Client, Observation",
      "",
      "agent = Client()  # KALDERA_AGENT_SOCKET",
      `agent.observe([Observation(${JSON.stringify(c.id)}, datetime.now(timezone.utc), 0.0)])  # ${c.unit}`,
    ].join("\n");
  const head = `{"station_id":${JSON.stringify(station)},"batch_id":"`;
  const mid = `","items":[{"station_id":${JSON.stringify(station)},"channel_id":${JSON.stringify(c.id)},"seq":${nextSeq},"time":"`;
  const tail = `","value":0,"unit":${JSON.stringify(c.unit)},"quality":0}]}`;
  return [
    'curl -i "$INGEST_URL/v1/batches" \\',
    '  -H "Authorization: Bearer $DEVICE_TOKEN" \\',
    "  -H 'Content-Type: application/json' -H 'X-Log-Request: 1' \\",
    `  -d ${quote(head)}"$(date +%s)"${quote(mid)}"$(date -u +%Y-%m-%dT%H:%M:%SZ)"${quote(tail)}`,
  ].join("\n");
}
