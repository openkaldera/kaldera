/** One event: its waveform beside its location, then what they rest on, the pictures and the history. */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Check, MoreHorizontal } from "lucide-react";
import { formatNumber, useDisplayZone, useLocale, useNotify, useT } from "@openkaldera/app-sdk";
import { resourceName, shortLabel, toChannel, usePermissions, useStreams } from "@openkaldera/sdk";
import { WhoHasAccess } from "@openkaldera/registry";
import { Button, buttonClass, Card, CardHeader, EmptyState, ErrorState, FigureStrip, linkButtonClass, Loading, Menu, PageHeader, Table, Td, Th } from "@openkaldera/ui";
import { SeismogramView, zoneLabel, type Seismogram, type SeismoTrack } from "@openkaldera/wavecharts";
import { useQueryClient } from "@tanstack/react-query";
import { useRecordVolcano } from "@openkaldera/registry";
import { applyChange, MAIN, MAIN_FALLBACK, useCatalogueRights, restoreEvent, typeInfo, useEvent, useEventStream, useEventTypes, useRevisions, useVolcanoes, waveClient, downloadQuakeml, eventQuakemlUrl } from "../api";
import { StatusPill, TypePill } from "./pills";
import { pickerMessages } from "../messages";
import { EventCameras } from "./EventCameras";
import { EventFiles } from "./EventFiles";
import { OriginCard } from "./OriginCard";
import { OriginHistory } from "./OriginHistory";
import { MagnitudeBasisNotice } from "./MagnitudeBasisNotice";
import { MomentTensorView } from "./momentTensor/MomentTensorView";
import { SourceMechanism } from "./SourceMechanism";
import { EventPicks } from "./EventPicks";
import { EventSuggestion } from "./EventSuggestion";
import { originHistory, originNames } from "./eventModel";
import { percent } from "../picker/SuggestionCard";
import { orderedMagnitudes, suggestionState } from "../picker/suggestion";
import { CopyToDialog } from "../catalogues/CopyToDialog";
import { EventCatalogue, ProposeButton } from "../catalogues/EventCatalogue";
import { useCatalogueList } from "../catalogues/useCurrentCatalogue";
import { formatDuration, formatEnergy, formatMagnitude, localTime } from "../shared/util";
import { polarityOf } from "../picker/useCatalogueSync";

