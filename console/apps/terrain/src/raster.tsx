import { useEffect, useMemo, useState } from "react";
import { CHANCE_NARROW_FILL } from "@openkaldera/registry";
import { useThemeTick, type LonLat } from "@openkaldera/ui";
import type { Area } from "./model";

type Rgba = [number, number, number, number];

function context(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return typeof c.getContext === "function" ? c.getContext("2d", { willReadFrequently: true }) : null;
}

/** The theme's chance colours as numbers, for drawing into a picture. */
export function useChanceColours(): Rgba[] {
  const tick = useThemeTick();
  return useMemo(() => {
    void tick;
    const ctx = context(CHANCE_NARROW_FILL.length, 1);
    if (!ctx) return [];
    const probe = document.body.appendChild(document.createElement("span"));
    CHANCE_NARROW_FILL.forEach((css, i) => {
      probe.style.color = css;
      ctx.fillStyle = getComputedStyle(probe).color;
      ctx.fillRect(i, 0, 1, 1);
    });
    probe.remove();
    const d = ctx.getImageData(0, 0, CHANCE_NARROW_FILL.length, 1).data;
    return CHANCE_NARROW_FILL.map((_, i): Rgba => [d[4 * i]!, d[4 * i + 1]!, d[4 * i + 2]!, 255]);
  }, [tick]);
}

/** Cells given from the south-west as a picture; a null cell stays clear. */
export function useRaster(cols: number, rows: number, pixel: (i: number) => Rgba | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const ctx = cols && rows ? context(cols, rows) : null;
    if (!ctx) return setUrl(null);
    const img = ctx.createImageData(cols, rows);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const at = pixel(r * cols + c);
        if (at) img.data.set(at, ((rows - 1 - r) * cols + c) * 4);
      }
    ctx.putImageData(img, 0, 0);
    setUrl(ctx.canvas.toDataURL());
  }, [cols, rows, pixel]);
  return url;
}

export function Picture({ url, area, project }: { url: string | null; area: Area; project: (p: LonLat) => { x: number; y: number } }) {
  if (!url) return null;
  const nw = project({ lon: area.west, lat: area.north });
  const se = project({ lon: area.east, lat: area.south });
  return <image aria-hidden href={url} x={nw.x} y={nw.y} width={se.x - nw.x} height={se.y - nw.y} preserveAspectRatio="none" style={{ imageRendering: "pixelated" }} />;
}

type Rgb = [number, number, number];
type ChangeColour = (v: number, limit: number) => Rgb;

const LIGHT: Record<"fall" | "level" | "rise", Rgb> = { fall: [33, 102, 172], level: [236, 236, 236], rise: [178, 24, 43] };
const DARK: typeof LIGHT = { fall: [92, 158, 230], level: [48, 52, 60], rise: [232, 92, 92] };

/** Blue where the ground fell, red where it rose, close to the page's own colour where it stayed. */
export function useChangeColour(): ChangeColour {
  const tick = useThemeTick();
  return useMemo(() => {
    void tick;
    const c = document.documentElement.classList.contains("dark") ? DARK : LIGHT;
    return (v, limit) => {
      const f = Math.min(1, Math.abs(v) / limit);
      const to = v < 0 ? c.fall : c.rise;
      return c.level.map((from, i) => Math.round(from + (to[i]! - from) * f)) as Rgb;
    };
  }, [tick]);
}

/** Grey relief lit from the north-west. */
export function shade(z: Float32Array, cols: number, rows: number, step: number): (i: number) => Rgba | null {
  return (i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    if (Number.isNaN(z[i]!)) return null;
    const at = (x: number, y: number) => {
      const v = z[Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x))]!;
      return Number.isNaN(v) ? z[i]! : v;
    };
    const e = (at(c + 1, r) - at(c - 1, r)) / (2 * step);
    const n = (at(c, r + 1) - at(c, r - 1)) / (2 * step);
    const light = (e * 0.5 - n * 0.5 + 0.7071) / Math.hypot(e, n, 1);
    const g = Math.round(60 + 185 * Math.max(0, Math.min(1, light)));
    return [g, g, g, 255];
  };
}
