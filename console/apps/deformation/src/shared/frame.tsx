import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { Download } from "lucide-react";
import { inputZone, useShell, useT } from "@openkaldera/app-sdk";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Button, buttonClass, fieldClass, Menu, MultiSelect, type PageAbout, PageHeader, SegmentedControl, Select, useSideNavigationShown, Workspace } from "@openkaldera/ui";
import { REFERENCE_GLOBAL, type Station } from "../api/schemas";
import { PRESETS, type Preset } from "../model/range";
import { deformationMessages } from "../messages";
import { isoDay } from "./format";
import { useWorkspace } from "./useWorkspace";

export const DFM_PERMISSIONS = ["deformation.solutions.read", "deformation.annotations.update", "deformation.surveys.record", "deformation.models.run", "deformation.models.prefer"] as const;
export const useDfmPermissions = () => usePlatformPermissions(DFM_PERMISSIONS);
export const useDT = () => useT(deformationMessages);

/** A page that scrolls: the title with the window and the actions on one line, then the answer. */
export function DfmPage({ title, meta, controls, actions, children }: { title: string; meta?: ReactNode; controls?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const t = useDT();
  return (
    <>
      <PageHeader
        title={title}
        meta={meta}
        actions={
          <>
            {controls && <div role="group" aria-label={t("viewControls")} className="flex min-w-0 flex-wrap items-center gap-2">{controls}</div>}
            {actions}
          </>
        }
      />
      {children}
    </>
  );
}

export const VIEWS = [
  { path: "", text: "navOverview" },
  { path: "gnss", text: "navGnss" },
  { path: "baselines", text: "navBaselines" },
  { path: "tilt", text: "navTilt" },
  { path: "surveys", text: "navSurveys" },
  { path: "insar", text: "navInsar" },
  { path: "model", text: "navModel" },
  { path: "events", text: "navEvents" },
] as const;

const SHARED_QUERY = ["volcano", "range", "from", "to", "ref"];

/** The app's views, one click apart, carrying the shared window and reference. Hidden while the menu beside the page lists them. */
export function ViewSwitcher() {
  const t = useDT();
  const base = useShell().app?.basePath ?? "/deformation";
  const menuShown = useSideNavigationShown();
  const { pathname, search } = useLocation();
  const here = pathname.replace(base, "").replace(/^\/|\/$/g, "").split("/")[0] ?? "";
  const params = new URLSearchParams(search);
  const keep = new URLSearchParams();
  for (const k of SHARED_QUERY) if (params.get(k)) keep.set(k, params.get(k)!);
  const q = keep.size ? `?${keep}` : "";
  return (
    <nav aria-label={t("views")} className={`-mx-1 min-w-0 overflow-x-auto px-1 ${menuShown ? "md:hidden" : ""}`}>
      <ul className="flex w-max items-center gap-0.5 rounded-lg bg-surface-2 p-0.5">
        {VIEWS.map((v) => {
          const on = here === v.path;
          return (
            <li key={v.path}>
              <Link
                to={`${base}${v.path ? `/${v.path}` : ""}${q}`}
                aria-current={on ? "page" : undefined}
                className={`block whitespace-nowrap rounded-md px-2.5 py-1 text-sm focus-visible:outline-2 focus-visible:outline-accent ${on ? "bg-chosen font-semibold text-fg" : "text-fg-muted hover:text-fg"}`}
              >
                {t(v.text)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** A full-viewport analysis view: one bar with the title, the controls and the actions, and the body under it. */
export function DfmWorkspace({ title, about, actions, controls, busy, children }: { title: string; about?: PageAbout; actions?: ReactNode; controls?: ReactNode; busy?: boolean; children: ReactNode }) {
  const t = useDT();
  return (
    <Workspace title={title} about={about} actions={actions} controls={<><ViewSwitcher />{controls}</>}>
      {busy && (
        <div role="progressbar" aria-label={t("loading")} className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-accent-soft">
          <div className="h-full w-1/3 animate-pulse bg-accent" />
        </div>
      )}
      {children}
    </Workspace>
  );
}

const PRESET_KEY: Record<Preset, "range30d" | "range90d" | "range180d" | "range1y" | "range2y" | "range3y"> = { "30d": "range30d", "90d": "range90d", "180d": "range180d", "1y": "range1y", "2y": "range2y", "3y": "range3y" };

/** The shared window: presets ending now, or two days. Zooming a chart sets the days. */
export function RangeControl() {
  const t = useDT();
  const ws = useWorkspace();
  const { range } = ws;
  const [custom, setCustom] = useState(range.preset === null);
  const from = isoDay(range.from);
  const to = isoDay(Date.parse(range.to) - 1);
  const apply = (f: string, tt: string) => {
    const a = Date.parse(`${f}T00:00:00Z`);
    const b = Date.parse(`${tt}T00:00:00Z`) + 86_400_000;
    if (Number.isFinite(a) && Number.isFinite(b) && b - a >= 7 * 86_400_000) ws.setSpan(a, b);
  };
  const preset = custom ? null : range.preset;
  return (
    <>
      <SegmentedControl
        label={t("window")}
        value={preset ?? "custom"}
        onChange={(v) => {
          if (v === "custom") return setCustom(true);
          setCustom(false);
          ws.setPreset(v);
        }}
        options={[...PRESETS.map((p) => ({ value: p, label: t(PRESET_KEY[p]) })), { value: "custom" as const, label: t("rangeCustom") }]}
      />
      {!preset && (
        <span className="inline-flex flex-wrap items-center gap-1.5 text-sm">
          <input type="date" aria-label={inputZone("UTC").label(t("rangeFrom"))} title={inputZone("UTC").label(t("rangeFrom"))} value={from} max={to} onChange={(e) => apply(e.target.value, to)} className={`${fieldClass} w-auto`} />
          <span aria-hidden>–</span>
          <input type="date" aria-label={inputZone("UTC").label(t("rangeTo"))} title={inputZone("UTC").label(t("rangeTo"))} value={to} min={from} max={isoDay(Date.now())} onChange={(e) => apply(from, e.target.value)} className={`${fieldClass} w-auto`} />
        </span>
      )}
    </>
  );
}

/** Positions relative to a fixed station (plate motion and common noise removed) or in the global frame. */
export function ReferenceControl({ stations }: { stations: Station[] }) {
  const t = useDT();
  const ws = useWorkspace();
  const options = [
    ...stations.filter((s) => s.role === "reference").map((s) => ({ value: s.code, label: t("refFixed", { station: s.code }) })),
    ...stations.filter((s) => s.role !== "reference").map((s) => ({ value: s.code, label: t("refFixed", { station: s.code }) })),
    { value: REFERENCE_GLOBAL, label: t("refGlobal") },
  ];
  return <Select width="auto" aria-label={t("reference")} options={options} value={ws.reference} onChange={(e) => ws.setReference(e.target.value)} />;
}

/** Station toggles for comparing: at most `max` on at once, each in its fixed colour. */
export function StationPicker({ label, stations, selected, onChange, max, colorOf }: { label: string; stations: string[]; selected: string[]; onChange: (s: string[]) => void; max: number; colorOf?: (s: string) => string | undefined }) {
  return <MultiSelect label={label} width="auto" className="max-w-44!" options={stations.map((s) => ({ value: s, label: s, color: colorOf?.(s) }))} value={selected} onChange={onChange} max={max} min={1} />;
}

export type ExportItem = { label: string; run: () => void; disabled?: boolean };

/** The page's data as CSV: a button for one file, a menu for several. */
export function ExportMenu({ items }: { items: ExportItem[] }) {
  const t = useDT();
  const face = (
    <>
      <Download aria-hidden className="size-4" />
      {t("export")}
    </>
  );
  const only = items.length === 1 ? items[0] : undefined;
  if (only) return <Button size="sm" title={only.label} disabled={only.disabled} onClick={only.run}>{face}</Button>;
  return (
    <Menu label={t("export")} className={buttonClass("secondary", "sm")} items={items.map((it) => ({ key: it.label, label: it.label, disabled: it.disabled, onSelect: it.run }))}>
      {face}
    </Menu>
  );
}
