import { Monitor, Moon, Sun } from "lucide-react";
import { useOutletContext } from "react-router";
import { formatDateTime, LOCALES, setLocale, setZoneChoice, useLocale, useT, useZoneChoice, ZONE_CHOICES, zoneName, zoneOf } from "@openkaldera/i18n";
import { Container, PageHeader, SegmentedControl, type Theme } from "@openkaldera/ui";
import { shellMessages } from "./messages";

export type ThemeControl = { theme: Theme; setTheme: (t: Theme) => void };

/** How the console looks to this person: theme, language and time zone. Each change applies at once, so there is nothing to save. */
export function PreferencesPage() {
  const t = useT(shellMessages);
  const { theme, setTheme } = useOutletContext<ThemeControl>();
  const locale = useLocale();
  const zone = useZoneChoice();
  const now = Date.now();
  return (
    <>
      <PageHeader title={t("preferences")} description={t("preferencesHint")} />
      <div className="flex max-w-3xl flex-col gap-[var(--d-gap)]">
        <Container title={t("appearance")} description={t("appearanceHint")}>
          <SegmentedControl
            label={t("appearance")}
            value={theme}
            onChange={setTheme}
            options={[
              { value: "light", label: t("themeLight"), icon: Sun },
              { value: "system", label: t("themeSystem"), icon: Monitor },
              { value: "dark", label: t("themeDark"), icon: Moon },
            ]}
          />
        </Container>
        <Container title={t("language")}>
          <Choices label={t("language")} value={locale} onChange={setLocale} options={LOCALES.map((l) => ({ value: l.code, label: l.label, lang: l.code }))} />
        </Container>
        <Container title={t("timeZone")} description={t("timeZoneHint")}>
          <Choices
            label={t("timeZone")}
            value={zone}
            onChange={setZoneChoice}
            options={ZONE_CHOICES.map((c) => ({
              value: c,
              label: t(`zone_${c}`),
              note: `${formatDateTime(now, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zoneOf(c) })} ${zoneName(zoneOf(c))}`,
            }))}
          />
        </Container>
      </div>
    </>
  );
}

function Choices<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: string; note?: string; lang?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="max-w-md divide-y divide-tonal overflow-hidden rounded-lg bg-surface-2">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label key={o.value} className="flex min-h-10 cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-tonal max-sm:min-h-11">
          <input type="radio" name={label} className="size-4 shrink-0 accent-accent" checked={value === o.value} onChange={() => onChange(o.value)} />
          <span lang={o.lang} className="min-w-0 flex-1">{o.label}</span>
          {o.note && <span className="shrink-0 text-xs tabular-nums text-fg-muted">{o.note}</span>}
        </label>
      ))}
    </fieldset>
  );
}
