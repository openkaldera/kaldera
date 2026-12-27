/** One row per station: its streams, where they stop and why, and their quality flags. Healthy stations wait behind a count. */
import { useMemo, useState } from "react";
import clsx from "clsx";
import { Link } from "react-router";
import { formatDateTime, useT } from "@openkaldera/app-sdk";
import type { HealthReport, QcReport } from "@openkaldera/sdk";
import { ageSeconds, Container, FlagMark, FRESHNESS_TEXT, ListFilter, Pager, SegmentedControl, shortDuration, shortList, StatusGlyph, Table, Td, textMatches, Th, usePaged } from "@openkaldera/ui";
import { streamHealthMessages } from "../messages";
import { byStation, flagNote, hopParts, type StationStream, type StationStreams as Row } from "../model";
import { HOP_KEY, hopWord, kindName, LEGEND, severityOf, SEV_KEY } from "../shared/labels";

const CHIPS = 9;
const PAGE = 25;

export function StationStreams({ report, qc, at, now, selected, onSelect }: { report: HealthReport; qc?: QcReport; at: number; now: number; selected?: string; onSelect: (sid: string) => void }) {
  const t = useT(streamHealthMessages);
  const stations = useMemo(() => byStation(report, qc, at), [report, qc, at]);
  const trouble = stations.filter((s) => s.attention);
  const [picked, setView] = useState<"attention" | "all" | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string[]>([]);
  const view = trouble.length === 0 ? "all" : (picked ?? "attention");
  const found = (view === "all" ? stations : trouble).filter((s) => textMatches(query, `${s.key} ${s.causes.join(" ")} ${s.streams.map((x) => `${x.sid} ${x.code}`).join(" ")}`));
  const { rows, pager } = usePaged(found, `${view}|${query}`, PAGE);
  return (
    <Container
      flush
      title={t("byStation")}
      actions={
        <>
          <ListFilter count={stations.length} value={query} onChange={setQuery} />
          {trouble.length > 0 && (
            <SegmentedControl
              label={t("byStation")}
              value={view}
              onChange={setView}
              options={[{ value: "attention", label: t("viewAttention"), count: trouble.length }, { value: "all", label: t("viewAll"), count: stations.length }]}
            />
          )}
        </>
      }
    >
      <Table label={t("byStation")}>
        <thead>
          <tr>
            <Th>{t("station")}</Th>
            <Th>{t("state")}</Th>
            <Th>{t("streams")}</Th>
            <Th>{t("qualityTitle")}</Th>
            <Th align="right">{t("newest")}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const all = open.includes(s.key) || s.streams.length <= CHIPS + 1;
            const shown = all ? s.streams : s.streams.slice(0, CHIPS);
            return (
              <tr key={s.key}>
                <Td>
                  <Link to={`/stations/${encodeURIComponent(s.station)}`} className="font-mono font-medium text-link hover:underline">{s.station}</Link>
                  {s.network && <span className="ms-1.5 text-xs text-fg-muted">{s.network}</span>}
                </Td>
                <Td><StationState row={s} /></Td>
                <Td>
                  <span className="flex min-w-48 flex-wrap items-center gap-1">
                    {shown.map((x) => <StreamButton key={x.sid} x={x} at={at} on={x.sid === selected} onSelect={onSelect} />)}
                    {!all && (
                      <button type="button" onClick={() => setOpen((o) => [...o, s.key])} className="h-6 rounded-md px-1.5 text-xs text-link hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                        {t("moreStreams", { count: s.streams.length - shown.length })}
                        <span className="sr-only">: {s.station}</span>
                      </button>
                    )}
                  </span>
                </Td>
                <Td><StationFlags row={s} /></Td>
                <Td align="right" className="whitespace-nowrap">
                  {s.newest ? <span title={formatDateTime(s.newest)}>{t("ago", { time: shortDuration(ageSeconds(s.newest, now) ?? 0) })}</span> : <span className="text-fg-muted">{t("hopNone")}</span>}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {found.length === 0 && <p role="status" className="px-[var(--d-pad)] py-6 text-sm text-fg-muted">{t("noStation")}</p>}
      {found.length > PAGE && <Pager {...pager} noun={t("stationsNoun")} />}
    </Container>
  );
}

function StationState({ row }: { row: Row }) {
  const t = useT(streamHealthMessages);
  return (
    <>
      <span className={clsx("inline-flex items-center gap-1.5", row.status === "ok" ? "text-fg-muted" : ["font-medium", FRESHNESS_TEXT[row.status]])}>
        <StatusGlyph status={row.status} />
        {row.hops.length > 0 ? t("stopsAtHops", { hops: row.hops.map((h) => t(HOP_KEY[h]).toLowerCase()).join(", ") }) : t(LEGEND[row.status])}
      </span>
      {row.causes.length > 0 && <span className="block break-all ps-[1.125rem] font-mono text-xs text-fg-muted" title={row.causes.join("\n")}>{shortList(row.causes, 2)}</span>}
    </>
  );
}

function StreamButton({ x, at, on, onSelect }: { x: StationStream; at: number; on: boolean; onSelect: (sid: string) => void }) {
  const t = useT(streamHealthMessages);
  const [g, i, a] = hopParts(x.stream, at).map((p) => hopWord(t, p)) as [string, string, string];
  const flags = x.flags.map((f) => t("flagWords", { severity: t(SEV_KEY[severityOf(f.severity)]), kind: kindName(t, f.kind) })).join(", ");
  const note = flagNote(x.flags);
  const name = t("streamLabel", { sid: x.sid, state: t(LEGEND[x.status]), g, i, a }) + (flags ? `. ${flags}` : "");
  return (
    <button
      type="button"
      aria-label={name}
      aria-haspopup="dialog"
      title={name}
      onClick={() => onSelect(x.sid)}
      className={clsx(
        "inline-flex h-6 items-center gap-1 rounded-md px-1.5 font-mono text-xs focus-visible:outline-2 focus-visible:outline-accent",
        on ? "bg-accent-soft text-fg" : "bg-surface-2 hover:bg-tonal-hover",
        !on && (x.status === "ok" ? "text-fg-muted" : "text-fg"),
      )}
    >
      {x.status !== "ok" && <StatusGlyph status={x.status} size={10} />}
      {x.code}
      {note && <FlagMark severity={note} size={8} />}
    </button>
  );
}

/** Each flag kind once, with the streams that carry it. */
function StationFlags({ row }: { row: Row }) {
  const t = useT(streamHealthMessages);
  const kinds = new Map<string, { severity: keyof typeof SEV_KEY; codes: string[] }>();
  for (const x of row.streams)
    for (const f of x.flags) {
      const k = kinds.get(f.kind);
      if (k) k.codes.push(x.code);
      else kinds.set(f.kind, { severity: severityOf(f.severity), codes: [x.code] });
    }
  if (kinds.size === 0) return null;
  const order = Object.keys(SEV_KEY);
  return (
    <ul className="flex flex-col gap-0.5 text-xs">
      {[...kinds].sort(([, a], [, b]) => order.indexOf(a.severity) - order.indexOf(b.severity)).map(([kind, f]) => (
        <li key={kind} className="flex items-baseline gap-1.5">
          <FlagMark severity={f.severity} size={8} className="shrink-0" />
          <span className="sr-only">{t(SEV_KEY[f.severity])}: </span>
          <span className={f.severity === "fault" ? "font-medium text-bad" : f.severity === "warning" ? "text-warn" : "text-fg-muted"}>{kindName(t, kind)}</span>
          <span className="font-mono text-fg-muted">{shortList(f.codes, 3)}</span>
        </li>
      ))}
    </ul>
  );
}
