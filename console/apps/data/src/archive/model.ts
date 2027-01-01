import { dayStart } from "@openkaldera/app-sdk";
import type { Availability, StreamInfo } from "@openkaldera/sdk";

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const MAX_STATIONS = 10;
/** The longest period the archive answers for, and the longest one file may hold. */
export const MAX_DAYS = 366;
export const MAX_FILE_DAYS = 31;

/** A stretch of data, in milliseconds since the epoch. */
export type Span = { start: number; end: number };

export type ArchiveRow = {
  stream: StreamInfo;
  /** NET.STA.LOC.CHA */
  name: string;
  spans: Span[];
  /** The part of the period that has data, 0 to 1. */
  covered: number;
  /** Breaks between stretches of data. */
  gaps: number;
};

type Codes = Pick<StreamInfo, "network" | "station" | "location" | "channel">;
export const streamName = (s: Codes) => [s.network, s.station, s.location, s.channel].join(".");

/** The streams the archive holds as samples. */
export const archived = (s: StreamInfo) => s.kind === "waveform" || s.kind === "scalar";

/** The spans inside [from, to), in order, with overlapping ones joined. */
export function clipSpans(spans: Span[], from: number, to: number): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const start = Math.max(s.start, from);
    const end = Math.min(s.end, to);
    if (!(end > start)) continue;
    const last = out[out.length - 1];
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else out.push({ start, end });
  }
  return out;
}

export function archiveRows(streams: StreamInfo[], found: Availability[], from: number, to: number): ArchiveRow[] {
  const by = new Map(found.map((a) => [streamName(a), a.timespans]));
  return streams
    .map((stream) => {
      const name = streamName(stream);
      const spans = clipSpans((by.get(name) ?? []).map(([a, b]) => ({ start: Date.parse(a), end: Date.parse(b) })), from, to);
      const held = spans.reduce((n, s) => n + s.end - s.start, 0);
      return { stream, name, spans, covered: to > from ? Math.min(1, held / (to - from)) : 0, gaps: Math.max(0, spans.length - 1) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The missing stretches as fractions of the period, for drawing. Each is at least `min` wide, so that a short gap in a
 * long period still shows.
 */
export function gapMarks(spans: Span[], from: number, to: number, min = 1 / 400): Span[] {
  const at = (t: number) => (t - from) / (to - from);
  const out: Span[] = [];
  const add = (a: number, b: number) => {
    if (!(b > a)) return;
    const spare = Math.max(0, min - (b - a)) / 2;
    const start = Math.max(0, a - spare);
    const end = Math.min(1, b + spare);
    const last = out[out.length - 1];
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else out.push({ start, end });
  };
  let held = from;
  for (const s of spans) {
    add(at(held), at(s.start));
    held = s.end;
  }
  // The newest minutes of a period that ends now are still on their way, which is not a gap.
  if (spans.length === 0 || to - held > Math.max(10 * 60_000, (to - from) * min)) add(at(held), 1);
  return out;
}

export type RangeProblem = "order" | "long" | null;
export function rangeProblem(from: number, to: number): RangeProblem {
  if (!(to > from)) return "order";
  return to - from > MAX_DAYS * DAY ? "long" : null;
}

export const fitsOneFile = (from: number, to: number) => to - from <= MAX_FILE_DAYS * DAY;

/** What the preview draws: the whole period up to a day, else the day (in the zone) that holds the moment. */
export function previewWindow(at: number, from: number, to: number, zone: string): Span {
  if (to - from <= DAY) return { start: from, end: to };
  return { start: Math.max(from, dayStart(at, 0, zone)), end: Math.min(to, dayStart(at, 1, zone)) };
}

/**
 * The stretches to draw as data. A stream that is mostly there gives way to its gaps, and a mostly empty one keeps its
 * data at least `min` wide, so that whichever is rare still shows.
 */
export function dataMarks(spans: Span[], from: number, to: number, min = 1 / 400): Span[] {
  const held = spans.reduce((n, s) => n + s.end - s.start, 0);
  const out: Span[] = [];
  if (held < (to - from) / 2) {
    for (const s of spans) {
      const a = (s.start - from) / (to - from);
      const b = (s.end - from) / (to - from);
      const start = Math.max(0, Math.min(1 - min, a - Math.max(0, min - (b - a)) / 2));
      const end = Math.min(1, Math.max(b, start + min));
      const last = out[out.length - 1];
      if (last && start <= last.end) last.end = Math.max(last.end, end);
      else out.push({ start, end });
    }
    return out;
  }
  const edges = [0, ...gapMarks(spans, from, to, min).flatMap((g) => [g.start, g.end]), 1];
  for (let i = 0; i < edges.length; i += 2) if (edges[i + 1]! > edges[i]!) out.push({ start: edges[i]!, end: edges[i + 1]! });
  return out;
}

/** The station to open with: the one sampled fastest, which is a seismometer rather than a status channel. */
export function firstStation(streams: StreamInfo[]): string | undefined {
  return [...streams].sort((a, b) => b.sample_rate - a.sample_rate || a.station.localeCompare(b.station))[0]?.station;
}

/** Names for the command: a station whose every stream is picked goes by its own name. */
export function commandNames(picked: StreamInfo[], all: StreamInfo[]): string[] {
  const sids = new Set(picked.map((s) => s.sid));
  const whole = (station: string) => all.every((s) => s.station !== station || sids.has(s.sid));
  return [...new Set(picked.map((s) => (whole(s.station) ? s.station : streamName(s))))];
}

/** The command that downloads the same data as daily files, for periods too long for the browser. */
export function cliCommand(names: string[], from: number, to: number, format: string): string {
  const utc = (t: number) => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");
  return `kaldera waveforms download ${names.join(" ")} --from ${utc(from)} --to ${utc(to)} --format ${format}`;
}
