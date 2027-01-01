import { FieldError, Input } from "@openkaldera/ui";
import { useTT } from "./messages";

/** A lowest and a highest value. */
export function Pair({ label, hint, error, lo, hi, onLo, onHi }: { label: string; hint?: string; error: string | null; lo: string; hi: string; onLo: (v: string) => void; onHi: (v: string) => void }) {
  const t = useTT();
  return (
    <fieldset className="flex min-w-0 flex-col gap-1">
      <legend className="mb-1 text-sm font-semibold text-fg">{label}</legend>
      {hint && <p className="text-xs text-fg-muted">{hint}</p>}
      <div className="flex max-w-sm items-center gap-2">
        <Input aria-label={`${label}: ${t("lowest")}`} placeholder={t("lowest")} inputMode="decimal" invalid={!!error} value={lo} onChange={(e) => onLo(e.target.value)} />
        <span aria-hidden className="text-fg-muted">–</span>
        <Input aria-label={`${label}: ${t("highestValue")}`} placeholder={t("highestValue")} inputMode="decimal" invalid={!!error} value={hi} onChange={(e) => onHi(e.target.value)} />
      </div>
      {error && <FieldError id={`${label.replace(/\W+/g, "-").toLowerCase()}-error`}>{error}</FieldError>}
    </fieldset>
  );
}
