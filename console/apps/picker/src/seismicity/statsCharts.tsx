/** Size statistics as SVG: the frequency–magnitude distribution, the b-value over time, and cumulative release by type. */
import { formatNumber } from "@openkaldera/app-sdk";
import { localParts } from "../shared/time";
import { niceMax, useWidth } from "./charts";
import { logTicks, magnitudeTicks, type FmdData, type TypeLine } from "./statsData";

const pad2 = (n: number) => String(n).padStart(2, "0");
const compact = (v: number) => formatNumber(v, { notation: "compact", maximumFractionDigits: 1 });

/** The room beside every chart against time, so that a day is at the same place in each. */
const LEFT = 52;
const RIGHT = 12;
const AXIS_H = 18;

/** The time axis: under the last of a stack of charts, or under one that stands alone. */
type Span = { t0: number; t1: number; tz: string; axis: boolean };

const xOf = ({ t0, t1 }: Span, width: number) => (t: number) => LEFT + (t1 > t0 ? (t - t0) / (t1 - t0) : 0.5) * (width - LEFT - RIGHT);

function TimeAxis({ span, width, y }: { span: Span; width: number; y: number }) {
  const { t0, t1, tz } = span;
  const n = Math.max(2, Math.min(8, Math.floor((width - LEFT - RIGHT) / 90)));
  const long = t1 - t0 > 2 * 86_400_000;
  const x = xOf(span, width);
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const t = t0 + ((t1 - t0) * i) / (n - 1);
        const p = localParts(t, tz);
        return (
          <text key={i} x={x(t)} y={y} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} className="fill-fg-muted text-xs tabular-nums">
            {long ? `${pad2(p.d)}/${pad2(p.mo)}` : `${pad2(p.h)}:${pad2(p.mi)}`}
          </text>
        );
      })}
    </>
  );
}

export function FmdChart({ label, data, colors, mcLabel, xLabel, height = 260 }: { label: string; data: FmdData; colors: { bar: string; point: string; fit: string; mc: string }; mcLabel: string; xLabel: string; height?: number }) {
  const [ref, W] = useWidth();
  const left = 48;
  const right = 12;
  const top = 10;
  const bottom = 34;
  const w = W - left - right;
  const h = height - top - bottom;
  const span = Math.max(0.1, data.xMax - data.xMin);
  const x = (m: number) => left + ((m - data.xMin) / span) * w;
  const logMax = Math.log10(data.yMax);
  // The axis starts just below one event, so a bin of one still shows.
  const logMin = -0.2;
  const y = (n: number) => top + h * (1 - (Math.log10(Math.max(n, 10 ** logMin)) - logMin) / (logMax - logMin));
  const bw = (0.1 / span) * w;
  const fit = data.fit.map((p, i) => `${i ? "L" : "M"}${x(p.m + 0.05).toFixed(1)},${y(p.n).toFixed(1)}`).join("");
  return (
    <div ref={ref} className="w-full">
      <svg role="img" aria-label={label} width={W} height={height} className="block overflow-visible">
        {logTicks(data.yMax).map((v) => (
          <g key={v}>
            <line x1={left} x2={W - right} y1={y(v)} y2={y(v)} className="stroke-line" strokeWidth={1} />
            <text x={left - 6} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-fg-subtle text-xs tabular-nums">{compact(v)}</text>
          </g>
        ))}
        {data.bins.map((b) =>
          b.count > 0 ? (
            <rect key={b.m} x={x(b.m) + bw * 0.1} y={y(b.count)} width={Math.max(1, bw * 0.8)} height={Math.max(1, top + h - y(b.count))} fill={colors.bar} opacity={0.75}>
              <title>{`M ${formatNumber(b.m, { minimumFractionDigits: 1 })}: ${b.count} · ≥ ${b.cumulative}`}</title>
            </rect>
          ) : null,
        )}
        {fit && <path d={fit} fill="none" stroke={colors.fit} strokeWidth={2} strokeDasharray="6 3" />}
        {data.bins.map((b) => (b.cumulative > 0 ? <circle key={b.m} cx={x(b.m + 0.05)} cy={y(b.cumulative)} r={2.6} fill={colors.point} /> : null))}
        {data.mc != null && (
          <g>
            <line x1={x(data.mc)} x2={x(data.mc)} y1={top} y2={top + h} stroke={colors.mc} strokeWidth={1.5} strokeDasharray="3 3" />
            <text x={x(data.mc) > W - right - 60 ? x(data.mc) - 4 : x(data.mc) + 4} y={top + 10} textAnchor={x(data.mc) > W - right - 60 ? "end" : "start"} className="text-xs font-semibold" fill={colors.mc}>{mcLabel}</text>
          </g>
        )}
        {magnitudeTicks(data.xMin, data.xMax).map((m) => (
          <text key={m} x={x(m)} y={top + h + 14} textAnchor="middle" className="fill-fg-muted text-xs tabular-nums">{formatNumber(m, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</text>
        ))}
        <text x={left + w / 2} y={height - 2} textAnchor="middle" className="fill-fg-muted text-xs">{xLabel}</text>
      </svg>
    </div>
  );
}

export type TimePoint = { t: number; v: number; /** Standard error, drawn as a band. */ u?: number; title: string };

/** One value against time, with its uncertainty as a band. */
export function ValueChart({ label, points, span, color, height }: { label: string; points: TimePoint[]; span: Span; color: string; height: number }) {
  const [ref, W] = useWidth();
  const top = 8;
  const h = Math.max(40, height - top - (span.axis ? AXIS_H : 6));
  const x = xOf(span, W);
  const lo = Math.floor(Math.min(...points.map((p) => p.v - (p.u ?? 0))) * 10) / 10 - 0.1;
  const hi = Math.ceil(Math.max(...points.map((p) => p.v + (p.u ?? 0))) * 10) / 10 + 0.1;
  const y = (v: number) => top + h * (1 - (v - lo) / Math.max(0.1, hi - lo));
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const edge = (p: TimePoint, sign: 1 | -1) => `${x(p.t).toFixed(1)},${y(p.v + sign * (p.u ?? 0)).toFixed(1)}`;
  const band = points.some((p) => p.u) ? [...points.map((p) => edge(p, 1)), ...[...points].reverse().map((p) => edge(p, -1))].join(" ") : "";
  return (
    <div ref={ref} className="w-full">
      <svg role="img" aria-label={label} width={W} height={height} className="block">
        {steps(lo, hi, h).map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} className="stroke-line" strokeWidth={1} />
            <text x={LEFT - 6} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-fg-muted text-xs tabular-nums">{formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</text>
          </g>
        ))}
        {band && <polygon points={band} fill={color} opacity={0.2} />}
        <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        {points.map((p) => (
          <circle key={p.t} cx={x(p.t)} cy={y(p.v)} r={points.length > 60 ? 1.5 : 2.5} fill={color}>
            <title>{p.title}</title>
          </circle>
        ))}
        {span.axis && <TimeAxis span={span} width={W} y={height - 4} />}
      </svg>
    </div>
  );
}

