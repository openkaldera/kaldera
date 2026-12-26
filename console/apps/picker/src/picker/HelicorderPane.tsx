/** The helicorder with its toolbar, and an overlay slot over the drum (an event's summary). */
import { useRef, type ReactNode } from "react";
import clsx from "clsx";
import { ChevronDown, ChevronUp, Minus, Plus, Radio } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { shortLabel, type Channel, type LiveStatus } from "@openkaldera/sdk";
import { FigureButton, IconButton, Select, shortcutTip } from "@openkaldera/ui";
import { HelicorderView, formatInstant, type Helicorder, type WaveClient } from "@openkaldera/wavecharts";
import { pickerMessages } from "../messages";
import type { PickerSettings } from "../shared/util";
import { actionTool, selectTool, Toolbar } from "./toolbar";

export function HelicorderPane({
  client,
  timeZone,
  heli,
  onReady,
  channel,
  channels,
  settings,
  setSettings,
  filterOptions,
  live,
  viewEnd,
  overlay,
}: {
  client: WaveClient;
  timeZone: string;
  heli: Helicorder | null;
  onReady: (h: Helicorder | null) => void;
  channel: Channel;
  channels: Channel[];
  settings: PickerSettings;
  setSettings: (p: Partial<PickerSettings>) => void;
  filterOptions: { value: string; label: string }[];
  live: LiveStatus;
  /** The shown end when scrolled back, null when following the clock. */
  viewEnd: number | null;
  overlay?: ReactNode;
}) {
  const t = useT(pickerMessages);
  const drum = useRef<HTMLDivElement>(null);
  const drumLabel = t("helicorderLabel", { channel: shortLabel(channel), hours: settings.durationH, minutes: settings.intervalMin });
  const liveTone = live.state === "live" ? "bg-ok" : live.state === "error" ? "bg-bad" : "bg-warn";
  const liveText = live.state === "live" ? t("live") : live.state === "error" ? t("liveError") : live.state === "connecting" ? t("liveConnecting") : t("liveReconnecting");
  const stateText = viewEnd !== null ? t("viewingUntil", { time: formatInstant(viewEnd, timeZone, false) }) : liveText;
  return (
    <section aria-label={t("helicorder")} className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface max-lg:rounded-xl">
      <Toolbar
        tools={[
          {
            id: "channel",
            narrows: 144,
            row: <Select aria-label={t("channel")} width="auto" className="w-full" value={channel.sid} onChange={(e) => setSettings({ heliSid: e.target.value })} options={channels.map((c) => ({ value: c.sid, label: shortLabel(c) }))} />,
          },
          selectTool("duration", 3, t("duration"), { label: t("duration"), value: settings.durationH, options: [3, 6, 12, 24].map((h) => ({ value: h, label: t("hours", { n: h }) })), onChange: (v) => setSettings({ durationH: Number(v) }) }),
          selectTool("row", 2, t("rowLength"), { label: t("rowLength"), value: settings.intervalMin, options: [10, 15, 30, 60].map((m) => ({ value: m, label: t("minutes", { n: m }) })), onChange: (v) => setSettings({ intervalMin: Number(v) }) }),
          selectTool("filter", 5, t("filter"), { label: `${t("helicorder")} ${t("filter")}`, value: settings.heliFilter ?? "", options: filterOptions, onChange: (v) => setSettings({ heliFilter: v || null }) }),
          {
            id: "live",
            end: true,
            row: (
              <span role="status" title={stateText} className="inline-flex items-center px-1">
                <span aria-hidden className={clsx("size-2 rounded-full", viewEnd !== null ? "bg-fg-subtle" : liveTone, viewEnd === null && live.state === "live" && "motion-safe:animate-pulse")} />
                <span className="sr-only">{stateText}</span>
              </span>
            ),
          },
          { id: "liveText", rank: 1, end: true, row: <span aria-hidden className="px-1 text-xs font-medium text-fg-muted">{viewEnd !== null ? t("viewingUntil", { time: formatInstant(viewEnd, timeZone, false).slice(5, 16) }) : liveText}</span> },
          actionTool("amplitude", 4, [
            { label: t("ampDown"), shortcut: "↓", icon: Minus, onClick: () => heli?.scaleAmplitude(0.8) },
            { label: t("ampUp"), shortcut: "↑", icon: Plus, onClick: () => heli?.scaleAmplitude(1.25) },
          ]),
          { id: "figure", end: true, row: <FigureButton always target={drum} title={drumLabel} /> },
        ]}
      />
      <div ref={drum} className="relative flex min-h-0 flex-1 flex-col">
        <HelicorderView
          client={client}
          timeZone={timeZone}
          label={drumLabel}
          className="min-h-0 flex-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent max-lg:h-[70vh] max-lg:flex-none"
          onReady={onReady}
        />
        {/* Scrolling back in time, on the drum itself so a narrow toolbar never hides it. */}
        <div data-figure-skip className="absolute end-1.5 top-7 flex flex-col overflow-hidden rounded-lg border border-line bg-surface/95 shadow-float">
          <IconButton label={t("older")} icon={ChevronUp} onClick={() => heli?.scrollRows(-1)} />
          <IconButton label={t("newer")} icon={ChevronDown} onClick={() => heli?.scrollRows(1)} />
        </div>
        {viewEnd !== null && (
          <button
            type="button"
            onClick={() => heli?.goLive()}
            title={shortcutTip(t("backToLive"), "End")}
            className="absolute bottom-2 start-1/2 inline-flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full bg-accent px-3 text-xs font-semibold text-accent-fg shadow-float hover:bg-accent-strong"
          >
            <Radio aria-hidden className="size-3.5" />
            {t("backToLive")}
          </button>
        )}
        {overlay}
      </div>
    </section>
  );
}