export function EventPage() {
  const t = useT(pickerMessages);
  const notify = useNotify();
  const locale = useLocale();
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const ev = useEvent(id);
  const revisions = useRevisions(id);
  const types = useEventTypes();
  const volcanoes = useVolcanoes();
  const streams = useStreams();
  const { list: catalogues } = useCatalogueList();
  const e = ev.data;
  const eventCatalogue = catalogues.find((c) => c.id === (e?.catalogue ?? MAIN)) ?? null;
  const rights = useCatalogueRights(eventCatalogue ?? { ...MAIN_FALLBACK, id: e?.catalogue ?? MAIN });
  const eventName = e ? e.name || resourceName("event", e.catalogue || MAIN, e.id) : undefined;
  const perms = usePermissions(eventName, ["events.events.review", "events.events.propose"]);
  useEventStream(e?.volcano ?? null, undefined, e?.catalogue ?? MAIN);
  useRecordVolcano(e?.volcano);
  const [copyOpen, setCopyOpen] = useState(false);
  const volcano = volcanoes.data?.find((v) => v.id === e?.volcano);
  const tz = useDisplayZone(volcano?.timezone);
  const [seis, setSeis] = useState<Seismogram | null>(null);
  const [restoring, setRestoring] = useState(false);

  // Tracks: the picked streams, else the volcano's magnitude streams, else the first arrival's station.
  const tracks: SeismoTrack[] = useMemo(() => {
    if (!e) return [];
    const all = (streams.data ?? []).map(toChannel);
    const sids = [...new Set([...e.picks.map((p) => p.sid), ...e.amplitudes.map((a) => a.sid), ...(volcano?.magnitude?.streams ?? []), e.first_station].filter(Boolean))];
    return sids
      .map((sid) => all.find((c) => c.sid === sid))
      .filter((c): c is NonNullable<typeof c> => !!c && c.kind === "waveform")
      .slice(0, 8)
      .map((c) => ({ id: c.sid, sid: c.sid, label: shortLabel(c), gain: c.gain ?? undefined, gainUnit: c.gain_unit ?? undefined }));
  }, [e, streams.data, volcano]);

  useEffect(() => {
    if (!seis || !e || tracks.length === 0) return;
    const start = Date.parse(e.time);
    const end = start + e.duration_s * 1000;
    const pad = Math.max(20_000, (end - start) * 0.5);
    seis.setTracks(tracks);
    seis.setFilter("bp:1:15");
    seis.setWindow(start - pad, end + pad);
    seis.setPickWindow({ start, end });
    seis.setPicks(e.picks.filter((p) => p.phase === "P" || p.phase === "S").map((p) => ({ id: `${p.sid}:${p.phase}`, trackId: p.sid, sid: p.sid, phase: p.phase as "P" | "S", time: Date.parse(p.time), polarity: polarityOf(p.polarity) })));
  }, [seis, e, tracks]);

  if (ev.isPending) return <Loading label={t("loading")} />;
  if (ev.isError) {
    const status = (ev.error as { status?: number }).status;
    return status === 404 ? <EmptyState headingLevel={1} title={t("notFound")} description={t("notFoundBody")} /> : <ErrorState error={ev.error} onRetry={() => ev.refetch()} />;
  }
  if (!e) return null;
  const info = typeInfo(types.data, e.type, locale);
  const magnitudes = orderedMagnitudes(e, volcano?.magnitude?.order);
  const preferred = magnitudes.find((m) => m.preferred);
  const originName = originNames(originHistory(e));
  const others = magnitudes.filter((m) => m !== preferred);
  const pickerLink = `../../picker?event=${encodeURIComponent(e.id)}${e.catalogue === MAIN ? "" : `&catalogue=${encodeURIComponent(e.catalogue)}`}`;
  const plusMinus = (v: number | null) => (v ? ` ± ${formatNumber(v, { maximumFractionDigits: 2 })}` : "");
  const exportQuakeml = async () => {
    try {
      await downloadQuakeml(eventQuakemlUrl(e.id), `${e.volcano}-${e.time.slice(0, 19).replace(/[:]/g, "")}-${e.id.slice(0, 8)}.quakeml.xml`);
    } catch (err) {
      notify({ type: "error", header: t("exportFailed", { message: err instanceof Error ? err.message : String(err) }) });
    }
  };
  const labelOf = (sid: string) => {
    const c = (streams.data ?? []).find((x) => x.sid === sid);
    return c ? shortLabel(c) : sid.replace(/^FDSN:/, "");
  };

  return (
    <>
      <PageHeader
        title={t("detailTitle", { type: info.name, time: localTime(e.time, tz) })}
        meta={
          <>
            <TypePill code={e.type} color={info.color} title={info.name} />
            <StatusPill status={e.evaluation_status} />
            {e.deleted_at && <span className="font-semibold text-bad">{t("deleted")}</span>}
            <span>{[volcano?.display_name ?? e.volcano, zoneLabel(tz), e.method ? t("detectedBy", { method: e.method }) : e.evaluation_mode === "automatic" ? t("automatic") : t("manual"), t("version", { n: e.version })].join(" · ")}</span>
            {e.classification && suggestionState(e.type, e.classification) === "matches" && (
              <span className="inline-flex items-center gap-1.5">
                <Check aria-hidden className="size-4 text-ok" />
                {t("suggestionMatches", { pct: percent(e.classification.confidence) })}
              </span>
            )}
          </>
        }
        actions={
          <>
            {e.deleted_at && (
              <Button
                loading={restoring}
                disabledReason={perms.reason("events.events.review")}
                onClick={async () => {
                  setRestoring(true);
                  try {
                    const r = await restoreEvent(e.id);
                    if (r) applyChange(qc, "restore", r);
                  } finally {
                    setRestoring(false);
                  }
                }}
              >
                {t("restore")}
              </Button>
            )}
            <Menu
              label={t("eventMore")}
              className={buttonClass("ghost", "md", true)}
              items={[
                ...(e.deleted_at ? [] : [{ key: "copy", label: t("copyToCatalogue"), onSelect: () => setCopyOpen(true) }]),
                { key: "quakeml", label: t("exportQuakeml"), onSelect: () => void exportQuakeml() },
              ]}
            >
              <MoreHorizontal aria-hidden className="size-4" />
            </Menu>
            {!e.deleted_at && e.catalogue !== MAIN && <ProposeButton e={e} disabledReason={perms.reason("events.events.propose")} />}
            {!e.deleted_at && (
              <Link to={pickerLink} relative="path" className={linkButtonClass("primary")}>
                {t("openInPicker")}
              </Link>
            )}
          </>
        }
      />

      <EventCatalogue e={e} catalogue={eventCatalogue} rights={rights} names={new Map(catalogues.map((c) => [c.id, c.display_name || c.id]))} />
      <CopyToDialog open={copyOpen} onClose={() => setCopyOpen(false)} events={[e.id]} from={e.catalogue} />

      <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
        <MagnitudeBasisNotice event={e} pickerLink={`${pickerLink}&dock=magnitude`} />
        <FigureStrip
          items={[
            {
              label: t("magnitude"),
              lead: true,
              value: e.magnitude != null ? `${e.magnitude_type || "ML"} ${formatMagnitude(e.magnitude)}` : "–",
              hint: (
                <>
                  <span title={[preferred?.method || e.magnitude_method, preferred?.station_count ? t("magnitudeStations", { n: preferred.station_count }) : ""].filter(Boolean).join(" · ") || undefined}>
                    {[plusMinus(preferred?.uncertainty ?? null).trim(), e.magnitude_method, preferred?.origin_id && originName.get(preferred.origin_id)].filter(Boolean).join(" · ")}
                  </span>
                  {others.map((m) => (
                    <span key={`${m.type}-${m.origin_id}-${m.evaluation_mode}`} title={m.method || undefined} className="block tabular-nums">
                      {m.type} {formatMagnitude(m.value)}
                      {plusMinus(m.uncertainty)}
                      {m.origin_id && originName.has(m.origin_id) && ` · ${originName.get(m.origin_id)}`}
                    </span>
                  ))}
                </>
              ),
            },
            { label: t("energy"), value: formatEnergy(e.energy_j), hint: e.energy_method || undefined },
            { label: t("colDuration"), value: formatDuration(e.duration_s) },
          ]}
        />
        <EventSuggestion event={e} types={types.data ?? []} />
        {e.note && <p className="whitespace-pre-line break-words rounded-xl bg-surface px-[min(1rem,var(--d-pad))] py-3 text-sm text-fg">{e.note}</p>}

        <div className="grid min-w-0 gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_24rem]">
          <Card>
            <CardHeader title={t("waveform")} />
            {tracks.length === 0 ? (
              <EmptyState title={t("noStreams")} description={t("noStreamsBody")} />
            ) : (
              <SeismogramView
                client={waveClient()}
                timeZone={tz}
                label={t("seismogramLabel", { count: tracks.length })}
                className="outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                style={{ height: Math.max(340, 60 + tracks.length * 70) }}
                onReady={setSeis}
              />
            )}
          </Card>
          <OriginCard origin={e.origin} timeZone={tz} />
        </div>

        <EventPicks event={e} timeZone={tz} labelOf={labelOf} />
        <OriginHistory event={e} timeZone={tz} canReview={perms.can("events.events.review")} reviewReason={perms.reason("events.events.review")} onChanged={(x) => applyChange(qc, "update", x)} />
        <SourceMechanism event={e} timeZone={tz} />
        {(e.origin || e.moment_tensors.length > 0 || e.moment_tensor) && !e.deleted_at && (
          <Card>
            <CardHeader title={t("mtTitle")} />
            <div className="px-[min(1rem,var(--d-pad))] pb-4">
              <MomentTensorView event={e} timeZone={tz} labelOf={labelOf} onChanged={(x) => applyChange(qc, "update", x)} />
            </div>
          </Card>
        )}

        <EventCameras event={e} timeZone={tz} title={`${info.name} ${localTime(e.time, tz)}`} />
        <EventFiles event={e} />

        <div className="grid min-w-0 gap-[var(--d-gap)] lg:grid-cols-2">
          <Card>
            <CardHeader title={t("amplitudesTitle")} />
            {e.amplitudes.length === 0 ? (
              <p className="px-[min(1rem,var(--d-pad))] pb-4 text-sm text-fg-muted">{t("noAmplitudesBody")}</p>
            ) : (
              <Table label={t("amplitudesTitle")}>
                <thead>
                  <tr>
                    <Th>{t("colStream")}</Th>
                    <Th align="right">{t("colValue")}</Th>
                    <Th>{t("colMethod")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {e.amplitudes.map((a) => (
                    <tr key={`${a.sid}-${a.type}`}>
                      <Td>{labelOf(a.sid)}</Td>
                      <Td align="right">{formatNumber(a.value, { maximumSignificantDigits: 4 })} {a.unit}</Td>
                      <Td><span className="text-xs text-fg-muted">{a.method}</span></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          <Card>
            <CardHeader title={t("history")} />
            {revisions.isPending ? (
              <Loading />
            ) : revisions.isError ? (
              <div className="p-4"><ErrorState error={revisions.error} /></div>
            ) : (
              <ol className="max-h-80 overflow-y-auto px-[min(1rem,var(--d-pad))] pb-3 text-sm" tabIndex={0} aria-label={t("history")}>
                {[...(revisions.data ?? [])].reverse().map((r) => (
                  <li key={r.seq} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line py-2 first:border-t-0">
                    <span className="text-fg">
                      {t(`action_${r.action}` as "action_create")} <span className="text-fg-muted">· {t("version", { n: r.version })}</span>
                    </span>
                    <span className="text-xs tabular-nums text-fg-muted">{localTime(r.at, tz)} · {r.actor}</span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
        {eventName && <WhoHasAccess resource={eventName} />}
      </div>
    </>
  );
}
