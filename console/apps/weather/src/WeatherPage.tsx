import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { Lock } from "lucide-react";
import { formatNumber, formatRelative, useDisplayZone } from "@openkaldera/app-sdk";
import { hasGeo, useChosenVolcano, useNetwork, VolcanoMissing } from "@openkaldera/registry";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Alert, EmptyState, ErrorState, FigureStrip, Loading, PageHeader, Panel, SegmentedControl, Select, tabId, Tabs, useNow } from "@openkaldera/ui";
import { useForecasts, useHours, type Forecast, type Hour } from "./api";
import { clock, RainBars, SpeedKey, WindGrid } from "./charts";
import { MeasuredTab } from "./MeasuredTab";
import { useWT } from "./messages";
import { compass, flightLevel, HOUR, hourAt, rainAfter, windAt } from "./model";

const RANGES = ["1", "3", "6"] as const;
type Range = (typeof RANGES)[number];
const TABS = ["forecast", "measured"] as const;
const CEILINGS = [8, 12, 20, 30];

const whole = (v: number) => formatNumber(v, { maximumFractionDigits: 0 });

export function WeatherPage() {
  const t = useWT();
  const perms = usePlatformPermissions(["weather.forecasts.read", "weather.stations.read", "weather.stations.update"]);
  const allowed = perms.can("weather.forecasts.read");
  const net = useNetwork();
  const { volcano, missing } = useChosenVolcano((net.data?.volcanoes ?? []).filter((v) => hasGeo(v.placement)).map((v) => ({ id: v.id, name: v.display_name })));
  const [params, setParams] = useSearchParams();
  const measured = params.get("tab") === "measured" && perms.can("weather.stations.read");
  const show = (tab: (typeof TABS)[number]) => setParams((p) => { const next = new URLSearchParams(p); next.set("tab", tab); return next; }, { replace: true });
  const list = useForecasts(allowed);
  const [range, setRange] = useState<Range>("3");
  const now = useNow(60_000);
  const from = Math.floor(now / HOUR) * HOUR;
  const to = from + Number(range) * 24 * HOUR;
  const forecast = list.data?.forecasts.find((f) => f.volcano === volcano?.id) ?? null;
  const fetched = forecast?.state === "ok" || forecast?.state === "stale";
  const q = useHours(allowed && !measured && fetched && volcano ? volcano.id : null, new Date(from).toISOString(), new Date(to + HOUR).toISOString());

  const body = ((): ReactNode => {
    if (!allowed) return perms.pending ? <Loading label={t("loading")} /> : <EmptyState icon={Lock} title={t("noAccessTitle")} description={t("noAccessBody")} headingLevel={2} />;
    if (missing) return <VolcanoMissing volcano={missing} app={t("appName")} />;
    if (measured && volcano) return <MeasuredTab key={volcano.id} volcano={volcano.id} canEdit={perms.can("weather.stations.update")} />;
    const error = net.error ?? (measured ? null : (list.error ?? q.error));
    if (error) return <ErrorState error={error} onRetry={() => { void net.refetch(); void list.refetch(); void q.refetch(); }} />;
    if (net.isPending || (!measured && !list.data)) return <Loading label={t("loading")} />;
    if (!volcano) return <EmptyState title={t("noVolcano")} description={t("noVolcanoBody")} headingLevel={2} />;
    if (!forecast || !fetched) {
      if (!list.data?.configured) return <EmptyState title={t("notConfigured")} description={t("notConfiguredBody")} headingLevel={2} />;
      return <EmptyState title={t("noForecast")} description={forecast?.problem ? t("problemNone", { reason: forecast.problem }) : t("noForecastBody")} headingLevel={2} />;
    }
    if (!q.data) return <Loading label={t("loading")} />;
    return (
      <div className="flex flex-col gap-[var(--d-gap)]">
        <Warnings f={forecast} now={now} />
        {q.data.hours.length === 0 ? <EmptyState title={t("noHours")} description={t("noHoursBody")} headingLevel={2} /> : <Weather f={forecast} hours={q.data.hours} from={from} to={to} now={now} />}
        <Credit f={forecast} />
      </div>
    );
  })();

  return (
    <>
      <PageHeader
        title={t("appName")}
        actions={allowed && fetched && !measured ? <SegmentedControl label={t("range")} value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r, label: t(`range${r}`) }))} /> : undefined}
      />
      {perms.can("weather.stations.read") ? (
        <div className="flex flex-col gap-[var(--d-gap)]">
          <Tabs label={t("appName")} tabs={TABS.map((id) => ({ id, label: t(`tab_${id}`) }))} value={measured ? "measured" : "forecast"} onChange={show} panelId="weather-panel" />
          <div role="tabpanel" id="weather-panel" aria-labelledby={tabId("weather-panel", measured ? "measured" : "forecast")}>{body}</div>
        </div>
      ) : body}
    </>
  );
}

function Warnings({ f, now }: { f: Forecast; now: number }) {
  const t = useWT();
  const when = f.fetched_at ? formatRelative(f.fetched_at, now) : "";
  return (
    <>
      {f.state === "stale" && <Alert type="warning" header={t("staleTitle")}>{t("staleBody", { when })}</Alert>}
      {f.problem && <Alert type={f.state === "stale" ? "error" : "warning"} header={t("problemTitle")}>{t("problemBody", { when, reason: f.problem })}</Alert>}
    </>
  );
}