export function CumulativeChart({ label, times, lines, span, log, unit, height }: { label: string; times: number[]; lines: TypeLine[]; span: Span; log: boolean; unit: string; height: number }) {
  const [ref, W] = useWidth();
  const top = 8;
  const h = Math.max(40, height - top - (span.axis ? AXIS_H : 6));
  const x = xOf(span, W);
  const all = lines.flatMap((l) => l.values).filter((v) => v > 0);
  const max = log ? Math.max(1, ...all) : niceMax(Math.max(1, ...all));
  const lmax = Math.ceil(Math.log10(max));
  const lmin = Math.min(lmax - 1, Math.floor(Math.log10(Math.max(1e-12, Math.min(...all, max)))));
  const y = log
    ? (v: number) => top + h * (1 - (Math.log10(Math.max(v, 10 ** lmin)) - lmin) / Math.max(1, lmax - lmin))
    : (v: number) => top + h * (1 - v / max);
  const most = Math.max(2, Math.floor(h / 24));
  const every = Math.ceil((lmax - lmin + 1) / most);
  const ticks = log ? Array.from({ length: lmax - lmin + 1 }, (_, i) => 10 ** (lmin + i)).filter((_, i) => i % every === 0) : (h < 120 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((f) => max * f);
  return (
    <div ref={ref} className="w-full">
      <svg role="img" aria-label={label} width={W} height={height} className="block">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} className="stroke-line" strokeWidth={1} />
            <text x={LEFT - 6} y={y(v)} textAnchor="end" dominantBaseline="middle" className="fill-fg-muted text-xs tabular-nums">{log ? `10${superscript(Math.round(Math.log10(v)))}` : compact(v)}</text>
          </g>
        ))}
        {lines.map((l) => (
          <path
            key={l.key}
            d={l.values.map((v, i) => `${i ? "L" : "M"}${x(times[i] ?? span.t0).toFixed(1)},${y(v).toFixed(1)}`).join("")}
            fill="none"
            stroke={l.color}
            strokeWidth={2}
            strokeLinejoin="round"
          >
            <title>{`${l.key} · ${l.label}: ${compact(l.values[l.values.length - 1] ?? 0)} ${unit}`}</title>
          </path>
        ))}
        {span.axis && <TimeAxis span={span} width={W} y={height - 4} />}
      </svg>
    </div>
  );
}

/** Round ticks between lo and hi, as many as fit in the height. */
function steps(lo: number, hi: number, height: number): number[] {
  const most = Math.max(2, Math.min(6, Math.floor(height / 24)));
  const step = [0.1, 0.2, 0.5, 1].find((s) => (hi - lo) / s <= most) ?? 1;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 10) / 10);
  return out;
}

const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
function superscript(n: number): string {
  return (n < 0 ? "⁻" : "") + String(Math.abs(n)).split("").map((d) => SUP[Number(d)]).join("");
}
