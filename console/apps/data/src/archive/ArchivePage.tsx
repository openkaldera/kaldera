/** What the waveform archive holds, by stream and period: see the gaps, look at a day, download the files. */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import { useSearchParams } from "react-router";
import { formatInZone, formatNumber, inputZone, useDisplayZone, useT } from "@openkaldera/app-sdk";
import { downloadExport, isEmptyExport, SeriesChart, useAvailability, useDownloadReason, useStreams, waveformExportUrl, type StreamInfo } from "@openkaldera/sdk";
import { Button, Checkbox, Container, CopyButton, EmptyState, ErrorState, Field, Flashbar, Input, Loading, MultiSelect, PageHeader, Pager, SegmentedControl, Table, Td, Th, usePaged } from "@openkaldera/ui";
import { dataMessages } from "../messages";
import { archived, archiveRows, cliCommand, commandNames, dataMarks, DAY, firstStation, fitsOneFile, MAX_DAYS, MAX_FILE_DAYS, MAX_STATIONS, previewWindow, rangeProblem, type ArchiveRow } from "./model";

const PRESETS = [
  { value: "1", label: "range24h" },
  { value: "7", label: "range7d" },
  { value: "31", label: "range31d" },
] as const;
type Preset = (typeof PRESETS)[number]["value"] | "";
type Format = "miniseed" | "csv";

const PAGE = 50;
const list = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

export function ArchivePage() {
  const t = useT(dataMessages);
  const [params, setParams] = useSearchParams();
  const [now, setNow] = useState(() => Date.now());
  const streams = useStreams();
  const all = useMemo(() => (streams.data ?? []).filter(archived), [streams.data]);
  const stations = useMemo(() => [...new Set(all.map((s) => s.station))].sort(), [all]);

  const chosen = list(params.get("station")).filter((s) => stations.includes(s)).slice(0, MAX_STATIONS);
  const shownStations = chosen.length ? chosen : [firstStation(all)].filter((s) => s !== undefined);
  const ofStations = all.filter((s) => shownStations.includes(s.station));
  const channels = [...new Set(ofStations.map((s) => s.channel))].sort();
  const shownChannels = list(params.get("channel")).filter((c) => channels.includes(c));
  const from = params.get("from") ? Date.parse(params.get("from")!) : now - DAY;
  const to = params.get("to") ? Date.parse(params.get("to")!) : now;
  const problem = rangeProblem(from, to);
  const end = Math.min(to, now);

  const set = (patch: Record<string, string>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v);
        else next.delete(k);
        return next;
      },
      { replace: true },
    );
  const setRange = (a: number, b: number) => set({ from: new Date(a).toISOString(), to: new Date(b).toISOString() });
  const preset = PRESETS.find((p) => to === now && to - from === Number(p.value) * DAY)?.value ?? "";
  const choosePreset = (p: Preset) => {
    const at = Date.now();
    setNow(at);
    setRange(at - Number(p) * DAY, at);
  };

  const request = problem || end <= from || shownStations.length === 0 ? null : { stations: shownStations, start: new Date(from).toISOString(), end: new Date(end).toISOString() };
  const found = useAvailability(request);
  const wanted = ofStations.filter((s) => shownChannels.length === 0 || shownChannels.includes(s.channel));
  const rows = request && found.data ? archiveRows(wanted, found.data, from, end) : [];

  return (
    <>
      <PageHeader title={t("archiveTitle")} description={t("archiveDescription")} />
      <div className="flex flex-col gap-[var(--d-gap)]">
        <Container>
          <div className="flex flex-wrap items-end gap-[var(--d-gap-s)]">
            <Field label={t("stations")}>
              <MultiSelect label={t("stations")} width="auto" options={stations.map((s) => ({ value: s, label: s }))} value={shownStations} min={1} max={MAX_STATIONS} onChange={(v) => set({ station: v.join(",") })} />
            </Field>
            <Field label={t("channels")}>
              <MultiSelect label={t("channels")} width="auto" options={channels.map((c) => ({ value: c, label: c }))} value={shownChannels} empty={t("allChannels")} onChange={(v) => set({ channel: v.join(",") })} />
            </Field>
            <TimeField label={t("from")} at={from} onChange={(v) => setRange(v, to)} />
            <TimeField label={t("to")} at={to} onChange={(v) => setRange(from, v)} />
            <SegmentedControl label={t("timeRange")} value={preset} options={PRESETS.map((p) => ({ value: p.value as Preset, label: t(p.label) }))} onChange={choosePreset} />
          </div>
          {problem && (
            <p role="alert" className="mt-2 text-sm text-bad">
              {t(problem === "order" ? "rangeOrder" : "rangeLong", { days: MAX_DAYS })}
            </p>
          )}
        </Container>
        {streams.isPending ? (
          <Loading />
        ) : streams.isError ? (
          <ErrorState error={streams.error} onRetry={() => void streams.refetch()} />
        ) : all.length === 0 ? (
          <EmptyState title={t("noStreams")} description={t("noStreamsHint")} />
        ) : problem ? null : !request ? (
          <EmptyState title={t("archiveFuture")} description={t("archiveFutureHint")} />
        ) : found.isError ? (
          <ErrorState error={found.error} onRetry={() => void found.refetch()} />
        ) : !found.data ? (
          <Loading label={t("archiveLoading")} />
        ) : (
          <Coverage key={`${shownStations.join()}|${shownChannels.join()}`} rows={rows} streams={ofStations} from={from} to={end} busy={found.isPlaceholderData} />
        )}
      </div>
    </>
  );
}

