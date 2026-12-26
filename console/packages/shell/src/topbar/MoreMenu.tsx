import { useId, useState, useSyncExternalStore, type Ref } from "react";
import { clsx } from "clsx";
import { CircleHelp, Clock, Ellipsis, Sparkles } from "lucide-react";
import { useT } from "@openkaldera/i18n";
import type { VolcanoContext } from "../frame/useVolcanoContext";
import { shellMessages } from "../messages";
import { chromeIcon, menuItem, menuPanel, useDismiss, useMenuKeys } from "./menu";
import { VolcanoPicker } from "./VolcanoPicker";
import { ZoneItems } from "./ZoneMenu";

const PHONE = "(max-width: 639px)";
const subscribe = (onChange: () => void) => {
  const m = window.matchMedia?.(PHONE);
  m?.addEventListener?.("change", onChange);
  return () => m?.removeEventListener?.("change", onChange);
};

/** Whether the bar has room for icons only. */
export const usePhone = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia?.(PHONE).matches ?? false);

const give = (ref: Ref<HTMLButtonElement> | undefined, el: HTMLButtonElement | null) => {
  if (typeof ref === "function") ref(el);
  else if (ref) ref.current = el;
};

/** On phones, the bar's controls that need no attention by themselves. It stands in for their buttons when a panel gives the focus back. */
export function MoreMenu({ volcano, assistant, onHelp, helpButtonRef }: { volcano?: VolcanoContext; assistant?: { onToggle: () => void; buttonRef: Ref<HTMLButtonElement> }; onHelp: () => void; helpButtonRef?: Ref<HTMLButtonElement> }) {
  const t = useT(shellMessages);
  const [open, setOpen] = useState(false);
  const zoneHeading = useId();
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const { menu, onKeyDown } = useMenuKeys(open);
  const run = (act: () => void) => () => {
    close();
    act();
  };
  return (
    <div className="relative" ref={ref}>
      <button
        ref={(el) => {
          give(assistant?.buttonRef, el);
          give(helpButtonRef, el);
        }}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("more")}
        onClick={() => setOpen((o) => !o)}
        className={clsx(chromeIcon, open && "bg-chrome-hover text-chrome-fg")}
      >
        <Ellipsis aria-hidden className="size-5" />
      </button>
      {open && (
        <div className={clsx(menuPanel, "w-72 max-sm:fixed max-sm:end-2 max-sm:top-12")}>
          {volcano && (
            <div className="mb-1.5 border-b border-line pb-1.5 min-[360px]:hidden">
              <VolcanoPicker
                {...volcano}
                choose={(id) => {
                  close();
                  volcano.choose(id);
                }}
                inPage
              />
            </div>
          )}
          <div ref={menu} role="menu" aria-label={t("more")} onKeyDown={onKeyDown}>
            {assistant && (
              <button type="button" role="menuitem" tabIndex={-1} onClick={run(assistant.onToggle)} className={clsx(menuItem, "min-h-11")}>
                <Sparkles aria-hidden className="size-4 text-fg-muted" />
                {t("assistant")}
              </button>
            )}
            <button type="button" role="menuitem" tabIndex={-1} onClick={run(onHelp)} className={clsx(menuItem, "min-h-11")}>
              <CircleHelp aria-hidden className="size-4 text-fg-muted" />
              {t("help")}
            </button>
            <div role="group" aria-labelledby={zoneHeading} className="mt-1.5 border-t border-line pt-1.5">
              <div id={zoneHeading} className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-fg-muted">
                <Clock aria-hidden className="size-4" />
                {t("timeZone")}
              </div>
              <ZoneItems
                onChosen={() => {
                  close();
                  ref.current?.querySelector<HTMLElement>("button[aria-haspopup]")?.focus();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
