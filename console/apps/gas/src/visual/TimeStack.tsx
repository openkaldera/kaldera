import { useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Table2, LineChart } from "lucide-react";
import { formatDateTime } from "@openkaldera/app-sdk";
import { Button } from "@openkaldera/ui";
import { useGT } from "../shared/frame";
import { niceTicks, num, spread, useWidth } from "../shared/ui";

type V = (number | null)[];
type Threshold = { value: number; label: string; tone: "warn" | "bad" };
export type StackPanel = { id: string; label: string; unit: string; digits?: number; /** Height in pixels, or its share of the stack's height. */ size?: number } & (
  | { kind: "bars"; values: V; err?: V; dots?: V; color: string; thresholds?: Threshold[] }
  | { kind: "line"; values: V; lo?: V; hi?: V; color: string }
  | { kind: "stack"; series: { label: string; color: string; values: V }[] }
);
export type StackMarker = { day: number; kind: string; label: string; color: string };

const PAD_L = 56;
const TOP = 24;
const BOTTOM = 6;
const AXIS = 22;
const FOOT = 44;
const EMPTY = 44;

const some = (v?: V): v is V => !!v?.some((x) => x !== null && x !== undefined);
const numbers = (...vs: (V | undefined)[]) => vs.flatMap((v) => (v ?? []).filter((x): x is number => x !== null && x !== undefined));

