import { useState } from "react";
import { Link } from "react-router";
import { CheckCircle2 } from "lucide-react";
import { formatRelative } from "@openkaldera/app-sdk";
import { EmptyState, ErrorState, FigureStrip, ListFilter, Loading, Pager, Table, Td, textMatches, Th, useNow, usePaged } from "@openkaldera/ui";
import { useDailyFlux, useInstruments, useOverview, useTrends } from "../api/client";
import type { Alarm, Instrument, InstrumentState, Overview } from "../api/schemas";
import { GasPage, useGT, useVolcano } from "../shared/frame";
import { allSample, bearingText, INSTRUMENT_STATE_COLOR, LevelBadge, num, Panel, ratio, SampleBadge } from "../shared/ui";
import { PlumeLegend, PlumeMap } from "../visual/PlumeMap";
import { TimeStack } from "../visual/TimeStack";

export function OverviewPage() {
  const t = useGT();
  const { volcano } = useVolcano();
  const o = useOverview(volcano?.id ?? null);
  const ins = useInstruments(volcano?.id ?? null);
  const now = useNow(30_000);
  const body = (() => {
    if (o.error || ins.error) return <ErrorState error={o.error ?? ins.error} onRetry={() => { void o.refetch(); void ins.refetch(); }} />;
    if (!o.data || !ins.data || !volcano) return <Loading label={t("loading")} />;
    if (ins.data.length === 0) return <EmptyState title={t("noInstruments")} description={t("noInstrumentsBody")} headingLevel={2} action={<Link to="/gas/settings" className="text-link hover:underline">{t("openSettings")}</Link>} />;
    const plume = o.data.plume;
    return (
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <AlarmStrip alarms={o.data.alarms} now={now} />
        <Figures o={o.data} now={now} />
        <div className="grid gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
          <Month volcano={volcano.id} o={o.data} />
          <Panel id="gs-plume" title={t("plumeTitle")}>
            <div className="flex flex-col gap-2">
              {plume && <p className="text-sm text-fg-muted">{t("plumeToward", { dir: bearingText(plume.direction_deg), speed: num(plume.speed_ms, 1) })} · {t("plumeHeightAt", { m: num(plume.height_m) })}</p>}
              <PlumeMap volcano={volcano} instruments={ins.data} overview={o.data} />
              <PlumeLegend instruments={ins.data} overview={o.data} />
            </div>
          </Panel>
        </div>
        <Instruments instruments={ins.data} states={o.data.instruments} now={now} />
      </div>
    );
  })();
  return (
    <GasPage title={t("overviewTitle")} description={volcano ? t("overviewDescription", { volcano: volcano.name }) : undefined} meta={allSample(ins.data ?? []) ? <SampleBadge /> : undefined}>
      {body}
    </GasPage>
  );
}

/** Every active gas alarm on one ground, a line each. */
export function AlarmStrip({ alarms, now }: { alarms: Alarm[]; now: number }) {
  const t = useGT();
  if (alarms.length === 0)
    return (
      <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-muted">
        <CheckCircle2 aria-hidden className="size-4 shrink-0 text-ok" />
        <span className="font-medium text-fg">{t("allQuiet")}</span>
        {t("allQuietBody")}
      </p>
    );
  return (
    <section aria-label={t("alarmsNow")} className={`flex flex-col gap-1.5 rounded-xl px-[min(1rem,var(--d-pad))] py-2.5 ${alarms.some((a) => a.level === "warning") ? "bg-bad-soft" : "bg-warn-soft"}`}>
      {alarms.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
          <h2 className="font-semibold text-fg">{t(`ak_${a.kind}`)}</h2>
          <LevelBadge level={a.level} />
          <p className="text-fg">
            {a.kind === "so2_flux" ? t("alarmFlux", { value: num(a.value), threshold: num(a.threshold) }) : t("alarmRatio", { value: num(a.value, 2), threshold: num(a.threshold, 2), baseline: a.baseline === null ? "—" : num(a.baseline, 2) })}
          </p>
          <span className="ms-auto text-xs text-fg-muted">{t("since", { when: formatRelative(a.since, now) })}</span>
        </div>
      ))}
      <p className="text-xs text-fg-muted">{t("alarmRouted")}</p>
    </section>
  );
}

function Figures({ o, now }: { o: Overview; now: number }) {
  const t = useGT();
  const latest = o.instruments.map((s) => s.reading).filter((r) => r && r.quality !== "poor" && r.co2_so2 !== null).sort((a, b) => b!.at.localeCompare(a!.at))[0];
  const flux = o.alarms.find((a) => a.kind === "so2_flux");
  const co2 = o.alarms.find((a) => a.kind === "co2_so2");
  const tone = (a?: Alarm) => (a ? (a.level === "warning" ? ("bad" as const) : ("warn" as const)) : undefined);
  return (
    <FigureStrip label={t("figuresLabel")} items={[
      { label: t("figFluxNow"), lead: true, tone: tone(flux), ...(o.plume ? { value: `${num(o.plume.flux_t_d)} ± ${num(o.plume.flux_err_t_d)}`, unit: "t/d", hint: t("figFluxNowHint", { when: formatRelative(o.plume.at, now) }) } : { value: "—", hint: t("noGoodScan") }) },
      { label: t("figToday"), ...(o.today.mean_t_d === null ? { value: "—" } : { value: o.today.err_t_d === null ? num(o.today.mean_t_d) : `${num(o.today.mean_t_d)} ± ${num(o.today.err_t_d)}`, unit: "t/d" }), hint: t("figTodayHint", { n: o.today.used, y: o.yesterday.mean_t_d === null ? "—" : num(o.yesterday.mean_t_d) }) },
      { label: "CO₂/SO₂", value: ratio(latest?.co2_so2 ?? null, 1), tone: tone(co2), hint: latest ? t("figRatioHint", { when: formatRelative(latest.at, now) }) : t("figRatioNone") },
    ]} />
  );
}

