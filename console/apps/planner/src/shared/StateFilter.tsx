import { clsx } from "clsx";
import type { Tone } from "@openkaldera/ui";
import { fmt } from "./text";

const TONE: Partial<Record<Tone, string>> = { bad: "text-bad", warn: "text-warn" };

/** A list's states as its filter, each with how many it holds; choosing the chosen one again shows all. */
export function StateFilter<S extends string>({ label, items, value, onChange }: { label: string; items: { id: S; label: string; count: number; tone?: Tone }[]; value: S | null; onChange: (v: S | null) => void }) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1">
      {items.map((s) => {
        const on = value === s.id;
        return (
          <li key={s.id}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? null : s.id)}
              className={clsx("inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 text-sm", on ? "bg-accent-soft font-medium text-accent" : "text-fg-muted hover:bg-surface-2 hover:text-fg")}
            >
              {s.label}{" "}
              <span className={clsx("font-semibold tabular-nums", !on && (s.count > 0 ? (TONE[s.tone ?? "neutral"] ?? "text-fg") : "text-fg-subtle"))}>{fmt.num(s.count)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