/** A date and time in the display zone. What is being typed stays in the field until it is a time. */
function TimeField({ label, at, onChange }: { label: string; at: number; onChange: (at: number) => void }) {
  const zone = inputZone(useDisplayZone());
  const shown = zone.show(at);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return (
    <Field label={zone.label(label)}>
      <Input
        type="datetime-local"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = zone.read(e.target.value);
          if (!Number.isNaN(v)) onChange(v);
        }}
      />
    </Field>
  );
}

function Coverage({ rows, streams, from, to, busy }: { rows: ArchiveRow[]; streams: StreamInfo[]; from: number; to: number; busy: boolean }) {
  const t = useT(dataMessages);
  const zone = useDisplayZone();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [view, setView] = useState<{ sid: string; at: number } | null>(null);
  const { rows: page, pager } = usePaged(rows, "", PAGE);
  const refused = useDownloadReason(false);
  const canPick = (r: ArchiveRow) => !!r.stream.downloadable && r.spans.length > 0;
  const pickable = rows.filter(canPick);
  const selected = pickable.filter((r) => picked.has(r.stream.sid));
  const time = (ms: number) => formatInZone(ms, { dateStyle: "medium", timeStyle: "short", timeZone: zone });

  const toggle = (sid: string, on: boolean) =>
    setPicked((old) => {
      const next = new Set(old);
      if (on) next.add(sid);
      else next.delete(sid);
      return next;
    });

  return (
    <>
      {rows.length > 0 && !rows.some((r) => r.stream.downloadable) && <Flashbar tone="info" title={t("viewOnly")}>{refused}</Flashbar>}
      <Container title={t("coverageTitle")} description={
          <>
            {time(from)} – {time(to)}
            {rows.some((r) => r.spans.length) && <span className="block">{t("previewHint")}</span>}
          </>
        } flush actions={<DownloadBar rows={selected} streams={streams} from={from} to={to} />}>
        <div aria-busy={busy} className={`@container ${busy ? "opacity-60" : ""}`}>
          <Table label={t("coverageTitle")}>
            <thead>
              <tr>
                <Th width="1%">
                  <Checkbox
                    checked={pickable.length > 0 && selected.length === pickable.length}
                    disabled={pickable.length === 0}
                    onChange={(on) => setPicked(new Set(on ? pickable.map((r) => r.stream.sid) : []))}
                  >
                    <span className="sr-only">{t("selectAll")}</span>
                  </Checkbox>
                </Th>
                <Th>{t("stream")}</Th>
                <Th width="60%">{t("archiveData")}</Th>
                <Th align="right">{t("covered")}</Th>
                <Th align="right">{t("gaps")}</Th>
              </tr>
            </thead>
            <tbody>
              {page.map((r) => {
                const { sid } = r.stream;
                const share = percent(r);
                const open = view?.sid === sid ? view : null;
                return (
                  <Fragment key={sid}>
                    <tr className={open ? "bg-surface-2" : undefined}>
                      <Td>
                        <span title={r.stream.downloadable ? undefined : refused}>
                          <Checkbox checked={canPick(r) && picked.has(sid)} disabled={!canPick(r)} onChange={(on) => toggle(sid, on)}>
                            <span className="sr-only">{t("selectStream", { stream: r.name })}</span>
                          </Checkbox>
                        </span>
                      </Td>
                      <Td mono className="whitespace-nowrap">
                        <span title={r.stream.sensor || undefined}>{r.name}</span>
                      </Td>
                      <Td className="min-w-56">
                        {r.spans.length === 0 ? (
                          <span className="text-fg-muted">{t("noData")}</span>
                        ) : (
                          <CoverageBar row={r} from={from} to={to} label={t("previewStream", { stream: r.name, share, gaps: r.gaps })} open={!!open} onPick={(at) => setView({ sid, at })} />
                        )}
                      </Td>
                      <Td align="right" className="whitespace-nowrap tabular-nums">{share}</Td>
                      <Td align="right" className="tabular-nums">{r.spans.length ? formatNumber(r.gaps) : "–"}</Td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={5} className="p-0">
                          <Preview row={r} at={open.at} from={from} to={to} zone={zone} onClose={() => setView(null)} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
          {rows.length > PAGE && <Pager {...pager} noun={t("streamsNoun")} />}
        </div>
      </Container>
    </>
  );
}

/** Rounded down, so that 100% always means complete. */
function percent(r: ArchiveRow): string {
  const digits = r.covered >= 0.99 || r.covered < 0.01 ? 1 : 0;
  const scale = 100 * 10 ** digits;
  const v = r.gaps > 0 ? Math.min(scale - 1, Math.floor(r.covered * scale)) / scale : r.covered;
  return formatNumber(v, { style: "percent", maximumFractionDigits: digits });
}

function CoverageBar({ row, from, to, label, open, onPick }: { row: ArchiveRow; from: number; to: number; label: string; open: boolean; onPick: (at: number) => void }) {
  const marks = useMemo(() => dataMarks(row.spans, from, to), [row.spans, from, to]);
  const newest = row.spans[row.spans.length - 1]!;
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      title={label}
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        // A key press has no position: show the newest data.
        onPick(e.detail === 0 || box.width === 0 ? (newest.start + newest.end) / 2 : from + Math.min(0.9999, Math.max(0, (e.clientX - box.left) / box.width)) * (to - from));
      }}
      className="block h-6 w-full cursor-pointer overflow-hidden rounded-sm focus-visible:outline-2 focus-visible:outline-accent"
    >
      <svg aria-hidden viewBox="0 0 1 1" preserveAspectRatio="none" className="block size-full">
        <rect width={1} height={1} className="fill-tonal" />
        {marks.map((m) => (
          <rect key={m.start} x={m.start} width={m.end - m.start} height={1} className="fill-accent" />
        ))}
      </svg>
    </button>
  );
}

function Preview({ row, at, from, to, zone, onClose }: { row: ArchiveRow; at: number; from: number; to: number; zone: string; onClose: () => void }) {
  const t = useT(dataMessages);
  const win = useMemo(() => {
    const w = previewWindow(at, from, to, zone);
    return { start: new Date(w.start), end: new Date(w.end) };
  }, [at, from, to, zone]);
  const time = (d: Date) => formatInZone(d, { dateStyle: "medium", timeStyle: "short", timeZone: zone });
  // The row may be at the edge of the window, with the preview outside it.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void box.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <div ref={box} role="region" aria-label={t("previewOf", { stream: row.name })} className="sticky left-0 w-[100cqw] scroll-my-4 bg-surface-2 px-[var(--d-pad)] pb-[var(--d-pad)] pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-caption text-fg-muted">
          {time(win.start)} – {time(win.end)}
          {row.stream.sensor ? ` · ${row.stream.sensor}` : ""}
        </p>
        <Button size="sm" variant="ghost" onClick={onClose}>
          <X aria-hidden className="size-4" />
          {t("closePreview")}
        </Button>
      </div>
      <SeriesChart sid={row.stream.sid} start={win.start} end={win.end} label={t("previewOf", { stream: row.name })} unit={t("counts")} height={260} />
    </div>
  );
}

