import type { Change } from "../api/schemas";

/** The same change to several nodes at one time: a gateway going down degrades every station behind it at once. */
export type ChangeGroup = { id: string; change: Change; nodes: string[] };

export function groupChanges(changes: Change[]): ChangeGroup[] {
  const groups = new Map<string, ChangeGroup>();
  for (const c of changes) {
    const key = JSON.stringify([c.at, c.source, c.kind, c.from, c.to, c.summary, c.actor, c.node_id ? "" : c.ref]);
    const g = groups.get(key);
    if (!g) groups.set(key, { id: c.id, change: c, nodes: c.node_id ? [c.node_id] : [] });
    else if (c.node_id && !g.nodes.includes(c.node_id)) g.nodes.push(c.node_id);
  }
  return [...groups.values()];
}