function Weather({ f, hours, from, to, now }: { f: Forecast; hours: Hour[]; from: number; to: number; now: number }) {
  const t = useWT();
  const zone = useDisplayZone();
  const [picked, setPicked] = useState<number | null>(null);
  const [ceiling, setCeiling] = useState(12);
  const times = hours.map((h) => Date.parse(h.at));
  const chosen = picked !== null && picked >= from && picked < to && times.includes(picked) ? picked : times[0]!;
  const hour = hours[times.indexOf(chosen)]!;
  const inRange = hours.filter((h) => Date.parse(h.at) < to);
  const nowHour = hourAt(hours, now);
  const summit = nowHour && f.elevation_m !== null ? windAt(nowHour.levels, f.elevation_m) : null;
  const rain = rainAfter(hours, from, 24 * HOUR);
  const toward = (deg: number) => t("toward", { dir: t(`dir_${compass(deg)}`) });
  const lead = summit
    ? { label: t("summitWind"), value: whole(summit.speed), unit: "m/s", hint: toward(summit.toward), lead: true }
    : { label: t("groundWind"), value: nowHour && nowHour.speed_ms !== null ? whole(nowHour.speed_ms) : "—", unit: "m/s", hint: nowHour && nowHour.direction_deg !== null ? toward(nowHour.direction_deg + 180) : undefined, lead: true };
  return (
    <>
      <FigureStrip
        label={t("figures")}
        items={[
          lead,
          { label: t("rain24"), value: rain === null ? "—" : formatNumber(rain, { maximumFractionDigits: 1 }), unit: t("mm") },
          { label: t("temperature"), value: nowHour && nowHour.temperature_c !== null ? whole(nowHour.temperature_c) : "—", unit: "°C" },
          { label: t("updated"), value: f.fetched_at ? formatRelative(f.fetched_at, now) : "—", hint: f.source === "simulated" ? t("simulated") : t("updatedHint") },
        ]}
      />
      <div className="grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
          <Panel
            title={t("windTitle")}
            actions={<Select width="auto" fieldSize="xs" aria-label={`${t("ceiling")}: ${t("heightAxis")}`} value={String(ceiling)} onChange={(e) => setCeiling(Number(e.target.value))} options={CEILINGS.map((n) => ({ value: String(n), label: `${t("ceiling")} ${t("km", { n })}` }))} />}
          >
            <div className="flex flex-col gap-2 px-4 pb-4">
              <p className="text-sm text-fg-muted">{t("windHint")}</p>
              <p className="text-xs text-fg-muted">{t("heightAxis")}</p>
              <WindGrid hours={inRange} from={from} to={to} now={now} chosen={chosen} onChoose={setPicked} volcano={f.display_name} ceilingKm={ceiling} summitM={f.elevation_m} />
              <SpeedKey />
            </div>
          </Panel>
          <Panel title={`${t("rainTitle")}, ${t("mm")}`}>
            <div className="px-4 pb-4">
              <RainBars hours={hours} from={from} to={to} now={now} chosen={chosen} volcano={f.display_name} />
            </div>
          </Panel>
        </div>
        <Panel title={t("levelsTitle", { time: clock(chosen, zone) })} className="self-start">
          <Levels hour={hour} />
        </Panel>
      </div>
    </>
  );
}

function Levels({ hour }: { hour: Hour }) {
  const t = useWT();
  const head = "px-2 py-1.5 font-medium first:ps-4 last:pe-4";
  const cell = "whitespace-nowrap px-2 py-1.5 tabular-nums first:ps-4 last:pe-4";
  return (
    <div className="overflow-x-auto pb-2">
      <table className="w-full text-sm">
        <caption className="sr-only">{t("windTitle")}</caption>
        <thead className="text-xs text-fg-muted">
          <tr>
            <th scope="col" className={`${head} text-right`}>{t("height")}</th>
            <th scope="col" className={`${head} text-right`}>{t("flightLevel")}</th>
            <th scope="col" className={`${head} text-right`}>{t("speed")}</th>
            <th scope="col" className={`${head} text-left`}>{t("blowsTo")}</th>
            <th scope="col" className={`${head} text-right`}>{t("tempCol")}</th>
          </tr>
        </thead>
        <tbody>
          {[...hour.levels].reverse().map((l) => {
            const to = (l.direction_deg + 180) % 360;
            return (
              <tr key={l.pressure_hpa} className="border-t border-line">
                <td className={`${cell} text-right`}>{whole(l.height_m)}</td>
                <td className={`${cell} text-right text-fg-muted`}>{flightLevel(l.height_m) ?? "—"}</td>
                <td className={`${cell} text-right font-semibold`}>{whole(l.speed_ms)}</td>
                <td className={cell}>{t("dirDeg", { dir: t(`dir_${compass(to)}`), deg: whole(to) })}</td>
                <td className={`${cell} text-right`}>{l.temperature_c === null ? "—" : whole(l.temperature_c)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Credit({ f }: { f: Forecast }) {
  if (!f.attribution) return null;
  return (
    <p className="text-xs text-fg-muted">
      <a href={f.attribution_url} target="_blank" rel="noreferrer" className="text-link hover:underline">{f.attribution}</a>
      {f.model && ` · ${f.model}`}
    </p>
  );
}
