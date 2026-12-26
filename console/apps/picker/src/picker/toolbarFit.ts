export type FitItem = { id: string; width: number; rank?: number; end?: boolean; /** Has a place in the More panel. */ listed: boolean };

/** Which tools leave a toolbar so that the rest, and the More button if one is needed, fit in `room` pixels. */
export function toolsToHide(items: FitItem[], { room, gap, more }: { room: number; gap: number; more: number }): string[] {
  const hidden = new Set<string>();
  const needed = () => {
    const shown = items.filter((x) => !hidden.has(x.id));
    const button = items.some((x) => hidden.has(x.id) && x.listed) ? more : 0;
    return shown.reduce((sum, x) => sum + x.width + (x.end ? 0 : gap), button);
  };
  const leaving = items.filter((x) => x.rank !== undefined).sort((a, b) => a.rank! - b.rank!);
  for (const x of leaving) {
    if (needed() <= room) break;
    hidden.add(x.id);
  }
  return items.filter((x) => hidden.has(x.id)).map((x) => x.id);
}
