import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useT } from "@openkaldera/i18n";
import { ConfirmDialog } from "@openkaldera/ui";
import { sdkMessages } from "./messages";

type Reach = "view" | "page";
const unsaved = new Map<symbol, Reach>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));

/**
 * Registers unsaved work while `dirty`, so the console asks before it is lost. A draft of reach "page" outlives a
 * change of view on its page (another volcano): only leaving the page loses it.
 */
export function useUnsaved(dirty: boolean, reach: Reach = "view"): void {
  useEffect(() => {
    if (!dirty) return;
    const id = Symbol("unsaved");
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    unsaved.set(id, reach);
    emit();
    window.addEventListener("beforeunload", warn);
    return () => {
      unsaved.delete(id);
      emit();
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, reach]);
}

/** Whether leaving the view, or the whole page, would lose something. */
export const hasUnsaved = (leaving: Reach): boolean => (leaving === "page" ? unsaved.size > 0 : [...unsaved.values()].includes("view"));

export function useHasUnsaved(leaving: Reach): boolean {
  const get = () => hasUnsaved(leaving);
  return useSyncExternalStore(subscribe, get, get);
}

export function LeaveDialog({ open, onLeave, onStay }: { open: boolean; onLeave: () => void; onStay: () => void }) {
  const t = useT(sdkMessages);
  return <ConfirmDialog open={open} title={t("leaveTitle")} description={t("leaveBody")} confirmLabel={t("settingsReset")} cancelLabel={t("leaveStay")} onConfirm={onLeave} onCancel={onStay} />;
}

/** `ask(then)` runs `then` at once, or after the person agrees to lose what is unsaved. Render `dialog`. */
export function useAskToLeave(): { ask: (then: () => void, leaving?: Reach) => void; dialog: ReactNode } {
  const [then, setThen] = useState<(() => void) | null>(null);
  const ask = useCallback((next: () => void, leaving: Reach = "view") => (hasUnsaved(leaving) ? setThen(() => next) : next()), []);
  const dialog = <LeaveDialog open={!!then} onStay={() => setThen(null)} onLeave={() => { setThen(null); then?.(); }} />;
  return { ask, dialog };
}
