import { formatNumber } from "@openkaldera/app-sdk";
import { typedNumber } from "@openkaldera/registry";
import { Checkbox, FieldError, FormField, Input } from "@openkaldera/ui";
import { useAT } from "./messages";
import { LEAST_ABOVE_M, MAX_COLUMN_M, type Draft, type DraftProblem, type DraftProblems } from "./model";
import { whole } from "./texts";

type Props = { draft: Draft; onChange: (d: Draft) => void; problems: DraftProblems; summitM: number };

export function EruptionFields({ draft: d, onChange, problems, summitM }: Props) {
  const t = useAT();
  const set = (patch: Partial<Draft>) => onChange({ ...d, ...patch });
  const least = whole(summitM + LEAST_ABOVE_M);
  const say = (p: DraftProblem | undefined, low: number, high: number) => (!p ? null : p === "number" ? t("errNumber") : p === "order" ? t("errOrder") : p === "low" ? t("errColumn", { least }) : t("errRange", { low: formatNumber(low, { maximumFractionDigits: 4 }), high: formatNumber(high) }));
  const top = typedNumber(d.colHi);
  return (
    <div className="flex flex-col gap-4">
      <Pair
        label={t("columnField")} hint={t("columnHint", { summit: whole(summitM) })} note={top !== null && top > summitM ? t("columnAbove", { m: whole(top - summitM) }) : undefined}
        error={say(problems.column, LEAST_ABOVE_M + summitM, MAX_COLUMN_M)} lo={d.colLo} hi={d.colHi} onLo={(colLo) => set({ colLo })} onHi={(colHi) => set({ colHi })}
      />
      <Pair label={t("durationField")} error={say(problems.duration, 0.05, 48)} lo={d.durLo} hi={d.durHi} onLo={(durLo) => set({ durLo })} onHi={(durHi) => set({ durHi })} />
      <div className="flex flex-col gap-2">
        <Checkbox checked={!d.massKnown} onChange={(v) => set({ massKnown: !v })}>{t("estimateMass")}</Checkbox>
        {d.massKnown ? (
          <Pair label={t("massField")} error={say(problems.mass, 0.0001, 1_000_000)} lo={d.massLo} hi={d.massHi} onLo={(massLo) => set({ massLo })} onHi={(massHi) => set({ massHi })} />
        ) : (
          <p className="text-xs text-fg-muted">{t("estimateHint")}</p>
        )}
      </div>
      <details open={problems.median || problems.sigma ? true : undefined}>
        <summary className="cursor-pointer text-sm font-semibold text-fg">{t("grain")}</summary>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <FormField label={t("median")} constraintText={t("medianHint")} errorText={say(problems.median, -4, 7)}>
            <Input inputMode="text" value={d.median} onChange={(e) => set({ median: e.target.value })} />
          </FormField>
          <FormField label={t("sigma")} constraintText={t("sigmaHint")} errorText={say(problems.sigma, 0.3, 4)}>
            <Input inputMode="decimal" value={d.sigma} onChange={(e) => set({ sigma: e.target.value })} />
          </FormField>
        </div>
      </details>
    </div>
  );
}

function Pair({ label, hint, note, error, lo, hi, onLo, onHi }: { label: string; hint?: string; note?: string; error: string | null; lo: string; hi: string; onLo: (v: string) => void; onHi: (v: string) => void }) {
  const t = useAT();
  return (
    <fieldset className="flex min-w-0 flex-col gap-1">
      <legend className="mb-1 text-sm font-semibold text-fg">{label}</legend>
      {hint && <p className="text-xs text-fg-muted">{hint}</p>}
      <div className="flex max-w-sm items-center gap-2">
        <Input aria-label={`${label}: ${t("lowest")}`} placeholder={t("lowest")} inputMode="decimal" invalid={!!error} value={lo} onChange={(e) => onLo(e.target.value)} />
        <span aria-hidden className="text-fg-muted">–</span>
        <Input aria-label={`${label}: ${t("highest")}`} placeholder={t("highest")} inputMode="decimal" invalid={!!error} value={hi} onChange={(e) => onHi(e.target.value)} />
      </div>
      {note && !error && <p className="text-xs text-fg-muted">{note}</p>}
      {error && <FieldError id={`${label.replace(/\W+/g, "-").toLowerCase()}-error`}>{error}</FieldError>}
    </fieldset>
  );
}
