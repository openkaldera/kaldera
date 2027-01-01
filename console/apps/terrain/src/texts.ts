import { formatDateTime, formatNumber } from "@openkaldera/app-sdk";
import type { Flow, Summary, Volcano } from "./api";
import type { TT } from "./messages";
import { MILLION } from "./model";

export const whole = (v: number) => formatNumber(v, { maximumFractionDigits: 0 });
export const one = (v: number) => formatNumber(v, { maximumFractionDigits: 1 });
const significant = (v: number, digits = 2) => formatNumber(Number(v.toPrecision(digits)), { maximumFractionDigits: 6 });
const span = (a: string, b: string) => (a === b ? a : `${a}–${b}`);

export const when = (at: string | number, zone: string) => formatDateTime(at, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone });
export const day = (at: string, zone: string) => formatDateTime(at, { dateStyle: "medium", timeZone: zone });

/** A volume people can say: in millions from a tenth of a million. */
export const volumeText = (t: TT, m3: number) => (Math.abs(m3) >= MILLION / 10 ? t("millionM3", { n: significant(m3 / MILLION, 3) }) : `${significant(m3, 3)} m³`);
export const volumesText = (t: TT, [a, b]: [number, number]) => t("millionM3", { n: span(significant(a / MILLION), significant(b / MILLION)) });
/** Digits beyond the size of the error say nothing, so both are rounded to it. */
export function withError(t: TT, v: number, pm: number): string {
  const step = 10 ** Math.floor(Math.log10(Math.max(pm, 1)));
  const [a, b] = [Math.round(v / step) * step, Math.ceil(pm / step) * step];
  return Math.abs(a) >= MILLION / 10 ? t("millionM3", { n: `${formatNumber(a / MILLION, { maximumFractionDigits: 3 })} ± ${formatNumber(b / MILLION, { maximumFractionDigits: 3 })}` }) : `${whole(a)} ± ${whole(b)} m³`;
}

export const kmText = (m: number) => `${one(m / 1000)} km`;
export const kmSpan = ([a, b]: readonly [number, number]) => `${span(one(a), one(b))} km`;
export const minutesText = (t: TT, [a, b]: [number, number]) => t("minutes", { n: span(whole(Math.max(1, Math.floor(a))), whole(Math.max(1, Math.ceil(b)))) });

const DIRS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export const directionText = (t: TT, deg: number) => t(`dir_${DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!}`);

export function startText(t: TT, f: Flow, rivers: ReadonlyMap<string, string>): string {
  const s = f.start;
  if (s.type === "river") return t("startsInRiver", { km: one(s.distance_km), river: s.name ?? rivers.get(s.river) ?? s.river });
  return s.spread_deg >= 180 ? t("startsAnySide", { m: whole(s.distance_m) }) : t("startsSector", { m: whole(s.distance_m), dir: directionText(t, s.azimuth_deg), deg: whole(s.azimuth_deg), spread: whole(s.spread_deg) });
}

export const groundText = (t: TT, g: Summary["ground"]) => t(g.source === "map" ? "groundMap" : "groundTiles", { title: g.title || t("untitled"), step: whole(g.step_m) });

export const validationText = (t: TT, v: Volcano, zone: string) => (v.validation.validated ? t("validated", { who: v.validation.by, when: v.validation.at ? day(v.validation.at, zone) : "—" }) : t("notValidated"));
