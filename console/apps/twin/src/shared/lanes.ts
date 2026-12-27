import type { Condition, Timeline } from "../api/schemas";
import { charCondition } from "../model/asof";

export type Run = { from: number; to: number; condition: Exclude<Condition, "ok"> };

const WEIGHT: Record<Run["condition"], number> = { down: 4, degraded: 2, unknown: 1, planned: 1 };

/** The stretches of a node's timeline in which it was not healthy. */
export function troubleRuns(tl: Timeline, id: string): Run[] {
  const row = tl.nodes[id] ?? "";
  const end = (i: number) => Date.parse(tl.times[i]!) + tl.step_s * 1000;
  const out: Run[] = [];
  for (let i = 0; i < row.length; ) {
    let j = i;
    while (j + 1 < row.length && row[j + 1] === row[i]) j++;
    const condition = charCondition(row[i]);
    if (condition !== "ok") out.push({ from: Date.parse(tl.times[i]!), to: end(j), condition });
    i = j + 1;
  }
  return out;
}

/** How much trouble the runs add up to, an outage counting more than a degradation: for putting the worst first. */
export const troubleOf = (runs: Run[]) => runs.reduce((sum, r) => sum + (r.to - r.from) * WEIGHT[r.condition], 0);
