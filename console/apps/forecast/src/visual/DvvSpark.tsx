import type { DvvSeries } from "../api/schemas";
import { dayText, num, sec, useFT } from "../shared/frame";
import { bandPath, linePath, TimeLanes, yScale, YTicks } from "./TimeLanes";

/** The combined dv/v with its error band, and its coherence beneath, over the series' days. */
export function DvvSpark({ s }: { s: DvvSeries }) {
  const t = useFT();
  const ts = s.t.map(sec);
  const t0 = ts[0] ?? 0;
  const t1 = ts.at(-1) ?? t0 + 1;
  const lo = s.dvv.map((v, i) => v - (s.err[i] ?? 0));
  const hi = s.dvv.map((v, i) => v + (s.err[i] ?? 0));
  const last = s.dvv.length - 1;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="type-figure text-2xl text-fg">{t("dvvNow", { v: num(s.dvv[last], 3), err: num(s.err[last], 3) })}</span>
        <span className="text-xs text-fg-muted">{t("dvvLatest", { day: dayText(s.t[last]), cc: num(s.cc[last], 2) })}</span>
      </p>
      <TimeLanes
        zone="UTC"
        t0={t0}
        t1={t1}
        lanes={[
          {
            id: "dvv",
            title: "dv/v (%)",
            height: 120,
            aria: t("dvvSparkLabel", { n: ts.length, first: dayText(s.t[0]), last: dayText(s.t[last]), v: num(s.dvv[last], 3), cc: num(s.cc[last], 2) }),
            draw: (x, w, h) => {
              const { y, ticks } = yScale([...lo, ...hi, 0], h);
              return (
                <g>
                  <YTicks ticks={ticks} y={y} w={w} />
                  <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="var(--c-fg-subtle)" strokeWidth={0.75} />
                  <path d={bandPath(ts, lo, hi, x, y)} fill="var(--c-accent)" opacity={0.15} />
                  <path d={linePath(ts, s.dvv, x, y)} fill="none" stroke="var(--c-accent)" strokeWidth={1.75} />
                </g>
              );
            },
          },
          coherenceLane(t, ts, s.cc),
        ]}
      />
    </div>
  );
}

/** Coherence from 0 to 1 as a line, so the days it weakens stand out. */
export function coherenceLane(t: ReturnType<typeof useFT>, ts: number[], cc: number[]) {
  return {
    id: "cc",
    title: t("coherence"),
    height: 44,
    aria: cc.length ? t("ccAria", { min: num(Math.min(...cc), 2), max: num(Math.max(...cc), 2) }) : t("coherence"),
    draw: (x: (v: number) => number, w: number, h: number) => {
      const y = (v: number) => 8 + (1 - Math.max(0, Math.min(1, v))) * (h - 16);
      return (
        <g>
          <YTicks ticks={[0, 1]} y={y} w={w} />
          <path d={linePath(ts, cc, x, y)} fill="none" stroke="var(--c-teal)" strokeWidth={1.5} />
        </g>
      );
    },
  };
}
