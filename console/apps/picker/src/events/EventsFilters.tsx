/** The catalogue's filters: the range and the types in the bar, the rare ones in a menu, and a chip for each that is on. */
import { ListFilter, X } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { buttonClass, Menu, MultiSelect, type MenuItem } from "@openkaldera/ui";
import { STATUSES, type EventType } from "../api";
import { pickerMessages } from "../messages";
import { DateRangePicker } from "../shared/range/DateRangePicker";
import type { DateRange, Preset } from "../shared/range/range";

export function EventsFilters(p: {
  range: DateRange;
  presets: readonly Preset[];
  maxDays: number;
  tz: string;
  onPreset: (id: string) => void;
  onCustom: (from: string, to: string) => void;
  status: string;
  mode: string;
  types: EventType[];
  typeFilter: string[];
  set: (k: string, v: string) => void;
  differs: boolean;
}) {
  const t = useT(pickerMessages);
  const statusName = (s: string) => t(`status.${s}` as "status.final");
  const modeName = (m: string) => t(m === "automatic" ? "automatic" : "manual");
  const items: MenuItem[] = [
    { key: "status", label: t("allStatuses"), checked: !p.status, onSelect: () => p.set("status", "") },
    ...STATUSES.map((s) => ({ key: `status-${s}`, label: statusName(s), checked: p.status === s, onSelect: () => p.set("status", s) })),
    { key: "mode", label: t("anyMode"), checked: !p.mode, rule: true, onSelect: () => p.set("mode", "") },
    ...["manual", "automatic"].map((m) => ({ key: `mode-${m}`, label: modeName(m), checked: p.mode === m, onSelect: () => p.set("mode", m) })),
    { key: "differs", label: t("suggestionFilter"), checked: p.differs, toggle: true, rule: true, onSelect: () => p.set("suggestion", p.differs ? "" : "differs") },
  ];
  const on = [
    p.status && { key: "status", label: statusName(p.status) },
    p.mode && { key: "mode", label: modeName(p.mode) },
    p.differs && { key: "suggestion", label: t("suggestionFilter") },
  ].filter((x) => !!x);
  return (
    <div className="mb-[var(--d-gap)] flex flex-wrap items-center gap-2">
      <DateRangePicker bare range={p.range} presets={p.presets} maxDays={p.maxDays} tz={p.tz} onPreset={p.onPreset} onCustom={p.onCustom} />
      <MultiSelect
        label={t("types")}
        width="auto"
        empty={t("allTypes")}
        options={p.types.filter((x) => x.active || p.typeFilter.includes(x.code)).map((x) => ({ value: x.code, label: x.code, color: x.color }))}
        value={p.typeFilter}
        onChange={(v) => p.set("type", v.join(","))}
      />
      <Menu label={t("moreFilters")} items={items} className={buttonClass("ghost")}>
        <ListFilter aria-hidden className="size-4" />
        {t("moreFilters")}
      </Menu>
      {on.map((x) => (
        <button key={x.key} type="button" onClick={() => p.set(x.key, "")} aria-label={t("removeFilter", { name: x.label })} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 text-xs font-medium text-accent hover:bg-accent-soft-2">
          {x.label}
          <X aria-hidden className="size-3.5" />
        </button>
      ))}
    </div>
  );
}
