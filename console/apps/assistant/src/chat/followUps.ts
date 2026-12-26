import type { Segment } from "../live";

export type FollowUp = "followSimilar" | "followCompare" | "followMap" | "followStations" | "followLog";

/** Questions that fit what an answer showed, most specific first. */
export function followUps(segments: Segment[]): FollowUp[] {
  const kinds = new Set(segments.map((s) => (s.kind === "block" ? s.block.kind : "text")));
  if (segments.length === 0) return [];
  const out: FollowUp[] = [];
  if (kinds.has("classification")) out.push("followSimilar");
  if (kinds.has("chart")) out.push("followCompare");
  if (kinds.has("event_list") && !kinds.has("map")) out.push("followMap");
  if (kinds.has("map")) out.push("followStations");
  if (out.length === 0) out.push("followCompare");
  return kinds.has("draft") ? out.slice(0, 2) : [...out.slice(0, 2), "followLog"];
}

/** An answer as text to paste elsewhere, with its sources numbered and linked. */
export function answerText(segments: Segment[], citations: { handle: string; label: string; href: string }[], sources: string, origin: string): string {
  const n = new Map(citations.map((c, i) => [c.handle, i + 1]));
  const text = segments
    .map((s) => (s.kind === "text" ? s.text : s.block.kind === "text" ? s.block.text : ""))
    .filter(Boolean)
    .join("\n\n")
    .replace(/\s?\[(c\d+)\]/g, (_, h: string) => (n.has(h) ? ` [${n.get(h)}]` : ""));
  if (citations.length === 0) return text;
  return `${text}\n\n${sources}:\n${citations.map((c, i) => `[${i + 1}] ${c.label}: ${new URL(c.href, origin).href}`).join("\n")}`;
}
