/** One type in the vocabulary: its chip, names, state, and how many events use it (a bar). */
import clsx from "clsx";
import { ArrowDown, ArrowUp, Pencil } from "lucide-react";
import { useLocale, useT } from "@openkaldera/app-sdk";
import { IconButton } from "@openkaldera/ui";
import type { EventType } from "../api/eventTypes";
import { settingsMessages } from "../messages";
import { TypeChip } from "../shared/TypeChip";

export function TypeRow({ type, count, max, admin, first, last, onMove, onEdit }: { type: EventType; count: number | undefined; max: number; admin: boolean; first: boolean; last: boolean; onMove: (d: -1 | 1) => void; onEdit: () => void }) {
  const t = useT(settingsMessages);
  const locale = useLocale();
  const local = locale === "id" ? type.name_id || type.name_en : type.name_en;
  const other = locale === "id" ? type.name_en : type.name_id;
  return (
    <li className={clsx("grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2 sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(6rem,12rem)_auto]", !type.active && "bg-surface-2/50")}>
      <span className="min-w-0">
        <TypeChip code={type.code} color={type.color} title={local} muted={!type.active} />
      </span>
      <span className="min-w-0 max-sm:col-span-2">
        <span className="flex items-center gap-2">
          <span className={clsx("truncate text-sm font-medium", type.active ? "text-fg" : "text-fg-muted")}>{local}</span>
          {!type.active && <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-fg-muted">{t("inactive")}</span>}
        </span>
        <span className="block truncate text-xs text-fg-muted">
          {other && other !== local ? other : ""}
          {type.observation && <span className="font-mono">{other && other !== local ? " · " : ""}{type.observation}</span>}
        </span>
      </span>
      <span className="flex items-center gap-2 max-sm:col-start-2 max-sm:row-start-2">
        {max > 0 && (
          <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2 max-sm:hidden">
            <span className="block h-full rounded-full" style={{ width: `${count ? Math.max(3, (100 * count) / max) : 0}%`, backgroundColor: type.color }} />
          </span>
        )}
        <span className="ms-auto whitespace-nowrap text-end text-xs tabular-nums text-fg-muted max-sm:ms-0 sm:min-w-20">{count === undefined ? "—" : t("inUse", { count })}</span>
      </span>
      {admin && (
        <span className="flex items-center max-sm:col-start-3 max-sm:row-start-2">
          <IconButton icon={ArrowUp} label={t("moveUp", { code: type.code })} disabled={first} onClick={() => onMove(-1)} />
          <IconButton icon={ArrowDown} label={t("moveDown", { code: type.code })} disabled={last} onClick={() => onMove(1)} />
          <IconButton icon={Pencil} label={`${t("edit")} ${type.code}`} onClick={onEdit} />
        </span>
      )}
    </li>
  );
}