function Month({ volcano, o }: { volcano: string; o: Overview }) {
  const t = useGT();
  const daily = useDailyFlux(volcano, 30);
  const tr = useTrends(volcano, 30);
  const co2 = tr.data?.ratios.co2_so2;
  return (
    <Panel id="gs-month" title={t("monthTitle")} actions={<Link to="/gas/trends" className="text-sm text-link hover:underline">{t("openTrends")}</Link>}>
      {daily.error ? <ErrorState error={daily.error} onRetry={() => void daily.refetch()} /> : !daily.data ? <Loading label={t("loading")} /> : (
        <TimeStack label={t("monthTitle")} days={daily.data.map((d) => d.day)} panels={[
          { id: "flux", kind: "bars", size: 280, label: t("so2Flux"), unit: "t/d", color: "var(--gs-so2)", values: daily.data.map((d) => d.mean_t_d), err: daily.data.map((d) => d.err_t_d), dots: daily.data.map((d) => d.traverse_t_d),
            thresholds: [{ value: o.thresholds.flux_watch_t_d, label: t("level_watch"), tone: "warn" }, { value: o.thresholds.flux_warning_t_d, label: t("level_warning"), tone: "bad" }] },
          ...(co2 ? [{ id: "co2", kind: "line" as const, size: 140, label: "CO₂/SO₂", unit: "", color: "var(--gs-co2)", values: co2.map((d) => d.median), lo: co2.map((d) => d.min), hi: co2.map((d) => d.max), digits: 1 }] : []),
        ]} />
      )}
    </Panel>
  );
}

const ORDER: InstrumentState["state"][] = ["offline", "stale", "ok", "field", "night", "inactive"];

/** Every instrument with its latest value, those in trouble first. */
function Instruments({ instruments, states, now }: { instruments: Instrument[]; states: InstrumentState[]; now: number }) {
  const t = useGT();
  const [query, setQuery] = useState("");
  const mixed = !allSample(instruments);
  const rows = instruments
    .map((i) => ({ i, st: states.find((s) => s.instrument_id === i.id), state: states.find((s) => s.instrument_id === i.id)?.state ?? ("offline" as const) }))
    .filter(({ i }) => textMatches(query, `${i.display_name} ${t(`kind_${i.kind}`)}`))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.i.display_name.localeCompare(b.i.display_name));
  const paged = usePaged(rows, query);
  return (
    <Panel id="gs-instruments" title={t("instrumentsTitle")} actions={<ListFilter count={instruments.length} value={query} onChange={setQuery} />}>
      <Table label={t("instrumentsTitle")}>
        <thead>
          <tr><Th>{t("instrument")}</Th><Th>{t("status")}</Th><Th>{t("lastData")}</Th><Th align="right">{t("fluxTd")}</Th><Th align="right">CO₂/SO₂</Th><Th>{t("quality")}</Th></tr>
        </thead>
        <tbody>
          {paged.rows.map(({ i, st, state }) => {
            const to = i.kind === "multigas" ? `/gas/multigas?instrument=${i.id}` : i.kind === "scanning_doas" ? `/gas/doas?instrument=${i.id}` : "/gas/doas?tab=traverses";
            const quality = st?.scan?.quality ?? st?.reading?.quality;
            return (
              <tr key={i.id}>
                <Td>
                  <Link to={to} className="font-medium text-link hover:underline">{i.display_name}</Link> <span className="text-xs text-fg-muted">{t(`kind_${i.kind}`)}</span>{" "}
                  {mixed && i.origin === "sample" && <SampleBadge />}
                </Td>
                <Td><span className="inline-flex items-center gap-2 whitespace-nowrap"><span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: INSTRUMENT_STATE_COLOR[state] }} />{t(`is_${state}`)}</span></Td>
                <Td className="whitespace-nowrap">{st?.last_at ? formatRelative(st.last_at, now) : "—"}</Td>
                <Td align="right" className="whitespace-nowrap">{st?.scan ? `${num(st.scan.flux_t_d)} ± ${num(st.scan.flux_err_t_d)}` : "—"}</Td>
                <Td align="right">{ratio(st?.reading?.co2_so2, 1)}</Td>
                <Td>{quality ? t(`q_${quality}`) : "—"}</Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {rows.length > 25 && <Pager {...paged.pager} noun={t("instrumentsNoun")} />}
    </Panel>
  );
}
