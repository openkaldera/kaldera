import { useEffect, useRef, useState } from "react";
import { formatDateTime, intlTag, wallTime } from "@openkaldera/i18n";

/** Plot insets shared by the spectrogram and the trends, so their time axes line up. */
export const PLOT_LEFT = 64;
export const PLOT_RIGHT = 12;

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (w > 0) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** Changes whenever the theme does, so canvases redraw with the new tokens. */
export function useThemeTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const mo = new MutationObserver(() => setTick((n) => n + 1));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => mo.disconnect();
  }, []);
  return tick;
}

export function token(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export function fmtTime(sec: number, withDate = true): string {
  return formatDateTime(sec * 1000, { ...(withDate ? { year: "numeric", month: "short", day: "2-digit" } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** A tick label: the date at midnight steps, the time otherwise (with the date when the range spans days). */
export function tickText(sec: number, step: number, span: number): string {
  const day = () => formatDateTime(sec * 1000, { month: "short", day: "2-digit" });
  if (step >= 86400 || (span > 86400 && wallTime(sec * 1000).slice(11, 19) === "00:00:00")) return day();
  return formatDateTime(sec * 1000, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export function compactNumber(v: number): string {
  const tag = intlTag();
  return new Intl.NumberFormat(tag === "en-GB" ? "en-US" : tag, { notation: "compact", maximumFractionDigits: 1 }).format(v);
}

/** Something that happened at the volcano, drawn on every chart of the page at the same time. */
export type ChartEvent = { at: number; label: string };

/** The room above the plot for the names of events. */
export const EVENT_H = 18;

/** A line through the plot with its name above it, on whichever side has room. `px` is the canvas pixels in one CSS pixel. */
export function drawEvent(ctx: CanvasRenderingContext2D, label: string, x: number, box: { left: number; top: number; width: number; height: number }, px: number, colours: { line: string; ground: string }): void {
  ctx.save();
  ctx.fillStyle = colours.ground;
  ctx.fillRect(x - 2 * px, box.top - EVENT_H * px, 4 * px, box.height + EVENT_H * px);
  ctx.fillStyle = colours.line;
  ctx.fillRect(x - px, box.top - EVENT_H * px, 2 * px, box.height + EVENT_H * px);
  ctx.font = `600 ${12 * px}px Inter Variable, system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const w = ctx.measureText(label).width + 6 * px;
  const at = x + w > box.left + box.width ? x - w : x + 6 * px;
  if (at >= box.left) ctx.fillText(label, at, box.top - (EVENT_H / 2) * px);
  ctx.restore();
}
