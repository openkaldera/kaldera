/** Each volcano's aviation colour code over time, one lane per volcano, with a dot for every notice sent. */
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@openkaldera/ui";
import type { CodeOrNil } from "../model/vona";
import { fmt, useAT } from "../text";
import { CODE_COLOR, onColor, useCodeName } from "./codes";

export type CodeLane = {
  key: string;
  label: string;
  history: { code: CodeOrNil; since: string }[];
  ticks: { at: string; id: string; label: string; test?: boolean }[];
};

const FIRST_LANES = 8;
const TICKS = 4;

export function CodeTimeline({ lanes, from, to, linkTo }: { lanes: CodeLane[]; from: number; to: number; linkTo: (id: string) => string }) {
  const t = useAT();
  const name = useCodeName();
  const [all, setAll] = useState(false);
  const span = Math.max(1, to - from);
  const pct = (ms: number) => Math.min(100, Math.max(0, ((ms - from) / span) * 100));
  const shown = all ? lanes : lanes.slice(0, FIRST_LANES);
  const ticksOf = (lane: CodeLane) => lane.ticks.filter((k) => Date.parse(k.at) >= from);
  const sent = shown.some((l) => ticksOf(l).some((k) => !k.test));
  const tests = shown.some((l) => ticksOf(l).some((k) => k.test));
  return (
    <div className="min-w-0">
      {shown.map((lane) => {
        const segs = lane.history
          .map((h, i) => ({ code: h.code, start: Math.max(from, Date.parse(h.since)), end: i + 1 < lane.history.length ? Date.parse(lane.history[i + 1]!.since) : to }))
          .filter((s) => s.end > from);
        const summary = segs.map((s) => t("timelineSegment", { code: name(s.code), date: fmt.date(s.start) })).join("; ");
        return (
          <div key={lane.key} className="mb-3 grid grid-cols-1 gap-1 sm:grid-cols-[8rem_1fr] sm:gap-3">
            <div className="truncate text-sm font-medium leading-6 text-fg">{lane.label}</div>
            <div className="min-w-0">
              <div role="img" aria-label={t("timelineLabel", { volcano: lane.label, summary: summary || t("timelineNone") })} className="relative h-6 w-full overflow-hidden rounded bg-surface-2">
                {segs.map((s, i) => {
                  const w = pct(s.end) - pct(s.start);
                  return (
                    <span key={i} className="absolute inset-y-0 truncate px-2 text-xs font-medium leading-6" style={{ left: `${pct(s.start)}%`, width: `${w}%`, padding: w < 12 ? 0 : undefined, background: CODE_COLOR[s.code], color: onColor(CODE_COLOR[s.code]) }}>
                      {w >= 12 && name(s.code)}
                    </span>
                  );
                })}
              </div>
              <div className="relative h-3">
                {ticksOf(lane).map((k) => (
                  <Link key={k.id} to={linkTo(k.id)} title={k.label} aria-label={k.label} className={`absolute top-1 -ml-1 size-2 rounded-full focus-visible:outline-2 focus-visible:outline-accent ${k.test ? "border border-fg-muted" : "bg-fg-muted"}`} style={{ left: `${pct(Date.parse(k.at))}%` }} />
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <div aria-hidden className="grid grid-cols-1 sm:grid-cols-[8rem_1fr] sm:gap-3">
        <span className="hidden sm:block" />
        <div className="flex justify-between text-xs text-fg-muted">
          {Array.from({ length: TICKS }, (_, i) => (
            <span key={i}>{fmt.tick(from + (span * i) / (TICKS - 1), span)}</span>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
        {sent && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full bg-fg-muted" />
            {t("legendNotice")}
          </span>
        )}
        {tests && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full border border-fg-muted" />
            {t("legendTest")}
          </span>
        )}
        {lanes.length > shown.length && (
          <Button size="xs" variant="ghost" onClick={() => setAll(true)}>
            {t("showAllVolcanoes", { count: lanes.length })}
          </Button>
        )}
      </div>
    </div>
  );
}
