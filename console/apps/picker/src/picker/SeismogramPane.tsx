/**
 * The seismogram with its toolbar, and the event form docked at its right on wide screens: it narrows the traces
 * instead of covering the picked window.
 */
import { useRef, type ReactNode } from "react";
import { Columns3, Maximize2, Minus, Move, PanelRightOpen, Plus, RotateCcw, ScanSearch, SkipBack, Spline, ZoomIn, ZoomOut } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { Button, Checkbox, FigureButton, IconButton, SegmentedControl, shortcutTip } from "@openkaldera/ui";
import type { SegmentedOption } from "@openkaldera/ui";
import { SeismogramView, type Seismogram, type SeismoMode, type WaveClient } from "@openkaldera/wavecharts";
import { pickerMessages } from "../messages";
import type { PickerSettings } from "../shared/util";
import { actionTool, MoreAction, selectTool, Toolbar, type Tool } from "./toolbar";

const checkTool = (id: string, rank: number, box: ReactNode, title?: string): Tool => ({
  id,
  rank,
  row: <span title={title}>{box}</span>,
  more: () => <div title={title} className="flex min-h-8 items-center px-2.5">{box}</div>,
});

export function SeismogramPane(p: {
  client: WaveClient;
  timeZone: string;
  seis: Seismogram | null;
  onReady: (s: Seismogram | null) => void;
  trackCount: number;
  settings: PickerSettings;
  setSettings: (p: Partial<PickerSettings>) => void;
  filterOptions: { value: string; label: string }[];
  mode: SeismoMode;
  spec: boolean;
  setSpec: (v: boolean) => void;
  showTrace: boolean;
  setShowTrace: (v: boolean) => void;
  hasSelection: boolean;
  loading: boolean;
  onChannels: () => void;
  /** Z, R, T instead of Z, N, E: the stations with both horizontals shown, and those still without a back-azimuth. */
  rotation: { on: boolean; pairs: number; missing: string[]; basis: "origin" | "particle"; toggle: () => void };
  /** The docked form, when open; and how to reopen it when collapsed (null when there is no event). */
  form: ReactNode | null;
  /** More toolbar controls, and what floats over the traces (a popover). */
  tools?: Tool[];
  overlay?: ReactNode;
  reopenForm: { label: string; open: () => void } | null;
}) {
  const t = useT(pickerMessages);
  const traces = useRef<HTMLDivElement>(null);
  const { seis, settings, setSettings } = p;
  const modes = [
    { value: "pan", label: t("modePan"), icon: Move },
    { value: "pick", label: t("modePick"), icon: Spline },
    { value: "zoom", label: t("modeZoom"), icon: ScanSearch, title: shortcutTip(t("modeZoom"), "Z") },
  ] satisfies SegmentedOption<SeismoMode>[];
  const zrtTitle =
    p.rotation.pairs === 0
      ? t("zrtNoPairs")
      : shortcutTip(p.rotation.on && p.rotation.missing.length ? t("zrtMissing", { stations: p.rotation.missing.join(", ") }) : p.rotation.basis === "origin" ? t("zrtFromOrigin") : t("zrtFromParticle"), "T");
  return (
    <section data-assistant-view aria-label={t("seismogram")} className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface max-lg:rounded-xl">
      <Toolbar
        tools={[
          { id: "mode", row: <SegmentedControl size="xs" iconOnly label={t("modePick")} value={p.mode} onChange={(m) => seis?.setMode(m)} options={modes} /> },
          selectTool("filter", 12, t("filter"), { label: `${t("seismogram")} ${t("filter")}`, value: settings.seisFilter ?? "", options: p.filterOptions, onChange: (v) => setSettings({ seisFilter: v || null }) }),
          selectTool("scaling", 5, t("scaling"), {
            label: t("scaling"),
            value: settings.scaling,
            options: [
              { value: "shared", label: t("scalingShared") },
              { value: "track", label: t("scalingTrack") },
            ],
            onChange: (v) => setSettings({ scaling: v as "shared" | "track" }),
          }),
          checkTool("spectrogram", 9, <Checkbox size="xs" checked={p.spec} onChange={p.setSpec}>{t("spectrogram")}</Checkbox>),
          ...(p.spec ? [checkTool("trace", 2, <Checkbox size="xs" checked={p.showTrace} onChange={p.setShowTrace}>{t("trace")}</Checkbox>)] : []),
          checkTool("zrt", 6, <Checkbox size="xs" checked={p.rotation.on} disabled={p.rotation.pairs === 0} onChange={p.rotation.toggle}>{t("zrt")}</Checkbox>, zrtTitle),
          ...(p.tools ?? []),
          actionTool("zoom", 4, [
            { label: t("zoomIn"), shortcut: "+", icon: ZoomIn, onClick: () => seis?.zoom(0.7) },
            { label: t("zoomOut"), shortcut: "−", icon: ZoomOut, onClick: () => seis?.zoom(1.4) },
          ]),
          actionTool("fit", 10, [{ label: t("fit"), shortcut: "F", icon: Maximize2, onClick: () => seis?.fit() }]),
          actionTool("firstMinute", 1, [{ label: t("firstMinute"), shortcut: "E", icon: SkipBack, onClick: () => seis?.firstMinute() }]),
          actionTool("amplitude", 11, [
            { label: t("ampDown"), shortcut: "↓", icon: Minus, onClick: () => seis?.scaleAmplitude(0.8) },
            { label: t("ampUp"), shortcut: "↑", icon: Plus, onClick: () => seis?.scaleAmplitude(1.25) },
          ]),
          actionTool("ampReset", 3, [{ label: t("ampReset"), shortcut: "R", icon: RotateCcw, onClick: () => seis?.resetAmplitude() }]),
          actionTool("channels", 8, [{ label: t("channelsCount", { count: p.trackCount }), icon: Columns3, onClick: p.onChannels, closes: true }]),
          { id: "figure", end: true, row: <FigureButton always target={traces} title={t("seismogramLabel", { count: p.trackCount })} /> },
          ...(p.reopenForm
            ? [
                {
                  id: "form",
                  rank: 13,
                  end: true,
                  row: (
                    <Button size="xs" variant="secondary" aria-expanded={false} aria-controls="event-drawer" onClick={p.reopenForm.open} className="max-lg:hidden">
                      <PanelRightOpen aria-hidden className="size-4" />
                      {p.reopenForm.label}
                    </Button>
                  ),
                  more: () => <MoreAction label={p.reopenForm!.label} icon={PanelRightOpen} onClick={p.reopenForm!.open} className="max-lg:hidden" />,
                },
              ]
            : []),
        ]}
      />
      <div className="flex min-h-0 flex-1">
        <div ref={traces} className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <SeismogramView
            client={p.client}
            timeZone={p.timeZone}
            label={t("seismogramLabel", { count: p.trackCount })}
            className="min-h-0 flex-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent max-lg:h-[70vh] max-lg:flex-none"
            onReady={p.onReady}
          />
          {!p.hasSelection && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <p className="max-w-sm rounded-lg border border-line bg-surface/90 px-4 py-3 text-center text-sm text-fg-muted shadow-float">{t("selectHint")}</p>
            </div>
          )}
          {p.overlay}
          {p.loading && <div role="status" className="absolute end-3 top-9 rounded-md border border-line bg-surface/90 px-2 py-1 text-xs text-fg-muted shadow-float">{t("loadingData")}</div>}
        </div>
        {p.form && (
          <div id="event-drawer" className="hidden w-[300px] shrink-0 border-s border-line lg:flex 2xl:w-[340px]">
            {p.form}
          </div>
        )}
      </div>
    </section>
  );
}
