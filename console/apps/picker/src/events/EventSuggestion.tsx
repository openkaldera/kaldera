/** The classifier's suggestion when it is not the event's type: one line, its measures behind it. */
import { ChevronRight, Sparkles } from "lucide-react";
import { useLocale, useT } from "@openkaldera/app-sdk";
import { typeInfo, type CatalogEvent, type EventType } from "../api";
import { pickerMessages } from "../messages";
import { FeatureRow, percent } from "../picker/SuggestionCard";
import { allFeatures, suggestionState } from "../picker/suggestion";

export function EventSuggestion({ event: e, types }: { event: CatalogEvent; types: EventType[] }) {
  const t = useT(pickerMessages);
  const locale = useLocale();
  const c = e.classification;
  const state = suggestionState(e.type, c);
  if (!c || state === "none" || state === "matches") return null;
  const info = typeInfo(types, c.suggested_type, locale);
  const others = Object.entries(c.probabilities)
    .filter(([code]) => code !== c.suggested_type)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([code, p]) => `${code} ${percent(p)}`);
  const more = [c.signal_class && t("suggestionSignalClass", { cls: c.signal_class }), others.length > 0 && `${t("suggestionProbabilities")}: ${others.join(", ")}`].filter(Boolean);
  return (
    <details className="group rounded-xl bg-surface text-sm">
      <summary className="flex min-h-[var(--d-header)] cursor-pointer list-none flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl px-[min(1rem,var(--d-pad))] py-2 hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <Sparkles aria-hidden className="size-4 text-accent" />
        <span className="font-medium text-fg">{t("suggestionTitle")}</span>
        <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: info.color }} />
        <span className="font-semibold text-fg">{c.suggested_type}</span>
        {info.name !== c.suggested_type && <span className="text-fg-muted">{info.name}</span>}
        <span className="tabular-nums text-fg-muted">
          {t("suggestionConfidence", { pct: percent(c.confidence) })} · {c.method === "model" ? [t("suggestionByModel"), c.model].filter(Boolean).join(" ") : t("suggestionByRules")}
        </span>
        <span className="ms-auto inline-flex items-center gap-1 text-link">
          {t("suggestionWhy")}
          <ChevronRight aria-hidden className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        </span>
      </summary>
      <div className="flex flex-col gap-3 px-[min(1rem,var(--d-pad))] pb-4 pt-1 text-xs">
        {more.length > 0 && <p className="text-fg-muted">{more.join(" · ")}</p>}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
          {allFeatures(c.features).map((f) => (
            <FeatureRow key={f.name} f={f} raw />
          ))}
        </dl>
      </div>
    </details>
  );
}
