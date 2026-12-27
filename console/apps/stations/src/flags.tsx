import { useT } from "@openkaldera/app-sdk";
import { BACKLOG_ATTENTION_BYTES, formatBytes, parseSid } from "@openkaldera/sdk";
import { ageSeconds, Badge, FlagMark, shortDuration, shortList, StatusBadge, type FlagSeverity } from "@openkaldera/ui";
import { stationsMessages } from "./messages";
import type { StationView } from "./model";
import type { Key } from "./text";

const KIND_KEY = (kind: string) => `kind_${kind.replace(/-/g, "_")}` as Key;

export function flagKind(t: (k: Key) => string, kind: string): string {
  const k = KIND_KEY(kind);
  const text = t(k);
  return text.endsWith(k) ? kind : text;
}

const severityOf = (s: string): FlagSeverity => (s === "fault" || s === "warning" ? s : "info");

export type Problem = { key: string; severity: FlagSeverity; text: string };

/** Everything wrong with a station in words, worst first: each kind of flag once, with the channels it is on. */
export function stationProblems(t: (k: Key, v?: Record<string, string | number>) => string, x: StationView, now: number): Problem[] {
  const out: Problem[] = [];
  if (x.link) out.push({ key: "link", severity: "fault", text: t("behindLink", { link: x.link.root.id }) });
  const unlocked = x.gps !== null && !x.gps.locked;
  if (unlocked) out.push({ key: "gps", severity: "fault", text: t("gpsUnlocked", { time: shortDuration(ageSeconds(x.gps!.since, now) ?? 0) }) });
  for (const f of x.sohFlags) out.push({ key: `soh-${f.kind}`, severity: severityOf(f.severity), text: flagKind(t, f.kind) });
  const kinds = new Map<string, { severity: FlagSeverity; channels: string[] }>();
  for (const f of x.flags) {
    if (f.kind === "gps-unlocked" && unlocked) continue;
    const channel = parseSid(f.sid)?.channel ?? f.sid;
    const k = kinds.get(f.kind);
    if (k) k.channels.push(channel);
    else kinds.set(f.kind, { severity: severityOf(f.severity), channels: [channel] });
  }
  for (const [kind, f] of kinds) out.push({ key: kind, severity: f.severity, text: t("flagOn", { kind: flagKind(t, kind), channel: shortList(f.channels, 3) }) });
  if (x.agent && x.agent.pending_bytes > BACKLOG_ATTENTION_BYTES) out.push({ key: "backlog", severity: "warning", text: t("backlogWaiting", { size: formatBytes(x.agent.pending_bytes) }) });
  const order: FlagSeverity[] = ["fault", "warning", "info"];
  return out.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
}

export function ProblemList({ items, max }: { items: Problem[]; max?: number }) {
  const t = useT(stationsMessages);
  const shown = items.slice(0, max);
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
      {shown.map((p) => (
        <li key={p.key} className={`inline-flex items-baseline gap-1.5 ${p.severity === "fault" ? "font-medium text-bad" : p.severity === "warning" ? "text-warn" : "text-fg-muted"}`}>
          <FlagMark severity={p.severity} size={8} className="shrink-0" />
          <span className="sr-only">{t(`sev_${p.severity}`)}: </span>
          {p.text}
        </li>
      ))}
      {items.length > shown.length && <li className="text-fg-muted" title={items.slice(shown.length).map((p) => p.text).join("\n")}>{t("flagsMore", { count: items.length - shown.length })}</li>}
    </ul>
  );
}

/** Severity with the shared encoding: fault and warning use the state colours, information never looks like a problem. */
export function SeverityBadge({ severity }: { severity: string }) {
  const t = useT(stationsMessages);
  if (severity === "fault") return <StatusBadge status="stopped">{t("sev_fault")}</StatusBadge>;
  if (severity === "warning") return <StatusBadge status="late">{t("sev_warning")}</StatusBadge>;
  return <Badge tone="info">{t("sev_info")}</Badge>;
}
