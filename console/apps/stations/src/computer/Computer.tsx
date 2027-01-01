import { useState, type ReactNode } from "react";
import { formatBytes, formatDateTime, formatNumber, useT } from "@openkaldera/app-sdk";
import { useComputerHistory, type DiskForecast, type FleetStation, type StationComputer } from "@openkaldera/sdk";
import { ErrorState, FRESHNESS_COLOR, Loading, SegmentedControl, StatusGlyph, TimeSeriesChart } from "@openkaldera/ui";
import { stationsMessages } from "../messages";
import { COMPUTER_PARTS, computerSeries, diskState, measure, partState, type ComputerPart } from "./measures";

const HOURS = ["1", "24", "336"] as const;
const DAY = 86_400;
const PERCENT: [number, number] = [0, 100];

const figure = (part: ComputerPart, v: number) => `${formatNumber(v, { maximumFractionDigits: 0 })}${part === "temperature" ? " °C" : "%"}`;

const fullValues = (f: DiskForecast) => ({ days: Math.floor(f.days), date: formatDateTime(f.full_at, { day: "numeric", month: "short" }) });

/** The computer's figures now; one that was not measured is left out. */
export function ComputerTiles({ computer: c, forecast, onOpen }: { computer: StationComputer; forecast: DiskForecast | null; onOpen?: () => void }) {
  const t = useT(stationsMessages);
  const hint: Record<ComputerPart, string | null> = {
    cpu: c.load1 !== null && c.cores ? t("computerLoad", { load: formatNumber(c.load1, { maximumFractionDigits: 2 }), cores: c.cores }) : null,
    memory: c.memory_used !== null && c.memory_total ? t("computerOf", { used: formatBytes(c.memory_used), total: formatBytes(c.memory_total) }) : null,
    disk: c.disk_used !== null && c.disk_total ? t("computerOf", { used: formatBytes(c.disk_used), total: formatBytes(c.disk_total) }) : null,
    temperature: null,
  };
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2">
      {COMPUTER_PARTS.map((part) => {
        const v = measure(c, part);
        if (v === null) return null;
        const state = part === "disk" ? diskState(v, forecast) : partState(part, v);
        const body: ReactNode = (
          <>
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-fg">{t(`computer_${part}`)}</span>
              {hint[part] && <span className="truncate text-xs tabular-nums text-fg-muted">{hint[part]}</span>}
            </span>
            <span className="flex items-center gap-2 text-lg font-semibold tabular-nums text-fg">
              {figure(part, v)}
              {state !== "ok" && (
                <>
                  <StatusGlyph status={state} size={10} />
                  <span className="sr-only">{t(`checkState_${state}`)}</span>
                </>
              )}
            </span>
            {part === "disk" && forecast && <span className={`block text-xs ${state === "ok" ? "text-fg-muted" : "text-fg"}`}>{t("computerDiskFull", fullValues(forecast))}</span>}
            {part !== "temperature" && (
              <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-tonal">
                <span className="block h-full rounded-full" style={{ width: `${Math.min(100, v)}%`, background: state === "ok" ? "var(--c-accent)" : FRESHNESS_COLOR[state] }} />
              </span>
            )}
          </>
        );
        return (
          <li key={part} className="min-w-0">
            {onOpen ? (
              <button type="button" onClick={onOpen} className="block h-full w-full rounded-lg bg-surface-2 px-3 py-2 text-start hover:bg-tonal-hover">{body}</button>
            ) : (
              <div className="h-full rounded-lg bg-surface-2 px-3 py-2">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What the computer did over the last hour, day or two weeks, and what its programs hold in memory. */
export function ComputerHistoryView({ station }: { station: Pick<FleetStation, "station_id" | "computer" | "programs"> }) {
  const t = useT(stationsMessages);
  const [hours, setHours] = useState<(typeof HOURS)[number]>("24");
  const q = useComputerHistory(station.station_id, Number(hours));
  const c = station.computer;
  const end = (q.dataUpdatedAt || Date.now()) / 1000;
  const range = { start: end - Number(hours) * 3600, end };
  const forecast = q.data?.disk_forecast ?? null;
  const soon = ["late", "stopped"].includes(diskState(null, forecast));
  const up = c?.uptime_seconds ?? null;
  const memory = [
    ...(c?.agent_memory ? [{ name: t("computerAgent"), bytes: c.agent_memory }] : []),
    ...station.programs.filter((p) => p.memory_bytes > 0).map((p) => ({ name: p.name, bytes: p.memory_bytes })),
  ];
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl size="xs" label={t("computerRange")} value={hours} onChange={setHours} options={HOURS.map((h) => ({ value: h, label: t(`computerRange_${h}`) }))} />
        {up !== null && <span className="text-xs text-fg-muted">{t("computerUp", { days: Math.floor(up / DAY), hours: Math.floor((up % DAY) / 3600) })}</span>}
      </div>
      {forecast && (
        <p className={`rounded-lg px-3 py-2 text-sm ${soon ? "bg-warn-soft text-warn" : "bg-surface-2 text-fg"}`}>
          {t("computerDiskPace", { ...fullValues(forecast), size: formatBytes(forecast.bytes_per_day) })}
        </p>
      )}
      {q.isPending ? (
        <Loading label={t("computerTitle")} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.samples.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("computerNoHistory")}</p>
      ) : (
        <>
          <p className="text-xs text-fg-muted">{t("computerHighest", { minutes: Math.round(q.data.step_seconds / 60) })}</p>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-x-6 gap-y-4">
            {COMPUTER_PARTS.map((part) => {
              const data = computerSeries(q.data, part);
              const percent = part !== "temperature";
              return data && <TimeSeriesChart key={part} compact label={t(`computer_${part}`)} unit={percent ? "%" : "°C"} data={data} range={range} height={130} valueRange={percent ? PERCENT : undefined} formatValue={(v) => figure(part, v)} />;
            })}
          </div>
        </>
      )}
      {memory.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-semibold text-fg-muted">{t("computerHolds")}</h3>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm">
            {memory.map((m) => (
              <div key={m.name} className="contents">
                <dt className="truncate text-fg">{m.name}</dt>
                <dd className="text-end tabular-nums text-fg-muted">{formatBytes(m.bytes)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
