import { createContext, useSyncExternalStore } from "react";
import type { ViewBlock } from "./chat/blocks/BlockView";

/** The views a person keeps beside a conversation, by conversation, in memory while the console is open. */
const pins = new Map<string, ViewBlock[]>();
const listeners = new Set<() => void>();
const NONE: ViewBlock[] = [];

export function usePins(conversation: string | null): ViewBlock[] {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => (conversation ? (pins.get(conversation) ?? NONE) : NONE),
    () => NONE,
  );
}

export function setPins(conversation: string, next: ViewBlock[]) {
  if (next.length) pins.set(conversation, next);
  else pins.delete(conversation);
  listeners.forEach((l) => l());
}

export function togglePin(conversation: string, block: ViewBlock) {
  const now = pins.get(conversation) ?? [];
  setPins(conversation, now.some((b) => b.id === block.id) ? now.filter((b) => b.id !== block.id) : [...now, block]);
}

/** Set where there is room for pinned views beside the chat. */
export const PinContext = createContext<{ pinned: ReadonlySet<string>; toggle: (block: ViewBlock) => void } | null>(null);
