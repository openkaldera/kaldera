import { useEffect } from "react";
import clsx from "clsx";
import { MountainSnow, RadioTower } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useT } from "@openkaldera/app-sdk";
import { networkDocSchema, type NetworkDocument } from "@openkaldera/registry/schema";
import { apiFetch } from "@openkaldera/sdk";
import { assistantMessages } from "../messages";

export type Mention = { kind: "station" | "volcano"; insert: string; name: string };

const SHOWN = 8;

/** The word after an @ that the caret stands in, and where it starts; null when there is none. */
export function mentionAt(text: string, caret: number): { from: number; word: string } | null {
  const m = /(?:^|[\s(])@([\p{L}\p{N}._-]*)$/u.exec(text.slice(0, caret));
  return m ? { from: caret - m[1]!.length - 1, word: m[1]! } : null;
}

const mentionables = (d: NetworkDocument): Mention[] => [
  ...d.volcanoes.map((v): Mention => ({ kind: "volcano", insert: v.display_name || v.id, name: "" })),
  ...d.sites
    .filter((s) => s.kind === "station" && s.code && !s.planned_only && !s.retired_at)
    .map((s): Mention => ({ kind: "station", insert: s.code, name: s.display_name }))
    .sort((a, b) => a.insert.localeCompare(b.insert)),
];

/** Stations and volcanoes whose code or name holds the word; asked for once an @ is typed. */
export function useMentions(word: string | null): Mention[] {
  const q = useQuery({
    queryKey: ["network"],
    queryFn: () => apiFetch("/api/registry/v1/network", networkDocSchema),
    staleTime: 60_000,
    retry: false,
    enabled: word !== null,
    select: mentionables,
  });
  if (word === null) return [];
  const want = word.toLocaleLowerCase();
  const starts = (m: Mention) => (m.insert.toLocaleLowerCase().startsWith(want) ? 0 : 1);
  return (q.data ?? [])
    .filter((m) => `${m.insert} ${m.name}`.toLocaleLowerCase().includes(want))
    .sort((a, b) => starts(a) - starts(b))
    .slice(0, SHOWN);
}

export function MentionList({ id, items, active, onChoose, onActive }: { id: string; items: Mention[]; active: number; onChoose: (m: Mention) => void; onActive: (i: number) => void }) {
  const t = useT(assistantMessages);
  useEffect(() => {
    void document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [id, active]);
  return (
    <ul id={id} role="listbox" aria-label={t("mentionList")} className="absolute inset-x-0 bottom-full z-20 mb-1 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface p-1 text-start shadow-float">
      {items.map((m, i) => {
        const Icon = m.kind === "volcano" ? MountainSnow : RadioTower;
        return (
          <li
            key={`${m.kind}:${m.insert}`}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => onActive(i)}
            onMouseDown={(e) => {
              e.preventDefault();
              onChoose(m);
            }}
            className={clsx("flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-fg", i === active && "bg-surface-2")}
          >
            <Icon aria-hidden className="size-4 shrink-0 text-fg-muted" />
            <span className="font-medium">{m.insert}</span>
            {m.name && m.name !== m.insert && <span className="min-w-0 truncate text-fg-muted">{m.name}</span>}
          </li>
        );
      })}
    </ul>
  );
}
