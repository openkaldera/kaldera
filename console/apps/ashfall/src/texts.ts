import { formatDateTime, formatNumber, formatRelative, formatSeconds } from "@openkaldera/app-sdk";
import type { LonLat } from "@openkaldera/ui";
import type { Run, Volcano } from "./api";
import type { AT } from "./messages";
import { TONNES } from "./model";

const significant = (v: number, digits = 2) => formatNumber(Number(v.toPrecision(digits)), { maximumFractionDigits: 6 });
export const whole = (v: number) => formatNumber(v, { maximumFractionDigits: 0 });
const span = (a: string, b: string) => (a === b ? a : `${a}–${b}`);

export const when = (at: string | number, zone: string) => formatDateTime(at, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone });
export const loadText = (kgm2: number) => (kgm2 < 0.1 ? `<${formatNumber(0.1)}` : significant(kgm2));
export const levelText = (t: AT, kgm2: number) => t("level", { load: formatNumber(kgm2) });
export const columnText = ([a, b]: [number, number]) => `${span(whole(a), whole(b))} m`;
export const durationText = (t: AT, [a, b]: [number, number]) => t("hours", { n: span(formatNumber(a), formatNumber(b)) });
export const massText = (t: AT, [a, b]: [number, number]) => t("tonnes", { n: span(significant(a / TONNES), significant(b / TONNES)) });
export const arrivalText = (minutes: number) => formatSeconds(Math.max(5, Math.round(minutes / 5) * 5) * 60);

const DIRS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export const awayText = (t: AT, km: number, deg: number) => t("away", { km: whole(km), dir: t(`dir_${DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!}`) });

/** Distance and direction of a position from the summit, over the few tens of kilometres a forecast covers. */
export function fromSummit(vent: LonLat, p: LonLat): { km: number; deg: number } {
  const x = (p.lon - vent.lon) * 111.32 * Math.cos((vent.lat * Math.PI) / 180);
  const y = (p.lat - vent.lat) * 110.574;
  return { km: Math.hypot(x, y), deg: (Math.atan2(x, y) * 180) / Math.PI };
}

export const validationText = (t: AT, v: Volcano, zone: string) =>
  v.validation.validated ? t("validated", { who: v.validation.by, when: v.validation.at ? formatDateTime(v.validation.at, { dateStyle: "medium", timeZone: zone }) : "—" }) : t("notValidated");

/** What a result rests on, carried by every map and file it leaves the page in. */
export function basis(t: AT, run: Run, v: Volcano, zone: string, mass: [number, number] | null): string[] {
  const e = run.eruption;
  return [
    `${t("guidance")}. ${validationText(t, v, zone)}`,
    [
      run.window_h ? t("startWithin", { from: when(run.start, zone), to: when(Date.parse(run.start) + run.window_h * 3_600_000, zone) }) : t("startAt", { time: when(run.start, zone) }),
      t("basisColumn", { column: columnText(e.column_m) }),
      durationText(t, e.duration_h),
      mass && (e.mass_kg ? massText(t, mass) : t("basisEstimated", { mass: massText(t, mass) })),
      windText(t, run, zone),
    ].filter(Boolean).join(" · "),
  ];
}

export function windText(t: AT, run: Run, zone: string): string {
  const { fetched_at, source } = run.wind;
  const text = fetched_at ? t("windFetched", { time: when(fetched_at, zone), age: formatRelative(fetched_at, Date.parse(run.created_at)) }) : t("windNone");
  return source === "simulated" ? `${text}, ${t("simulatedWind")}` : text;
}