function numbersOf(p: StackPanel): number[] {
  if (p.kind === "bars") return numbers(p.values.map((v, i) => (v === null ? null : v + (p.err?.[i] ?? 0))), p.dots);
  if (p.kind === "line") return numbers(p.values, p.lo, p.hi);
  const n = Math.max(0, ...p.series.map((s) => s.values.length));
  return Array.from({ length: n }, (_, i) => p.series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
}

/**
 * Daily series on one time axis, one panel per measure, with events drawn across every panel and a crosshair (pointer
 * or arrow keys) that reads every panel's value on a day. A table view lists the same values. With `height` the panels
 * share that many pixels; without it each has its own.
 */
export function TimeStack({ days, panels, markers = [], label, height }: { days: string[]; panels: StackPanel[]; markers?: StackMarker[]; label: string; height?: number }) {
  const t = useGT();
  const hint = useId();
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = Math.max(300, w || 640);
  const n = days.length;
  const names = panels.flatMap((p) => (p.kind === "bars" ? (p.thresholds ?? []) : [])).flatMap((x) => [`${x.label} ↑`, num(x.value)]);
  const padR = names.length ? 12 + Math.max(...names.map((s) => s.length)) * 6.8 : 12;
  const colW = (W - PAD_L - padR) / Math.max(1, n);
  const x = (i: number) => PAD_L + (i + 0.5) * colW;
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - PAD_L) / colW);
    setAt(i >= 0 && i < n ? i : null);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      setAt((c) => Math.max(0, Math.min(n - 1, (c ?? n - 1) + (e.key === "ArrowLeft" ? -1 : 1))));
    } else if (e.key === "Escape") setAt(null);
  };
  const dayText = (d: string) => formatDateTime(`${d}T00:00:00Z`, { day: "numeric", month: "short", timeZone: "UTC" });
  const read = (p: StackPanel, i: number): string => {
    const d = p.digits ?? 0;
    if (p.kind === "stack") return p.series.map((s) => `${s.label} ${num(s.values[i] ?? 0, d)}`).join(" · ");
    const v = p.values[i];
    if (v === null || v === undefined) return "—";
    const e = p.kind === "bars" ? p.err?.[i] : null;
    return `${num(v, d)}${e ? ` ± ${num(e, d)}` : ""}`;
  };
  const eventsOn = (i: number) => markers.filter((m) => m.day === i).map((m) => `${m.kind}: ${m.label}`).join(" · ");
  const heights = shareHeight(panels, height === undefined ? undefined : height - AXIS - FOOT);
  const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - PAD_L - padR) / 90))));
  const drawn = panels.some((p) => numbersOf(p).length > 0);
  const events = at === null ? "" : eventsOn(at);
  return (
    <div ref={ref} className="flex min-w-0 flex-col gap-2">
      {table ? (
        <div style={{ maxHeight: height === undefined ? 512 : height - FOOT }} className="overflow-auto rounded-md">
          <table className="w-full text-sm">
            <caption className="sr-only">{label}</caption>
            <thead className="sticky top-0 bg-surface-2 text-xs text-fg-muted">
              <tr>
                <th scope="col" className="px-2 py-1 text-start">{t("day")}</th>
                {panels.map((p) => <th key={p.id} scope="col" className="px-2 py-1 text-end">{titleOf(p)}</th>)}
                {markers.length > 0 && <th scope="col" className="px-2 py-1 text-start">{t("events")}</th>}
              </tr>
            </thead>
            <tbody>
              {days.map((d, i) => (
                <tr key={d} className="border-t border-line">
                  <th scope="row" className="whitespace-nowrap px-2 py-1 text-start font-normal">{dayText(d)}</th>
                  {panels.map((p) => <td key={p.id} className="whitespace-nowrap px-2 py-1 text-end tabular-nums">{read(p, i)}</td>)}
                  {markers.length > 0 && <td className="px-2 py-1 text-start text-fg-muted">{eventsOn(i)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div role="group" aria-label={label} aria-describedby={hint} tabIndex={0} onKeyDown={keys} onPointerMove={pick} onPointerLeave={() => setAt(null)}
          className="flex flex-col rounded-md focus-visible:outline-2 focus-visible:outline-accent">
          {panels.map((p, pi) => (
            <PanelRow key={p.id} p={p} H={heights[pi]!} W={W} padR={padR} n={n} x={x} colW={colW} at={at} markers={markers} empty={t("partNoData")} readout={at !== null ? read(p, at) : null} />
          ))}
          {drawn && (
            <svg aria-hidden viewBox={`0 0 ${W} ${AXIS}`} className="block w-full">
              {days.map((d, i) => (i % step === 0 && (at === null || Math.abs(x(i) - x(at)) > 48) ? (
                <text key={d} x={x(i)} y={15} fontSize={12} textAnchor="middle" fill="var(--c-fg-subtle)">{dayText(d)}</text>
              ) : null))}
              {at !== null && days[at] && <text x={x(at)} y={15} fontSize={12} fontWeight={600} textAnchor="middle" fill="var(--c-fg)">{dayText(days[at])}</text>}
            </svg>
          )}
          <p id={hint} className="sr-only">{t("stackHint")}</p>
          <p className="sr-only" aria-live="polite">{at !== null && days[at] ? `${t("readingOn", { day: dayText(days[at]) })}. ${panels.map((p) => `${titleOf(p)}: ${read(p, at)}`).join(". ")}. ${events}` : ""}</p>
        </div>
      )}
      {drawn && (
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          {events && !table ? <p aria-hidden className="text-xs text-fg">{events}</p> : table ? <span /> : <Key panels={panels} markers={markers} />}
          <Button size="xs" variant="ghost" onClick={() => setTable(!table)}>
            {table ? <LineChart aria-hidden className="size-4" /> : <Table2 aria-hidden className="size-4" />}
            {table ? t("showChart") : t("showTable")}
          </Button>
        </div>
      )}
    </div>
  );
}

const titleOf = (p: StackPanel) => (p.unit ? `${p.label} (${p.unit})` : p.label);

/** What the marks mean, only those drawn. */
function Key({ panels, markers }: { panels: StackPanel[]; markers: StackMarker[] }) {
  const t = useGT();
  const items: { id: string; mark: ReactNode; text: string }[] = [];
  const block = (color: string, opacity = 1) => <rect x={1} y={3} width={10} height={10} rx={2} fill={color} opacity={opacity} />;
  const bars = panels.find((p) => p.kind === "bars" && some(p.err));
  if (bars?.kind === "bars") items.push({ id: "bars", mark: block(bars.color, 0.85), text: t("keyDaily") });
  if (panels.some((p) => p.kind === "bars" && some(p.dots))) items.push({ id: "dots", mark: <circle cx={6} cy={8} r={3.5} fill="var(--c-surface)" stroke="var(--c-fg)" strokeWidth={1.5} />, text: t("keyTraverse") });
  if (panels.some((p) => p.kind === "line" && some(p.hi))) items.push({ id: "range", mark: block("var(--c-fg-subtle)", 0.35), text: t("keyRange") });
  for (const p of panels) if (p.kind === "stack") for (const s of p.series) items.push({ id: `${p.id}-${s.label}`, mark: block(s.color), text: s.label });
  for (const m of new Map(markers.map((x) => [`${x.kind}-${x.color}`, x])).values()) items.push({ id: `m-${m.kind}-${m.color}`, mark: <line x1={6} x2={6} y1={1} y2={15} stroke={m.color} strokeWidth={2} strokeDasharray="3 2" />, text: m.kind });
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
      {items.map((x) => (
        <li key={x.id} className="flex items-center gap-1.5"><svg aria-hidden width={12} height={16}>{x.mark}</svg>{x.text}</li>
      ))}
    </ul>
  );
}

const ownHeight = (p: StackPanel) => (numbersOf(p).length === 0 ? EMPTY : (p.size ?? (p.kind === "bars" ? 130 : 110)));

/** Each panel's height: an empty one keeps its one line of text, the others share the rest in proportion. */
function shareHeight(panels: StackPanel[], height?: number): number[] {
  const own = panels.map(ownHeight);
  if (height === undefined) return own;
  const fixed = panels.filter((p) => numbersOf(p).length === 0).length * EMPTY;
  const rest = own.reduce((a, h) => a + h, 0) - fixed;
  const k = rest > 0 ? (height - fixed) / rest : 1;
  return panels.map((p, i) => (numbersOf(p).length === 0 ? EMPTY : Math.max(84, Math.floor(own[i]! * k))));
}

function PanelRow({ p, H, W, padR, n, x, colW, at, markers, empty, readout }: {
  p: StackPanel; H: number; W: number; padR: number; n: number; x: (i: number) => number; colW: number; at: number | null; markers: StackMarker[]; empty: string; readout: string | null;
}) {
  const seen = numbersOf(p);
  const title = <text x={PAD_L} y={12} fontSize={12} fontWeight={600} fill="var(--c-fg)">{titleOf(p)}</text>;
  if (seen.length === 0)
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`${titleOf(p)}: ${empty}`}>
        {title}
        <text x={PAD_L} y={30} fontSize={12} fill="var(--c-fg-muted)">{empty}</text>
      </svg>
    );
  const max = Math.max(...seen);
  const all = p.kind === "bars" ? (p.thresholds ?? []) : [];
  const lowest = Math.min(...all.map((x) => x.value));
  // A threshold far above the data would flatten it: past twice the largest value it is named at the top edge instead.
  const inside = (v: number) => v === lowest || v <= max * 2;
  const lo0 = p.kind === "line" ? Math.min(...seen) : 0;
  const top0 = Math.max(max, ...all.filter((x) => inside(x.value)).map((x) => x.value));
  const hi0 = top0 > lo0 ? top0 : lo0 + 1;
  const ticks = [4, 3, 2, 1].map((k) => niceTicks(lo0, hi0, k)).find((ts) => ts.length <= (H < 110 ? 3 : H < 200 ? 4 : 6)) ?? niceTicks(lo0, hi0, 1);
  const y0 = ticks[0] ?? 0;
  const y1 = ticks[ticks.length - 1] ?? 1;
  const y = (v: number) => TOP + (1 - (v - y0) / (y1 - y0 || 1)) * (H - TOP - BOTTOM);
  const bw = Math.max(1.5, colW * 0.7);
  const digits = digitsFor(ticks);
  const labels = spread(all.map((x) => (inside(x.value) ? y(x.value) : TOP - 10)), 28, H - BOTTOM - 14);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`${titleOf(p)}${readout ? `: ${readout}` : ""}`}>
      {title}
      {readout && <text x={W - padR} y={12} fontSize={12} fontWeight={600} textAnchor="end" fill="var(--c-fg)">{readout}</text>}
      {ticks.map((v) => (
        <g key={v}>
          <line x1={PAD_L} x2={W - padR} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
          <text x={PAD_L - 8} y={y(v) + 4} fontSize={12} textAnchor="end" fill="var(--c-fg-subtle)">{num(v, digits)}</text>
        </g>
      ))}
      {markers.map((m, i) => (
        <line key={i} x1={x(m.day)} x2={x(m.day)} y1={TOP} y2={H - BOTTOM} stroke={m.color} strokeWidth={1} strokeDasharray="4 3"><title>{`${m.kind}: ${m.label}`}</title></line>
      ))}
      {all.map((th, i) => {
        const color = th.tone === "bad" ? "var(--c-bad)" : "var(--c-warn)";
        const on = inside(th.value);
        return (
          <g key={th.label}>
            {on && <line x1={PAD_L} x2={W - padR} y1={y(th.value)} y2={y(th.value)} stroke={color} />}
            <text x={W - padR + 6} y={labels[i]! + 4} fontSize={12} fill={color}>{on ? th.label : `${th.label} ↑`}</text>
            <text x={W - padR + 6} y={labels[i]! + 17} fontSize={12} fill="var(--c-fg-muted)">{num(th.value)}</text>
          </g>
        );
      })}
      {p.kind === "bars" && (
        <g>
          {p.values.map((v, i) => v === null ? null : (
            <rect key={i} x={x(i) - bw / 2} y={y(v)} width={bw} height={Math.max(0, y(y0) - y(v))} fill={p.color} opacity={0.85} rx={1} />
          ))}
          {p.err?.map((e, i) => { const v = p.values[i]; return e && v !== null && v !== undefined ? <line key={i} x1={x(i)} x2={x(i)} y1={y(v + e)} y2={y(Math.max(y0, v - e))} stroke="var(--c-fg)" strokeWidth={1} /> : null; })}
          {p.dots?.map((d, i) => d === null ? null : <circle key={i} cx={x(i)} cy={y(d)} r={3.5} fill="var(--c-surface)" stroke="var(--c-fg)" strokeWidth={1.5} />)}
        </g>
      )}
      {p.kind === "line" && (
        <g>
          {p.lo && p.hi && <path d={band(p.lo, p.hi, x, y)} fill={p.color} opacity={0.15} />}
          <path d={path(p.values, x, y)} fill="none" stroke={p.color} strokeWidth={2} />
          {p.values.map((v, i) => v === null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={2} fill={p.color} />)}
        </g>
      )}
      {p.kind === "stack" && (
        <g>
          {Array.from({ length: n }, (_, i) => {
            let base = 0;
            return p.series.map((s) => {
              const v = s.values[i] ?? 0;
              const r = <rect key={`${s.label}-${i}`} x={x(i) - bw / 2} y={y(base + v)} width={bw} height={Math.max(0, y(base) - y(base + v))} fill={s.color} />;
              base += v;
              return r;
            });
          })}
        </g>
      )}
      {at !== null && <line x1={x(at)} x2={x(at)} y1={TOP} y2={H - BOTTOM} stroke="var(--c-fg)" strokeWidth={1} />}
    </svg>
  );
}

function path(v: V, x: (i: number) => number, y: (v: number) => number) {
  let d = "";
  let pen = false;
  v.forEach((val, i) => {
    if (val === null || val === undefined) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${x(i)},${y(val)} `;
    pen = true;
  });
  return d;
}

/** The day's range, broken where a day has none. */
function band(lo: V, hi: V, x: (i: number) => number, y: (v: number) => number) {
  const runs: number[][] = [];
  let run: number[] = [];
  lo.forEach((v, i) => {
    if (v !== null && hi[i] !== null && hi[i] !== undefined) {
      if (run.length === 0) runs.push(run);
      run.push(i);
    } else run = [];
  });
  return runs.filter((r) => r.length > 1).map((r) => `M${r.map((i) => `${x(i)},${y(hi[i]!)}`).join(" L")} L${[...r].reverse().map((i) => `${x(i)},${y(lo[i]!)}`).join(" L")} Z`).join(" ");
}

function digitsFor(ticks: number[]) {
  const step = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1;
  return Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
}
