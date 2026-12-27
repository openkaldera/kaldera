import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useThemeTick } from "@openkaldera/ui";
import { Stage, type StageEvents, type StageOptions, type StageText, type StageTheme } from "./Stage";

/** A colour of the page's theme, as three.js can read it. */
export const themeColor = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const themeNow = (station: string): StageTheme => ({
  surface: themeColor("--c-surface", "#ffffff"),
  fg: themeColor("--c-fg", "#16191f"),
  muted: themeColor("--c-fg-muted", "#555e6b"),
  line: themeColor("--c-line", "#dde1e7"),
  accent: themeColor("--c-accent", "#0b5cad"),
  station: themeColor(station, "#0b5cad"),
});

/**
 * A stage on a canvas: made and freed with it, sized to `frame` and coloured by the theme. `broken` says that the
 * browser has no WebGL ("none") or stopped it ("lost"); the canvas needs `attempt` as its key, so that `retry` gets a new one.
 */
export function useStage(text: StageText, events: StageEvents, { stationColor = "--c-accent", ...options }: StageOptions & { stationColor?: string } = {}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [broken, setBroken] = useState<"none" | "lost" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const themeTick = useThemeTick();
  const latest = useRef(events);
  latest.current = events;
  const { north, summitLevel, km } = text;
  const { heights, wheelNeedsKey } = options;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let s: Stage;
    try {
      s = new Stage(
        el,
        themeNow(stationColor),
        { north, summitLevel, km },
        {
          hover: (key, x, y) => latest.current.hover(key, x, y),
          select: (key) => latest.current.select(key),
          lost: () => {
            setBroken("lost");
            latest.current.lost();
          },
        },
        { heights, wheelNeedsKey },
      );
    } catch {
      setBroken("none");
      return;
    }
    setStage(s);
    return () => {
      s.dispose();
      setStage(null);
    };
  }, [attempt, north, summitLevel, km, stationColor, heights, wheelNeedsKey]);

  useLayoutEffect(() => {
    const el = frame.current;
    if (!stage || !el) return;
    const fit = () => stage.resize(el.clientWidth, el.clientHeight);
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stage]);

  const drawnTheme = useRef(themeTick);
  useEffect(() => {
    if (!stage || drawnTheme.current === themeTick) return;
    drawnTheme.current = themeTick;
    stage.setTheme(themeNow(stationColor));
  }, [stage, themeTick, stationColor]);

  const retry = useCallback(() => {
    setBroken(null);
    setAttempt((n) => n + 1);
  }, []);

  const onKeyDown = (e: KeyboardEvent, more: Record<string, () => void> = {}) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !stage) return;
    const act: Record<string, () => void> = {
      ArrowLeft: () => stage.orbit(-6, 0),
      ArrowRight: () => stage.orbit(6, 0),
      ArrowUp: () => stage.orbit(0, 6),
      ArrowDown: () => stage.orbit(0, -6),
      "+": () => stage.zoom(0.85),
      "=": () => stage.zoom(0.85),
      "-": () => stage.zoom(1 / 0.85),
      "0": () => stage.view("perspective"),
      Home: () => stage.view("perspective"),
      ...more,
    };
    const fn = act[e.key];
    if (!fn) return;
    e.preventDefault();
    e.stopPropagation();
    fn();
  };

  return { canvas, frame, stage, broken, attempt, retry, onKeyDown, themeTick };
}
