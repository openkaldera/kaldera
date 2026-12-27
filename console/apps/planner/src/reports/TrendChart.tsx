import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import type { WeekTrend } from "../model/reports";
import { fmt, usePT } from "../shared/text";

const PAD = { l: 36, r: 12, t: 12, b: 26 };

type Frame = { step: number; base: number; x: (i: number) => number; y: (v: number) => number };

/** Bars per week on one count or hours axis; every chart here has the same edges, so their weeks line up. */
function WeekFrame({ weeks, max, height, name, children }: { weeks: string[]; max: number; height: number; name: string; children: (f: Frame) => ReactNode }) {
  const [box, W] = useWidth();
  const top = Math.max(1, Math.ceil(max));
  const step = (W - PAD.l - PAD.r) / weeks.length;
  const ih = height - PAD.t - PAD.b;
  const frame: Frame = { step, base: PAD.t + ih, x: (i) => PAD.l + step * i + step / 2, y: (v) => PAD.t + ih - (v / top) * ih };
  const ticks = [...new Set([0, Math.round(top / 2), top])];
  return (
    <div ref={box} className="min-w-0">
      <svg role="img" aria-label={name} viewBox={`0 0 ${W} ${height}`} className="block h-auto w-full">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={frame.y(v)} y2={frame.y(v)} stroke="var(--c-line)" />
            <text x={PAD.l - 6} y={frame.y(v) + 4} textAnchor="end" fontSize="12" fill="var(--c-fg-muted)">{fmt.num(v)}</text>
          </g>
        ))}
        {weeks.map((w, i) => i % Math.ceil(56 / step) === 0 && <text key={w} x={frame.x(i)} y={height - 8} textAnchor="middle" fontSize="12" fill="var(--c-fg-muted)">{fmt.day(w)}</text>)}
        {children(frame)}
      </svg>
    </div>
  );
}

function useWidth(): [Ref<HTMLDivElement>, number] {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(Math.max(280, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [box, width];
}

/** Created and completed per week as paired bars, with the open count as a line: is the backlog growing? */
export function TrendChart({ weeks }: { weeks: WeekTrend[] }) {
  const t = usePT();
  const first = weeks[0];
  const last = weeks[weeks.length - 1];
  const name = first && last ? t("trendSummary", { weeks: weeks.length, created: weeks.reduce((n, w) => n + w.created, 0), completed: weeks.reduce((n, w) => n + w.completed, 0), openFrom: first.open, openTo: last.open }) : "";
  return (
    <figure className="m-0 min-w-0">
      <WeekFrame weeks={weeks.map((w) => w.week)} max={Math.max(...weeks.flatMap((w) => [w.created, w.completed, w.open]))} height={290} name={name}>
        {({ step, base, x, y }) => {
          const bw = Math.min(14, step / 3);
          return (
            <>
              {weeks.map((w, i) => (
                <g key={w.week}>
                  <rect x={x(i) - bw - 1} y={y(w.created)} width={bw} height={base - y(w.created)} rx={2} fill="var(--c-fg-subtle)" opacity={0.55}>
                    <title>{t("trendCreated", { count: w.created })}</title>
                  </rect>
                  <rect x={x(i) + 1} y={y(w.completed)} width={bw} height={base - y(w.completed)} rx={2} fill="var(--c-ok)">
                    <title>{t("trendCompleted", { count: w.completed })}</title>
                  </rect>
                </g>
              ))}
              <path d={weeks.map((w, i) => `${i ? "L" : "M"}${x(i)},${y(w.open)}`).join(" ")} fill="none" stroke="var(--c-accent)" strokeWidth={2} />
              {weeks.map((w, i) => (
                <circle key={w.week} cx={x(i)} cy={y(w.open)} r={3} fill="var(--c-surface)" stroke="var(--c-accent)" strokeWidth={2}>
                  <title>{t("trendOpen", { count: w.open })}</title>
                </circle>
              ))}
            </>
          );
        }}
      </WeekFrame>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-fg-subtle/55" />{t("legendCreated")}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-ok" />{t("legendCompleted")}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-4 rounded bg-accent" />{t("legendOpen")}</span>
      </figcaption>
    </figure>
  );
}

export function EffortChart({ weeks }: { weeks: { week: string; hours: number }[] }) {
  const t = usePT();
  const text = (w: { week: string; hours: number }) => t("effortWeek", { week: fmt.day(w.week), hours: fmt.hours(w.hours) });
  return (
    <WeekFrame weeks={weeks.map((w) => w.week)} max={Math.max(...weeks.map((w) => w.hours))} height={170} name={weeks.map(text).join("; ")}>
      {({ step, base, x, y }) => {
        const bw = Math.min(29, (step * 2) / 3);
        return weeks.map((w, i) => (
          <rect key={w.week} x={x(i) - bw / 2} y={y(w.hours)} width={bw} height={base - y(w.hours)} rx={2} fill="var(--c-accent)" opacity={0.8}>
            <title>{text(w)}</title>
          </rect>
        ));
      }}
    </WeekFrame>
  );
}
