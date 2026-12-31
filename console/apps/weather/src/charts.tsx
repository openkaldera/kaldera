import type { KeyboardEvent, PointerEvent } from "react";
import { formatDateTime, formatNumber, useDisplayZone, zoneTicks } from "@openkaldera/app-sdk";
import type { Hour } from "./api";
import { useWT } from "./messages";
import { compass, HOUR, SPEEDS, speedClass, windAt } from "./model";
import { useWidth } from "./useWidth";

export const PAD = { l: 32, r: 56 };

/** One colour per speed class, light to dark; the arrow over it keeps its contrast. */
const FILL = [6, 18, 36, 62, 92].map((p) => `color-mix(in srgb, var(--c-accent) ${p}%, var(--c-surface))`);
const INK = ["var(--c-fg)", "var(--c-fg)", "var(--c-fg)", "var(--c-fg)", "var(--c-surface)"];

export const clock = (ms: number, zone: string) => formatDateTime(ms, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone });

export function useTimeAxis(from: number, to: number, width: number) {
  const zone = useDisplayZone();
  const iw = Math.max(40, width - PAD.l - PAD.r);
  const x = (ms: number) => PAD.l + ((ms - from) / Math.max(1, to - from)) * iw;
  const hours = [3, 6, 12, 24, 48].find((h) => (to - from) / (h * HOUR) <= Math.max(2, Math.floor(iw / 84))) ?? 72;
  return { zone, iw, x, ticks: zoneTicks(from, to, hours * HOUR, zone) };
}

export function TimeLabels({ axis, y }: { axis: ReturnType<typeof useTimeAxis>; y: number }) {
  return axis.ticks.map((ms) => {
    const px = axis.x(ms);
    if (px < PAD.l + 12 || px > PAD.l + axis.iw - 16) return null;
    const midnight = formatDateTime(ms, { hour: "2-digit", hourCycle: "h23", timeZone: axis.zone }).startsWith("00");
    return (
      <text key={ms} x={px} y={y} textAnchor="middle" fontSize={12} fill={midnight ? "var(--c-fg)" : "var(--c-fg-muted)"}>
        {formatDateTime(ms, midnight ? { weekday: "short", day: "numeric", timeZone: axis.zone } : { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: axis.zone })}
      </text>
    );
  });
}

export function SpeedKey() {
  const t = useWT();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
      <span>{t("speedKey")}</span>
      {SPEEDS.map((from, i) => (
        <span key={from} className="inline-flex items-center gap-1 tabular-nums">
          <span aria-hidden className="inline-block size-3 rounded-sm border border-line" style={{ background: FILL[i] }} />
          {i === SPEEDS.length - 1 ? `≥ ${from}` : `${from}–${SPEEDS[i + 1]}`}
        </span>
      ))}
    </div>
  );
}

type Common = { hours: Hour[]; from: number; to: number; now: number; chosen: number; onChoose: (ms: number) => void; volcano: string };

