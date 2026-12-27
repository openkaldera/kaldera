import { clsx } from "clsx";
import { formatDateTime, zoneTicks } from "@openkaldera/app-sdk";

const DAY = 86_400_000;

/** The days of a time window, each named at its midnight in the display zone; about seven whatever the window. */
export function DayAxis({ from, to, className }: { from: number; to: number; className?: string }) {
  const at = (ms: number) => (ms - from) / Math.max(1, to - from);
  const midnights = zoneTicks(from, to, DAY);
  const every = Math.max(1, Math.ceil(midnights.length / 7));
  const shown = midnights.filter((ms, i) => i % every === 0 && at(ms) < 0.94);
  return (
    <div aria-hidden className={clsx("relative h-4 text-xs tabular-nums text-fg-muted", className)}>
      {shown.map((ms, i) => (
        <span key={ms} className={clsx("absolute top-0 whitespace-nowrap border-s border-line ps-1 leading-4", i % 2 === 1 && "max-sm:hidden")} style={{ insetInlineStart: `${at(ms) * 100}%` }}>
          {formatDateTime(ms, { day: "numeric", month: "short" })}
        </span>
      ))}
    </div>
  );
}
