/** One catalogue at a glance: its year, what the events are and where, and what the catalogue is. */
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { formatDateTime, formatNumber, useLocale, useT } from "@openkaldera/app-sdk";
import { Card, CardHeader, KeyValuePairs, shortList } from "@openkaldera/ui";
import { MAIN, typeInfo, useEventTypes, useVolcanoes, type Catalogue } from "../api";
import { pickerMessages } from "../messages";
import { useActivities } from "./activity";
import { CatalogueRoute } from "./CatalogueFrame";
import { useWeekText, WeekAxis, WeekBars } from "./CatalogueLane";
import { catalogueName } from "./CatalogueSwitcher";
import { writeStored } from "./current";
import { weekHref } from "./links";
import { useAppBase, useWho } from "./useCurrentCatalogue";

const PAD = "p-[min(1rem,var(--d-pad))]";

export function CataloguePage() {
  return (
    <CatalogueRoute section="overview">
      {(c) => (
        <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_22rem]">
          <Year c={c} />
          <About c={c} />
        </div>
      )}
    </CatalogueRoute>
  );
}

function Year({ c }: { c: Catalogue }) {
  const t = useT(pickerMessages);
  const locale = useLocale();
  const base = useAppBase();
  const who = useWho();
  const navigate = useNavigate();
  const volcanoes = useVolcanoes();
  const types = useEventTypes();
  const [week, setWeek] = useState<number | null>(null);
  const [today] = useState(() => Date.now());
  const activity = useActivities([c], volcanoes.data ?? (volcanoes.isError ? [] : undefined)).get(c.id);
  const weekText = useWeekText(week, today);
  const order = (types.data ?? []).map((x) => x.code);
  const place = (code: string) => order.indexOf(code) + 1 || 999;
  const held = Object.keys(activity?.types ?? {}).sort((a, b) => place(a) - place(b)).map((code) => ({ code, ...typeInfo(types.data, code, locale) }));
  const open = (w: number) => {
    const href = weekHref(base, c.id, activity!, w, today, volcanoes.data ?? []);
    if (!href) return;
    writeStored(who.subject, c.id);
    void navigate(href);
  };

  let body: ReactNode;
  if (activity === undefined) body = <div role="status" aria-label={t("loading")} className="h-40 animate-pulse rounded-md bg-surface-2 motion-reduce:animate-none" />;
  else if (activity === null || activity.total === 0) body = <p className="py-10 text-center text-sm text-fg-muted">{t(activity === null ? "eventCountUnknown" : "laneEmpty")}</p>;
  else {
    const places = Object.entries(activity.volcanoes).map(([id, count]) => ({ key: id, label: volcanoes.data?.find((v) => v.id === id)?.display_name ?? id, count }));
    body = (
      <>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4">
          <p>
            <span className="type-figure text-3xl text-fg">{formatNumber(week === null ? activity.total : activity.weeks[week]!.total)}</span>{" "}
            <span className="text-sm text-fg-muted">{week === null ? t("laneYear") : t("laneInWeek")}</span>
          </p>
          <p className="text-xs tabular-nums text-fg-muted">
            {weekText ?? (activity.last && t("laneLast", { day: formatDateTime(activity.last.day, { timeZone: activity.last.timezone, dateStyle: "medium" }) }))}
          </p>
        </div>
        <WeekBars className="h-40" activity={activity} types={held} week={week} onWeek={setWeek} onOpen={open} label={t("laneChart", { name: catalogueName(t, c), total: activity.total, peak: activity.peak })} />
        <WeekAxis today={today} className="mt-1" />
        <div className="mt-5 grid gap-x-10 gap-y-5 md:grid-cols-2">
          <Shares title={t("byType")} rows={held.map((x) => ({ key: x.code, label: x.name === x.code ? x.code : `${x.code} · ${x.name}`, count: activity.types[x.code]!, color: x.color }))} />
          {places.length > 1 && <Shares title={t("byVolcano")} rows={places} />}
        </div>
      </>
    );
  }
  return (
    <Card>
      <CardHeader title={t("yearTitle")} />
      <div className={PAD}>{body}</div>
    </Card>
  );
}

const SHARES = 8;
type Share = { key: string; label: string; count: number; color?: string };

/** The largest few by count; the rest are added into one row, so the list keeps its length. */
function Shares({ title, rows }: { title: string; rows: Share[] }) {
  const t = useT(pickerMessages);
  const sorted = rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count);
  const rest = sorted.length > SHARES ? sorted.slice(SHARES - 1) : [];
  const shown: Share[] = rest.length ? [...sorted.slice(0, SHARES - 1), { key: "", label: t("sharesRest", { count: rest.length }), count: rest.reduce((n, r) => n + r.count, 0) }] : sorted;
  const top = Math.max(1, ...shown.map((r) => r.count));
  return (
    <section className="min-w-0">
      <h3 className="mb-2 text-xs font-semibold text-fg-muted">{title}</h3>
      <ul className="flex flex-col gap-1.5 text-sm">
        {shown.map((r) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_minmax(3rem,1fr)_4rem] items-center gap-3">
            <span title={r.label} className="truncate text-fg">{r.label}</span>
            <span aria-hidden className="h-2 min-w-0.5 rounded-sm bg-fg-muted/50" style={{ width: `${(100 * r.count) / top}%`, backgroundColor: r.color }} />
            <span className="text-end tabular-nums text-fg-muted">{formatNumber(r.count)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function About({ c }: { c: Catalogue }) {
  const t = useT(pickerMessages);
  const base = useAppBase();
  const volcanoes = useVolcanoes();
  const isMain = c.id === MAIN;
  const external = c.kind === "external";
  const owners = c.members.filter((m) => m.role === "owner").map((m) => m.id);
  const automatic = c.settings.automatic.map((x) => t(`automatic_${x}`));
  const source = c.settings.source;
  return (
    <Card>
      <CardHeader title={t("aboutTitle")} />
      <div className={`flex flex-col gap-[var(--d-gap)] ${PAD}`}>
        {c.description && <p className="whitespace-pre-line break-words text-sm text-fg">{c.description}</p>}
        <p className="text-sm text-fg-muted">{t(isMain ? "mainIsOfficial" : external ? "extNeverMerged" : `kindWhat_${c.kind}`)}</p>
        <KeyValuePairs
          columns={1}
          items={[
            { label: t("catalogueVolcanoes"), value: c.volcanoes.length ? shortList(c.volcanoes.map((id) => volcanoes.data?.find((v) => v.id === id)?.display_name ?? id)) : t("allVolcanoes") },
            ...(source ? [{ label: t("extSourceTitle"), value: [source.agency, source.fdsnws].filter(Boolean).join(" · ") }] : []),
            ...(external || isMain ? [] : [{ label: t("settingsTitle"), value: automatic.join(", ") || t("automaticNone") }]),
            { label: t("ownerLabel"), value: owners.length ? <Link to={`${base}/catalogues/${encodeURIComponent(c.id)}/members`} className="text-link hover:underline">{shortList(owners, 3)}</Link> : "—" },
            { label: t("visibility"), value: t(`visibility_${c.visibility}`) },
            { label: t("catalogueId"), value: <code className="font-mono text-xs">{c.id}</code> },
            ...(c.created_at ? [{ label: t("createdLabel"), value: [formatDateTime(c.created_at, { dateStyle: "medium" }), c.created_by].filter(Boolean).join(" · ") }] : []),
          ]}
        />
      </div>
    </Card>
  );
}
