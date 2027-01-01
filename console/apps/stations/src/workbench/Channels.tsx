import { formatNumber, useT } from "@openkaldera/app-sdk";
import type { DiskForecast, Observation, StationComputer, StationRow } from "@openkaldera/sdk";
import { Sparkline } from "@openkaldera/ui";
import { ComputerTiles } from "../computer/Computer";
import { stationsMessages } from "../messages";

const POINTS = 120;

/** Each channel's value now, its trend and its age, and the station's computer. */
export function Channels({ station, series, seconds, now, computer, forecast, onComputer }: { station: StationRow; series: (Observation[] | undefined)[]; seconds: number; now: number; computer: StationComputer | null; forecast: DiskForecast | null; onComputer: () => void }) {
  const t = useT(stationsMessages);
  const value = (v: number) => formatNumber(v, { maximumSignificantDigits: 5 });
  return (
    <section aria-label={t("stationNow")} className="shrink-0 rounded-xl bg-surface p-3 lg:max-h-[34dvh] lg:overflow-y-auto lg:rounded-none lg:border-t lg:border-line lg:px-4">
      <h2 className="mb-2 text-xs font-semibold text-fg-muted">{t("channelsTitle")}</h2>
      {station.channels.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("channelsNone")}</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2">
          {station.channels.map((c, i) => {
            const all = series[i];
            const last = all?.at(-1);
            return (
              <li key={c.id} className="min-w-0 rounded-lg bg-surface-2 px-3 py-2">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-mono text-xs font-medium text-fg">{c.id}</span>
                  {last && <span className="shrink-0 text-xs tabular-nums text-fg-muted">{t("channelAge", { time: t("seconds", { seconds: Math.max(0, Math.round((now - Date.parse(last.time)) / 1000)) }) })}</span>}
                </span>
                {last ? (
                  <span className="flex items-end justify-between gap-3">
                    <span className="whitespace-nowrap text-lg font-semibold tabular-nums text-fg">
                      {value(last.value)} <span className="text-xs font-normal text-fg-muted">{last.unit}</span>
                    </span>
                    <Sparkline values={all!.slice(-POINTS).map((o) => o.value)} label={t("channelTrend", { channel: c.id })} width={96} height={28} formatValue={value} />
                  </span>
                ) : (
                  <span className={`block py-1 text-sm ${all ? "text-warn" : "text-fg-muted"}`}>{all ? t("readingNone", { minutes: Math.ceil(seconds / 60) }) : "…"}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {computer && (
        <>
          <h2 className="mb-2 mt-3 text-xs font-semibold text-fg-muted">{t("computerTitle")}</h2>
          <ComputerTiles computer={computer} forecast={forecast} onOpen={onComputer} />
        </>
      )}
    </section>
  );
}
