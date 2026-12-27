import { formatDateTime, formatNumber, formatRelative, useT } from "@openkaldera/app-sdk";
import { aviationMessages } from "./messages";

export const useAT = () => useT(aviationMessages);
export type AT = ReturnType<typeof useAT>;

export const fmt = {
  dateTime: (iso: string | number) => formatDateTime(iso, { dateStyle: "medium", timeStyle: "short" }),
  date: (iso: string | number) => formatDateTime(iso, { dateStyle: "medium" }),
  /** For a time axis: the clock on short spans, the year on long ones. */
  tick: (ms: number, span: number) => formatDateTime(ms, span <= 3 * 86_400_000 ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : span > 400 * 86_400_000 ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" }),
  utc: (iso: string | number) => formatDateTime(iso, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }),
  ago: (iso: string | number) => formatRelative(iso),
  num: (n: number) => formatNumber(n),
};
