import { useLayoutEffect } from "react";
import { formatDateTime, zoneTicks } from "@openkaldera/app-sdk";
import { QUALITIES, type Scan } from "../api/schemas";
import { useGT } from "../shared/frame";
import { niceTicks, num, QUALITY_MARK, useWidth } from "../shared/ui";

const HOUR = 3_600_000;
const pad = { l: 56, r: 12, t: 8, b: 22 };
const clock = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;

/** Flux scan by scan where each scan falls in time, with its error; a scan opens when picked. */
export function ScanSeries({ scans, chosen, onChoose, height }: { scans: Scan[]; chosen: string | null; onChoose: (id: string) => void; height: number }) {
  const t = useGT();
  const [ref, w] = useWidth<HTMLDivElement>();
  const list = scans.map((s) => ({ s, at: Date.parse(s.started_at) })).sort((a, b) => a.at - b.at);
  const gaps = list.slice(1).map((x, i) => x.at - list[i]!.at).filter((g) => g > 0).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)] ?? HOUR / 4;
  const t0 = list[0]!.at;
  const t1 = list[list.length - 1]!.at + step;
  const slots = (t1 - t0) / step;
  const W = Math.max(w || 640, pad.l + pad.r + slots * 8);
  const slot = (W - pad.l - pad.r) / slots;
  const H = height;
  const plot = H - pad.t - pad.b;
  const ticks = niceTicks(0, Math.max(1, ...list.map(({ s }) => s.flux_t_d + s.flux_err_t_d)), H < 160 ? 2 : 4);
  const top = ticks[ticks.length - 1]!;
  const x = (ms: number) => pad.l + ((ms - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / top) * plot;
  const every = [1, 2, 3, 6, 12].find((h) => (t1 - t0) / (h * HOUR) <= Math.max(2, (W - pad.l) / 80)) ?? 12;
  const times = zoneTicks(t0, t1, every * HOUR);
  // The newest scans are what the page opens on.
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollLeft = ref.current.scrollWidth;
  }, [ref, W, t1]);
  return (
    <div ref={ref} className="overflow-x-auto">
      <div className="relative" style={{ width: W, height: H }}>
        <svg aria-hidden width={W} height={H} className="absolute inset-0">
          {ticks.map((v) => (
            <line key={v} x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
          ))}
          {times.map((ms, i) => (
            <text key={ms} x={x(ms)} y={H - 6} fontSize={12} textAnchor={x(ms) > W - 48 ? "end" : "middle"} fill="var(--c-fg-subtle)">
              {i === 0 || formatDateTime(ms, clock) === "00:00" ? formatDateTime(ms, { day: "numeric", month: "short", ...clock }) : formatDateTime(ms, clock)}
            </text>
          ))}
        </svg>
        <div role="list" aria-label={t("stripList", { n: scans.length })}>
          {list.map(({ s, at }) => (
            <div role="listitem" key={s.id} className="absolute" style={{ left: x(at), width: slot, top: pad.t, height: plot }}>
              <button type="button" data-compact="" onClick={() => onChoose(s.id)} aria-pressed={chosen === s.id}
                aria-label={t("scanButton", { time: formatDateTime(s.started_at, clock), flux: num(s.flux_t_d), quality: t(`q_${s.quality}`) })}
                className={`flex size-full items-end justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-accent ${chosen === s.id ? "bg-accent-soft ring-1 ring-accent" : "hover:bg-surface-2"}`}>
                <span className="w-[70%] rounded-t-[2px]" style={{ height: `${Math.max(1, (s.flux_t_d / top) * 100)}%`, ...QUALITY_MARK[s.quality] }} />
              </button>
            </div>
          ))}
        </div>
        <svg aria-hidden width={W} height={H} className="pointer-events-none absolute inset-0">
          {list.map(({ s, at }) => s.flux_err_t_d > 0 && (
            <line key={s.id} x1={x(at) + slot / 2} x2={x(at) + slot / 2} y1={y(s.flux_t_d + s.flux_err_t_d)} y2={y(Math.max(0, s.flux_t_d - s.flux_err_t_d))} stroke="var(--c-fg-muted)" strokeWidth={1} />
          ))}
        </svg>
        <svg aria-hidden width={pad.l - 4} height={H - pad.b + 5} className="pointer-events-none sticky start-0 block bg-surface">
          {ticks.map((v) => <text key={v} x={pad.l - 8} y={y(v) + 4} fontSize={12} textAnchor="end" fill="var(--c-fg-subtle)">{num(v)}</text>)}
        </svg>
      </div>
    </div>
  );
}

/** The ratings among the scans drawn. */
export function ScanKey({ scans }: { scans: Scan[] }) {
  const t = useGT();
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label={t("stripQuality")}>
      {QUALITIES.filter((q) => scans.some((s) => s.quality === q)).map((q) => (
        <li key={q} className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block size-2.5 rounded-sm" style={QUALITY_MARK[q]} />{t(`q_${q}`)}</li>
      ))}
    </ul>
  );
}
