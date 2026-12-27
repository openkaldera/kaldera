/** One catalogue as a lane on a time axis shared with the others: what it is, its year in weeks, how much, and what to do. */
import type { MouseEvent, PointerEvent, ReactNode } from "react";
import clsx from "clsx";
import { Link, useNavigate } from "react-router";
import { Download, GitCompare } from "lucide-react";
import { formatDateTime, formatNumber, useT } from "@openkaldera/app-sdk";
import { Badge, buttonClass, shortList } from "@openkaldera/ui";
import { MAIN, type Catalogue, type CatalogueRights, type Volcano } from "../api";
import { pickerMessages } from "../messages";
import { WEEKS, weekSpan, type Activity, type Week } from "./activity";
import { catalogueName } from "./CatalogueSwitcher";
import { writeStored } from "./current";
import { eventsHref, weekHref } from "./links";
import { useAppBase, type Who } from "./useCurrentCatalogue";

/** Shared by the lanes and their axis, so that a week is at the same place in every one. */
const GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 @5xl:grid-cols-[15rem_minmax(0,1fr)_6rem_12rem]";
const WIDE = "col-span-2 @5xl:col-span-1";

export type LaneType = { code: string; name: string; color: string };

/** The week under the pointer, in words. */
export function useWeekText(week: number | null, today: number): string | null {
  const t = useT(pickerMessages);
  if (week === null) return null;
  const day = (ms: number, year = false) => formatDateTime(ms, { timeZone: "UTC", day: "numeric", month: "short", ...(year && { year: "numeric" }) });
  const { from, to } = weekSpan(week, today);
  return t("laneWeek", { from: day(from), to: day(to, true) });
}

export function WeekAxis({ today, className }: { today: number; className?: string }) {
  const months: { week: number; text: string; year: boolean }[] = [];
  for (let w = 1; w < WEEKS - 2; w++) {
    const at = new Date(weekSpan(w, today).to);
    const month = at.getUTCMonth();
    if (month === new Date(weekSpan(w - 1, today).to).getUTCMonth() || month % 2) continue;
    months.push({ week: w, text: formatDateTime(at, { timeZone: "UTC", ...(month === 0 ? { year: "numeric" } : { month: "short" }) }), year: month === 0 });
  }
  return (
    <div aria-hidden className={clsx("relative h-4 text-xs text-fg-muted", className)}>
      {months.map((m) => (
        <span key={m.week} className={clsx("absolute top-0 border-s border-line ps-1 leading-4", m.year && "font-semibold text-fg")} style={{ insetInlineStart: `${(m.week / WEEKS) * 100}%` }}>
          {m.text}
        </span>
      ))}
    </div>
  );
}

export function LaneAxis({ week, today }: { week: number | null; today: number }) {
  const t = useT(pickerMessages);
  const text = useWeekText(week, today);
  return (
    <div className={GRID}>
      <p className={clsx(WIDE, "min-h-4 text-xs tabular-nums", text ? "font-medium text-fg" : "text-fg-muted")}>{text ?? t("laneScale")}</p>
      <WeekAxis today={today} className={WIDE} />
    </div>
  );
}