type Job = { done: number; total: number; name: string };
type Outcome = { saved: number; empty: string[]; failed: { name: string; why: string }[] };

/** One file per stream, one after the other; a longer period gets the command that fetches it as daily files. */
function DownloadBar({ rows, streams, from, to }: { rows: ArchiveRow[]; streams: StreamInfo[]; from: number; to: number }) {
  const t = useT(dataMessages);
  const [fmt, setFmt] = useState<Format>("miniseed");
  const [job, setJob] = useState<Job | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  const run = async () => {
    const abort = new AbortController();
    stop.current = abort;
    const result: Outcome = { saved: 0, empty: [], failed: [] };
    setOutcome(null);
    for (const [i, r] of rows.entries()) {
      setJob({ done: i, total: rows.length, name: r.name });
      try {
        await downloadExport(waveformExportUrl(r.stream.sid, new Date(from).toISOString(), new Date(to).toISOString(), fmt), { signal: abort.signal });
        result.saved++;
      } catch (e) {
        if (abort.signal.aborted) break;
        if (isEmptyExport(e)) result.empty.push(r.name);
        else result.failed.push({ name: r.name, why: e instanceof Error ? e.message : String(e) });
      }
    }
    setJob(null);
    setOutcome(result);
  };

  const long = !fitsOneFile(from, to);
  const command = long && rows.length > 0 ? cliCommand(commandNames(rows.map((r) => r.stream), streams), from, to, fmt) : "";
  return (
    <div className="flex min-w-0 flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <SegmentedControl label={t("fileFormat")} value={fmt} options={[{ value: "miniseed", label: "miniSEED" }, { value: "csv", label: "CSV" }]} onChange={setFmt} />
        {job ? (
          <Button size="sm" onClick={() => stop.current?.abort()}>
            <X aria-hidden className="size-4" />
            {t("cancelDownload")}
          </Button>
        ) : (
          <Button size="sm" variant="primary" onClick={() => void run()} disabledReason={rows.length === 0 ? t("selectFirst") : long ? t("tooLong", { days: MAX_FILE_DAYS }) : undefined}>
            <Download aria-hidden className="size-4" />
            {t("downloadStreams", { count: rows.length })}
          </Button>
        )}
      </div>
      <p role="status" className="max-w-prose text-end text-xs text-fg-muted empty:hidden">
        {job ? t("downloadingStream", { n: job.done + 1, total: job.total, stream: job.name }) : outcome ? t("downloadDone", { saved: outcome.saved, empty: outcome.empty.length }) : ""}
      </p>
      {outcome && outcome.failed.length > 0 && (
        <ul role="alert" className="max-w-prose text-end text-xs text-bad">
          {outcome.failed.map((f) => (
            <li key={f.name}>{t("downloadFailedStream", { stream: f.name, why: f.why })}</li>
          ))}
        </ul>
      )}
      {command && (
        <div className="flex min-w-0 max-w-full flex-col items-end gap-1">
          <p className="max-w-prose text-end text-xs text-fg-muted">{t("useCli", { days: MAX_FILE_DAYS })}</p>
          <div className="flex max-w-full items-start gap-2">
            <code className="min-w-0 max-w-[36rem] break-words rounded-sm bg-tonal px-2 py-1 font-mono text-xs text-fg">{command}</code>
            <CopyButton text={command} label={t("copyCommand")} />
          </div>
        </div>
      )}
    </div>
  );
}
