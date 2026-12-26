import { useState } from "react";
import { clsx } from "clsx";
import { Check, Clock } from "lucide-react";
import { setZoneChoice, useDisplayZone, useT, useZoneChoice, ZONE_CHOICES, zoneName, zoneOf } from "@openkaldera/i18n";
import { shellMessages } from "../messages";
import { chromeButton, menuItem, menuPanel, useDismiss, useMenuKeys } from "./menu";

/** The three zones to show times in, as the items of a menu. */
export function ZoneItems({ onChosen }: { onChosen: () => void }) {
  const t = useT(shellMessages);
  const chosen = useZoneChoice();
  return ZONE_CHOICES.map((c) => (
    <button
      key={c}
      type="button"
      role="menuitemradio"
      tabIndex={-1}
      aria-checked={chosen === c}
      onClick={() => {
        setZoneChoice(c);
        onChosen();
      }}
      className={clsx(menuItem, "justify-between max-sm:min-h-11")}
    >
      <span className="min-w-0 truncate">{t(`zone_${c}`)}</span>{" "}
      <span className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted">
        {c !== "utc" && zoneName(zoneOf(c))}
        <Check aria-hidden className={clsx("size-4 text-accent", chosen !== c && "invisible")} />
      </span>
    </button>
  ));
}

/** Which zone the page's times are in, and a menu to change it. On phones the More menu holds the same choices. */
export function ZoneMenu() {
  const t = useT(shellMessages);
  const zone = zoneName(useDisplayZone());
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const { menu, onKeyDown } = useMenuKeys(open);
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("zoneButton", { zone })}
        title={t("zoneButton", { zone })}
        onClick={() => setOpen((o) => !o)}
        className={clsx(chromeButton, "whitespace-nowrap text-xs", open && "bg-chrome-hover")}
      >
        <Clock aria-hidden className="size-3.5" />
        {zone}
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label={t("timeZone")} onKeyDown={onKeyDown} className={clsx(menuPanel, "w-72")}>
          <ZoneItems
            onChosen={() => {
              close();
              ref.current?.querySelector<HTMLElement>("button[aria-haspopup]")?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}