/** Time across, height up: a cell's colour is the wind's speed and its arrow points where the wind blows to. */
export function WindGrid({ hours, from, to, now, chosen, onChoose, volcano, ceilingKm, summitM }: Common & { ceilingKm: number; summitM: number | null }) {
  const t = useWT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const axis = useTimeAxis(from, to, width);
  const spanH = Math.round((to - from) / HOUR);
  const step = [1, 2, 3, 6, 12].find((h) => axis.iw / (spanH / h) >= 22) ?? 24;
  const rowKm = ceilingKm > 12 ? 2 : 1;
  const rows = ceilingKm / rowKm;
  const rowH = 26;
  const top = 8;
  const gridH = rows * rowH;
  const y = (m: number) => top + gridH - (m / 1000 / ceilingKm) * gridH;
  const byTime = new Map(hours.map((h) => [Date.parse(h.at), h]));
  const starts = Array.from({ length: Math.ceil(spanH / step) }, (_, i) => from + i * step * HOUR);
  const colW = axis.iw / (spanH / step);
  const column = from + Math.floor((chosen - from) / (step * HOUR)) * step * HOUR;
  const readM = Math.min(ceilingKm * 1000, summitM ?? 3000);
  const chosenHour = byTime.get(chosen);
  const read = chosenHour ? windAt(chosenHour.levels, readM) : null;
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const at = from + ((e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.l) / axis.iw) * (to - from);
    const ms = from + Math.floor((at - from) / (step * HOUR)) * step * HOUR;
    if (byTime.has(ms)) onChoose(ms);
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1, PageUp: 6, PageDown: -6 }[e.key];
    const shown = starts.filter((ms) => byTime.has(ms));
    const next = e.key === "Home" ? shown[0]! : e.key === "End" ? shown.at(-1)! : by ? column + by * step * HOUR : null;
    if (next === null) return;
    e.preventDefault();
    if (byTime.has(next)) onChoose(next);
  };
  return (
    <div ref={ref} className="min-w-0">
      <svg
        width={width}
        height={top + gridH + 24}
        role="slider"
        tabIndex={0}
        aria-label={t("windAria", { volcano })}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, spanH - 1)}
        aria-valuenow={Math.round((chosen - from) / HOUR)}
        aria-valuetext={read ? t("windValue", { time: clock(chosen, axis.zone), speed: formatNumber(read.speed, { maximumFractionDigits: 0 }), dir: t(`dir_${compass(read.toward)}`), height: `${formatNumber(readM)} m` }) : clock(chosen, axis.zone)}
        onPointerDown={pick}
        onKeyDown={key}
        className="block cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-accent"
      >
        {starts.map((ms) => {
          const h = byTime.get(ms);
          return Array.from({ length: rows }, (_, r) => {
            const w = h ? windAt(h.levels, (r + 0.5) * rowKm * 1000) : null;
            const cx = axis.x(ms) + colW / 2;
            const cy = y((r + 0.5) * rowKm * 1000);
            const k = w ? speedClass(w.speed) : 0;
            return (
              <g key={`${ms}-${r}`}>
                <rect x={axis.x(ms) + 0.5} y={cy - rowH / 2 + 0.5} width={Math.max(1, Math.min(colW, PAD.l + axis.iw - axis.x(ms)) - 1)} height={rowH - 1} rx={3} fill={w ? FILL[k] : "var(--c-surface-2)"} />
                {w && w.speed >= 0.5 && (
                  <path d="M0,7V-6M-3.5,-2.5L0,-7L3.5,-2.5" transform={`translate(${cx.toFixed(1)},${cy.toFixed(1)}) rotate(${w.toward.toFixed(0)})`} fill="none" stroke={INK[k]} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
                )}
              </g>
            );
          });
        })}
        {Array.from({ length: rows + 1 }, (_, r) => r * rowKm).filter((km) => km % (ceilingKm > 12 ? 4 : 2) === 0).map((km) => (
          <text key={km} x={PAD.l - 8} y={Math.max(12, y(km * 1000) + 4)} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">{formatNumber(km)}</text>
        ))}
        {summitM !== null && summitM < ceilingKm * 1000 && (
          <g>
            <line x1={PAD.l} x2={PAD.l + axis.iw} y1={y(summitM)} y2={y(summitM)} stroke="var(--c-fg)" strokeDasharray="5 4" />
            <text x={PAD.l + axis.iw + 6} y={y(summitM) + 4} fontSize={12} fontWeight={600} fill="var(--c-fg)">{t("summit")}</text>
          </g>
        )}
        {now > from && now < to && <line x1={axis.x(now)} x2={axis.x(now)} y1={top} y2={top + gridH} stroke="var(--c-bad)" strokeWidth={1.5} />}
        <rect x={axis.x(column)} y={top - 1} width={Math.min(colW, PAD.l + axis.iw - axis.x(column))} height={gridH + 2} rx={2} fill="none" stroke="var(--c-fg)" strokeWidth={2} />
        <TimeLabels axis={axis} y={top + gridH + 18} />
      </svg>
    </div>
  );
}

/** Rain per hour on the same time axis; each bar is the hour that ends at its record's time. */
export function RainBars({ hours, from, to, now, chosen, volcano }: Omit<Common, "onChoose">) {
  const t = useWT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const axis = useTimeAxis(from, to, width);
  const wet = hours.filter((h) => (h.rain_mm ?? 0) > 0 && Date.parse(h.at) > from && Date.parse(h.at) <= to);
  const most = Math.max(0, ...wet.map((h) => h.rain_mm!));
  const max = [2, 5, 10, 20, 50, 100, 200].find((v) => v >= most) ?? most;
  const top = 8;
  const H = 96;
  const y = (mm: number) => top + H - (mm / max) * H;
  const bar = Math.max(1, axis.iw / ((to - from) / HOUR) - 1);
  const peak = wet.find((h) => h.rain_mm === most);
  const label = peak ? `${t("rainAria", { volcano })}. ${t("rainValue", { time: clock(Date.parse(peak.at) - HOUR, axis.zone), mm: formatNumber(most) })}` : t("rainAria", { volcano });
  return (
    <div ref={ref} className="min-w-0">
      {wet.length === 0 ? (
        <p className="py-3 text-sm text-fg-muted">{t("rainNone")}</p>
      ) : (
        <svg width={width} height={top + H + 24} role="img" aria-label={label} className="block">
          {[0, max / 2, max].map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={PAD.l + axis.iw} y1={y(v)} y2={y(v)} stroke="var(--c-line)" />
              <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--c-fg-muted)">{formatNumber(v)}</text>
            </g>
          ))}
          {wet.map((h) => (
            <rect key={h.at} x={axis.x(Date.parse(h.at) - HOUR) + 0.5} y={y(h.rain_mm!)} width={bar} height={y(0) - y(h.rain_mm!)} rx={bar > 6 ? 2 : 0} fill="var(--c-accent)">
              <title>{t("rainValue", { time: clock(Date.parse(h.at) - HOUR, axis.zone), mm: formatNumber(h.rain_mm!) })}</title>
            </rect>
          ))}
          {now > from && now < to && <line x1={axis.x(now)} x2={axis.x(now)} y1={top} y2={top + H} stroke="var(--c-bad)" strokeWidth={1.5} />}
          <rect x={axis.x(chosen)} y={top} width={Math.max(3, axis.iw / ((to - from) / HOUR))} height={H} fill="var(--c-fg)" opacity={0.08} />
          <TimeLabels axis={axis} y={top + H + 18} />
        </svg>
      )}
    </div>
  );
}
