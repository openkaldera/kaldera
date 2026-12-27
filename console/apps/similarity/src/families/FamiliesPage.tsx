/** The families of repeating events: one row each, its events on a shared time axis beside the numbers they are judged by. */
import { displayZone, zoneName } from "@openkaldera/app-sdk";
import { useState } from "react";
import { Link } from "react-router";
import { EmptyState, ErrorState, FigureButton, FigureStrip, Flashbar, ListFilter, Loading, Pager, Select, usePaged } from "@openkaldera/ui";
import { useAlarms, useFamilies, useSummary } from "../api/client";
import type { Alarm, Families, Settings, Summary } from "../api/schemas";
import { familyName, num, short, SimPage, useST, useVolcano } from "../shared/frame";
import { FamilyTimeline, TimelineLegend } from "../visual/FamilyTimeline";

const SPANS = [1, 7, 30, 90] as const;
const PAGE = 25;

export function FamiliesPage() {
  const t = useST();
  const { volcano } = useVolcano();
  const [days, setDays] = useState<number | null>(null);
  const start = days ? new Date(Date.now() - days * 86_400_000).toISOString() : undefined;
  const sum = useSummary(volcano?.id ?? null);
  const fams = useFamilies(volcano?.id ?? null, start);
  const al = useAlarms(volcano?.id ?? null);
  const body = (() => {
    if (sum.error || fams.error) return <ErrorState error={sum.error ?? fams.error} onRetry={() => { void sum.refetch(); void fams.refetch(); }} />;
    if (!sum.data || !fams.data || !volcano) return <Loading label={t("loading")} />;
    if (!sum.data.enabled) return <EmptyState title={t("offTitle")} description={t("offBody", { volcano: volcano.display_name })} headingLevel={2} action={<Link to="/settings/volcanoes?section=repeating" className="text-link hover:underline">{t("openSettings")}</Link>} />;
    const alarms = al.data?.alarms ?? [];
    const data = fams.data;
    return (
      <div className="flex flex-col gap-[var(--d-gap)]">
        <OtherAlarms alarms={alarms.filter((a) => !data.families.some((f) => f.id === a.family_id))} volcano={volcano.id} />
        <Figures s={sum.data} />
        <FamilyList data={data} alarms={alarms} settings={sum.data.settings} volcano={volcano.id} span={String(days ?? "")} />
      </div>
    );
  })();
  return (
    <SimPage
      title={t("familiesTitle")}
      description={t("familiesDescription")}
      actions={
        <Select
          aria-label={t("span")}
          width="auto"
          value={String(days ?? "")}
          onChange={(e) => setDays(e.target.value ? Number(e.target.value) : null)}
          options={[{ value: "", label: t("spanLookback") }, ...SPANS.map((d) => ({ value: String(d), label: t("spanDays", { n: d }) }))]}
        />
      }
    >
      {body}
    </SimPage>
  );
}

/** Alarms of families outside the time span on the page; the others show in their family's row. */
function OtherAlarms({ alarms, volcano }: { alarms: Alarm[]; volcano: string }) {
  const t = useST();
  if (alarms.length === 0) return null;
  return (
    <section aria-label={t("alarmsNow")} className="flex flex-col gap-2">
      {alarms.map((a) => (
        <Flashbar key={a.id} tone="warn" title={t("alarmTitle", { name: a.family_id })}>
          <span>{t("alarmBody", { n: a.value, h: a.window_h, base: num(a.baseline, 1), thr: num(a.threshold, 1) })} </span>
          <Link to={`/similarity/families/${encodeURIComponent(a.family_id)}?volcano=${encodeURIComponent(volcano)}`} className="text-link hover:underline">
            {t("openFamily")}
          </Link>
        </Flashbar>
      ))}
    </section>
  );
}

function Figures({ s }: { s: Summary }) {
  const t = useST();
  const share = s.events ? Math.round((100 * s.in_families) / s.events) : null;
  return (
    <FigureStrip
      label={t("tilesLabel")}
      items={[
        { label: t("tileAlarms"), value: String(s.alarms), tone: s.alarms ? "warn" : "neutral", hint: t("tileAlarmsHint", { f: num(s.settings.alarm.factor, 1), h: s.settings.alarm.window_h }), lead: true },
        { label: t("tileFamilies"), value: String(s.families), hint: t("tileFamiliesHint", { cc: num(s.settings.cc_threshold, 2) }) },
        { label: t("tileInFamilies"), value: share === null ? "—" : `${share}%`, hint: t("tileInFamiliesHint", { n: s.in_families, total: s.events }) },
        {
          label: t("tileDetections"),
          value: String(s.detections_24h),
          hint: `${t("tileTemplatesHint", { active: s.active_templates, n: s.templates })}; ${s.continuous?.cursor ? t("tileDetectionsHint", { when: short(s.continuous.cursor) }) : t("tileDetectionsIdle")}`,
          href: "/similarity/matching",
        },
      ]}
    />
  );
}

function FamilyList({ data, alarms, settings, volcano, span }: { data: Families; alarms: Alarm[]; settings: Settings; volcano: string; span: string }) {
  const t = useST();
  const [query, setQuery] = useState("");
  const firing = new Set([...alarms.map((a) => a.family_id), ...data.families.filter((f) => f.rate?.firing).map((f) => f.id)]);
  const q = query.trim().toLowerCase();
  const found = data.families.filter((f) => !q || `${familyName(f)} ${f.id} ${Object.keys(f.types).join(" ")}`.toLowerCase().includes(q));
  const sorted = [...found.filter((f) => firing.has(f.id)), ...found.filter((f) => !firing.has(f.id))];
  const { rows, pager } = usePaged(sorted, `${volcano} ${span} ${q}`, PAGE);
  return (
    <section data-figure-root aria-labelledby="sm-timeline" className="min-w-0 rounded-xl bg-surface py-[min(0.75rem,var(--d-pad))]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-[min(1rem,var(--d-pad))]">
        <div>
          <h2 id="sm-timeline" className="type-heading text-fg">{t("timelineTitle")}</h2>
          <p className="text-xs text-fg-muted">{t("timelineSpan", { start: short(data.start), end: short(data.end), zone: zoneName(displayZone()) })}</p>
        </div>
        <div data-figure-actions className="flex items-center gap-2">
          <ListFilter count={data.families.length} value={query} onChange={setQuery} label={t("findFamily")} />
          <FigureButton title={t("timelineTitle")} />
        </div>
      </div>
      {data.families.length === 0 ? (
        <p className="py-[var(--d-gap-l)] text-center text-sm text-fg-muted">{t("noFamilies", { cc: num(settings.cc_threshold, 2) })}</p>
      ) : rows.length === 0 ? (
        <p className="py-[var(--d-gap-l)] text-center text-sm text-fg-muted">{t("noMatch")}</p>
      ) : (
        <>
          <FamilyTimeline families={rows} firing={firing} detections={data.detections} start={data.start} end={data.end} windowH={settings.alarm.window_h} volcano={volcano} />
          <TimelineLegend families={rows} />
        </>
      )}
      {sorted.length > PAGE && <Pager {...pager} noun={t("familiesNoun")} />}
      <details className="mt-2 px-[min(1rem,var(--d-pad))] text-xs text-fg-muted">
        <summary className="w-fit cursor-pointer font-medium text-fg">{t("linkRuleTitle")}</summary>
        <p className="mt-1 max-w-prose">{t("linkRule", { cc: num(settings.cc_threshold, 2), n: settings.min_stations, stations: settings.stations.join(", "), lo: settings.band_hz[0], hi: settings.band_hz[1] })}</p>
      </details>
    </section>
  );
}