export function WeekBars({ activity, types, week, onWeek, onOpen, label, className }: {
  activity: Activity;
  types: LaneType[];
  week: number | null;
  onWeek: (week: number | null) => void;
  onOpen: (week: number) => void;
  label: string;
  className: string;
}) {
  const at = (e: PointerEvent<SVGSVGElement> | MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(WEEKS - 1, Math.floor(((e.clientX - r.left) / r.width) * WEEKS)));
  };
  const bar = (w: Week, i: number) => {
    // A single event stays visible beside a swarm.
    const height = Math.max(6, (w.total / activity.peak) * 100);
    let y = 100;
    return types.map((x) => {
      const n = w.types[x.code] ?? 0;
      if (!n) return null;
      const h = (n / w.total) * height;
      y -= h;
      return <rect key={`${i}-${x.code}`} x={i + 0.12} y={y} width={0.76} height={h} fill={x.color} />;
    });
  };
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${WEEKS} 100`}
      preserveAspectRatio="none"
      className={clsx("block w-full touch-pan-y border-b border-control/40", week !== null && activity.weeks[week]!.total > 0 && "cursor-pointer", className)}
      onPointerMove={(e) => onWeek(at(e))}
      onPointerDown={(e) => onWeek(at(e))}
      onPointerLeave={(e) => e.pointerType !== "touch" && onWeek(null)}
      onClick={(e) => {
        // A tap reads the week; only a mouse has read it before it presses.
        if ((e.nativeEvent as globalThis.PointerEvent).pointerType !== "touch" && activity.weeks[at(e)]!.total > 0) onOpen(at(e));
      }}
    >
      {week !== null && <rect x={week} y={0} width={1} height={100} fill="var(--tonal-hover)" />}
      {activity.weeks.map(bar)}
    </svg>
  );
}

export type LaneProps = {
  c: Catalogue;
  activity: Activity | null | undefined;
  types: LaneType[];
  rights: CatalogueRights;
  volcanoes: Volcano[];
  who: Who;
  /** The catalogue the person works in now. */
  current: boolean;
  week: number | null;
  onWeek: (week: number | null) => void;
  today: number;
};

export function CatalogueLane({ c, activity, types, rights, volcanoes, who, current, week, onWeek, today }: LaneProps) {
  const t = useT(pickerMessages);
  const base = useAppBase();
  const navigate = useNavigate();
  const isMain = c.id === MAIN;
  const external = c.kind === "external";
  const name = catalogueName(t, c);
  const page = `${base}/catalogues/${encodeURIComponent(c.id)}`;
  const height = isMain ? "h-28" : "h-11";
  const openWeek = (w: number) => {
    const href = weekHref(base, c.id, activity!, w, today, volcanoes);
    if (!href) return;
    writeStored(who.subject, c.id);
    void navigate(href);
  };
  const facts = [
    external && c.settings.source?.agency,
    c.volcanoes.length === 0 ? t("allVolcanoes") : shortList(c.volcanoes.map((id) => volcanoes.find((v) => v.id === id)?.display_name ?? id), 3),
    !isMain && t("memberCount", { count: c.members.length }),
  ].filter(Boolean);
  const shown = activity ? (week === null ? activity.total : activity.weeks[week]!.total) : null;

  let chart: ReactNode;
  if (activity === undefined) chart = <div role="status" aria-label={t("loading")} className={clsx("animate-pulse rounded-md bg-surface-2 motion-reduce:animate-none", height)} />;
  else if (activity === null || activity.total === 0) chart = <p className={clsx("flex items-center text-xs text-fg-muted", !isMain && "min-h-11")}>{t(activity === null ? "eventCountUnknown" : "laneEmpty")}</p>;
  else chart = <WeekBars className={height} activity={activity} types={types} week={week} onWeek={onWeek} onOpen={openWeek} label={t("laneChart", { name, total: activity.total, peak: activity.peak })} />;

  return (
    <div className={GRID}>
      <div className="min-w-0 @5xl:self-start">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {isMain ? (
            <h2 className="type-heading text-fg">
              <Link to={page} className="hover:underline">{name}</Link>
            </h2>
          ) : (
            <Link to={page} className="min-w-0 break-words text-sm font-semibold text-fg hover:underline">{name}</Link>
          )}
          {current && <Badge tone="info">{t("workingHere")}</Badge>}
        </div>
        <p className="mt-0.5 text-xs text-fg-muted">{facts.join(" · ")}</p>
        {(isMain || c.description) && <p title={c.description || undefined} className={clsx("mt-1 text-xs text-fg-muted", !isMain && "line-clamp-2")}>{c.description || t("mainWhat")}</p>}
        {rights.role && <p className="mt-1 text-xs font-medium text-fg">{t("yourRole", { role: t(`role_${rights.role}`) })}</p>}
      </div>
      <div className={clsx(WIDE, "order-3 min-w-0 @5xl:order-none")}>{chart}</div>
      <div className="order-2 self-start text-end @5xl:order-none @5xl:self-center">
        <p className={clsx("type-figure text-fg", isMain ? "text-3xl" : "text-xl")}>{shown === null ? "–" : formatNumber(shown)}</p>
        <p className="text-xs text-fg-muted">{week === null ? t("laneYear") : t("laneInWeek")}</p>
        {activity?.last && <p className="text-xs text-fg-muted">{t("laneLast", { day: formatDateTime(activity.last.day, { timeZone: activity.last.timezone, day: "numeric", month: "short" }) })}</p>}
      </div>
      <div className={clsx(WIDE, "order-4 flex flex-wrap items-center gap-1.5 @5xl:order-none @5xl:justify-end")}>
        {!isMain && !c.archived_at && (
          <Link to={`${page}/${external ? "match" : "compare"}`} title={t("compareWithMain")} aria-label={`${t("compareWithMain")}: ${name}`} className={buttonClass("ghost", "sm", true)}>
            <GitCompare aria-hidden className="size-4" />
          </Link>
        )}
        {external && rights.review && (
          <Link to={`${page}/import`} title={t("extImportAction")} aria-label={`${t("extImportAction")}: ${name}`} className={buttonClass("ghost", "sm", true)}>
            <Download aria-hidden className="size-4" />
          </Link>
        )}
        {rights.read && !c.archived_at && (
          <Link to={eventsHref(base, c.id)} onClick={() => writeStored(who.subject, c.id)} className={buttonClass("secondary", "sm")}>
            {t(current || external || !rights.pick ? "openEvents" : "workHere")}
            <span className="sr-only">: {name}</span>
          </Link>
        )}
      </div>
    </div>
  );
}
