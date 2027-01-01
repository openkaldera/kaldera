/** Chances from many tries of a model, as the forecast pages show them: classes, words, colours, a key and a table cell. */

/** Chance classes, percent: each is drawn darker than the one before. Under the first, nothing is drawn. */
export const CHANCES = [5, 20, 40, 60, 80] as const;
export const chanceClass = (percent: number): number => CHANCES.reduce<number>((k, from, i) => (percent >= from ? i : k), -1);

/** A few dozen variations cannot tell 0% from a small chance, nor 100% from a large one. */
export const chanceText = (percent: number): string => (percent < 5 ? "<5%" : percent > 95 ? ">95%" : `${Math.round(percent)}%`);

export const chanceClassText = (i: number): string => (i === CHANCES.length - 1 ? `≥ ${CHANCES[i]}%` : `${CHANCES[i]}–${CHANCES[i + 1]}%`);

/** One colour per chance class, light to dark, each with the text colour that stays readable on it. */
export const CHANCE_FILL = [20, 32, 44, 56, 92].map((p) => `color-mix(in srgb, var(--c-accent) ${p}%, var(--c-surface))`);
/** The same classes for narrow shapes on a map, where the pale ones would be lost. */
export const CHANCE_NARROW_FILL = [40, 55, 70, 85, 100].map((p) => `color-mix(in srgb, var(--c-accent) ${p}%, var(--c-surface))`);
export const CHANCE_INK = ["var(--c-fg)", "var(--c-fg)", "var(--c-fg)", "var(--c-fg)", "var(--c-surface)"];

export function ChanceKey({ label, fill = CHANCE_FILL }: { label: string; fill?: readonly string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
      <span>{label}</span>
      {CHANCES.map((from, i) => (
        <span key={from} className="inline-flex items-center gap-1 tabular-nums">
          <span aria-hidden className="inline-block size-3 rounded-sm border border-line" style={{ background: fill[i] }} />
          {chanceClassText(i)}
        </span>
      ))}
    </div>
  );
}

/** A chance on its class's colour. */
export function ChanceCell({ percent, className = "" }: { percent: number; className?: string }) {
  const k = chanceClass(percent);
  return (
    <td className={`whitespace-nowrap px-2 py-1.5 text-right tabular-nums ${k < 0 ? "text-fg-muted" : "font-semibold"} ${className}`} style={k < 0 ? undefined : { background: CHANCE_FILL[k], color: CHANCE_INK[k] }}>
      {chanceText(percent)}
    </td>
  );
}
