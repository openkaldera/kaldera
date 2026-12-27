import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Images } from "lucide-react";
import { formatDateTime, formatNumber, formatRelative } from "@openkaldera/app-sdk";
import { Button, Container, EmptyState, ErrorState, FigureStrip, Loading, useNow } from "@openkaldera/ui";
import { useFlowEvent } from "../api/client";
import type { DownstreamPoint, FlowEvent } from "../api/schemas";
import { AlarmActions } from "../alarms/AlarmActions";
import { kmh } from "../model/flow";
import { galleryHref, nearestCamera, useCameras } from "../shared/cameras";
import { LaharPage, useLaharPermissions, useLT } from "../shared/frame";
import { RiverSchematic } from "../shared/RiverSchematic";
import { km, pointKindLabel, useEtaText } from "../shared/ui";
import { alarmOf, riverGauges, useLaharData } from "../shared/useLaharData";
import { DetectorSignals } from "./DetectorSignals";
import { ReviewBadge } from "./ReviewBadge";
import { ReviewDialog } from "./ReviewDialog";

const time = (iso: string, seconds = false) => formatDateTime(iso, { hour: "2-digit", minute: "2-digit", ...(seconds && { second: "2-digit" }), hourCycle: "h23" });
const ARRIVALS = 6;

export function FlowEventPage() {
  const t = useLT();
  const { id = "" } = useParams();
  const q = useLaharData();
  const ev = useFlowEvent(id);
  const now = useNow(15_000);
  const perms = useLaharPermissions();
  const navigate = useNavigate();
  const cams = useCameras();
  const [decision, setDecision] = useState<"confirm" | "reject" | null>(null);
  if (ev.error) return <LaharPage title={t("detectionTitle")}><ErrorState error={ev.error} onRetry={() => ev.refetch()} /></LaharPage>;
  if (q.error) return <LaharPage title={t("detectionTitle")}><ErrorState error={q.error} onRetry={q.refetch} /></LaharPage>;
  if (!ev.data || !q.data) return <LaharPage title={t("detectionTitle")}><Loading label={t("loading")} /></LaharPage>;
  const e = ev.data;
  const d = q.data;
  const river = d.rivers.find((r) => r.id === e.river_id);
  if (!river) return <LaharPage title={t("detectionTitle")}><EmptyState title={t("riverGone")} description={t("riverGoneBody")} headingLevel={2} /></LaharPage>;
  const detectors = d.detectors.filter((x) => x.river_id === river.id).sort((a, b) => a.distance_km - b.distance_km);
  const points = d.points.filter((p) => p.river_id === river.id);
  const alarm = alarmOf(d, river.id);
  const seen = detectors.filter((x) => e.stations.some((s) => s.detector_id === x.id));
  const lowest = seen[seen.length - 1];
  const cam = lowest ? nearestCamera(cams, lowest) : null;
  const onset = e.stations.find((s) => s.detector_id === seen[0]?.id)?.onset ?? e.detected_at;
  const peak = [...e.stations].sort((a, b) => b.peak - a.peak)[0];
  const holds = !!alarm && alarm.flow_event_id === e.id;
  const winFrom = new Date(Date.parse(onset) - 45 * 60_000).toISOString();
  const winTo = new Date(Math.min(now, Date.parse(onset) + 2.5 * 3_600_000)).toISOString();
  const title = t("detectionHeading", { river: river.display_name, when: formatDateTime(e.detected_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) });

  return (
    <LaharPage
      title={title}
      meta={
        <>
          <ReviewBadge status={e.status} />
          {e.review && <span>{e.review.note ? t("reviewNote", { who: e.review.by, note: e.review.note }) : e.review.by}</span>}
        </>
      }
      actions={
        <>
          {e.status === "pending" && perms.can("lahar.detections.review") && (
            <>
              <Button onClick={() => setDecision("reject")}>{t("reject")}</Button>
              <Button variant={holds ? "secondary" : "primary"} onClick={() => setDecision("confirm")}>{t("confirm")}</Button>
            </>
          )}
          {e.status === "confirmed" && !e.lahar_id && perms.can("lahar.lahars.update") && <Button onClick={() => navigate(`/lahar/events?record=${e.id}`)}>{t("recordLahar")}</Button>}
          {e.lahar_id && <Link to={`/lahar/events?open=${e.lahar_id}`} className="text-sm text-link hover:underline">{t("openLahar")}</Link>}
        </>
      }
    >
      <div className="flex flex-col gap-[var(--d-gap)]">
        {holds && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-bad-soft px-4 py-3">
            <p className="text-sm font-semibold text-bad">{t("detectionHoldsAlarm", { river: river.display_name })}</p>
            <AlarmActions river={river} alarm={alarm} points={points} event={e} volcano={d.volcano.name} size="md" />
          </div>
        )}
        <FigureStrip
          label={t("detectionFacts")}
          items={[
            { label: t("frontSpeed"), value: e.front_speed_ms === null ? "–" : formatNumber(e.front_speed_ms), unit: e.front_speed_ms === null ? undefined : t("unitMs"), hint: e.front_speed_ms === null ? t("speedUnknown") : t("speedKmh", { v: kmh(e.front_speed_ms) }), lead: true },
            { label: t("detectedAt"), value: time(e.detected_at, true), hint: formatRelative(e.detected_at, now) },
            { label: t("peakAmplitude"), value: peak ? formatNumber(peak.peak) : "–", unit: t("unitCounts"), hint: d.detectors.find((x) => x.id === peak?.detector_id)?.display_name },
            { label: t("seenBy"), value: e.stations.length, hint: t("ofRiver", { n: detectors.length }) },
          ]}
        />
        <div className="grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
          <Container title={t("profileTitle", { river: river.display_name })}>
            <RiverSchematic river={river} detectors={detectors} detectorStatus={d.overview.detectors} points={points} gauges={riverGauges(d, river.id)} event={e} now={now} />
          </Container>
          <Container title={t("arrivalsTitle")} description={e.front_speed_ms === null ? t("arrivalsAssumed") : undefined}>
            <Arrivals e={e} points={points} now={now} />
          </Container>
        </div>
        <Container
          title={t("signalsTitle")}
          actions={
            <Link to={galleryHref(onset, cam?.key)} className="inline-flex items-center gap-1 text-sm text-link hover:underline">
              <Images aria-hidden className="size-4" />
              {t("photosAround")}
            </Link>
          }
        >
          <DetectorSignals d={d} river={river} detectors={seen} events={[e]} from={winFrom} to={winTo} measured={e.stations} />
        </Container>
      </div>
      <ReviewDialog event={e} decision={decision} river={river.display_name} onClose={() => setDecision(null)} />
    </LaharPage>
  );
}

function Arrivals({ e, points, now }: { e: FlowEvent; points: DownstreamPoint[]; now: number }) {
  const t = useLT();
  const etaText = useEtaText();
  const [all, setAll] = useState(false);
  const list = e.arrivals.flatMap((a) => {
    const p = points.find((x) => x.id === a.point_id);
    return p ? [{ a, p }] : [];
  });
  if (list.length === 0) return <EmptyState title={t("noArrivals")} description={t("noArrivalsBody")} />;
  // The places the front has yet to reach come before the passed ones when not all fit.
  const first = [...list].sort((x, y) => Number(x.a.passed) - Number(y.a.passed)).slice(0, ARRIVALS);
  const shown = all ? list : list.filter((x) => first.includes(x));
  return (
    <>
      <ul className="flex flex-col divide-y divide-line">
        {shown.map(({ a, p }) => (
          <li key={a.point_id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="text-sm font-medium text-fg">{p.display_name}</div>
              <div className="text-xs text-fg-muted">
                {pointKindLabel(t, p.kind)} · {t("kmShort", { km: km(p.distance_km) })}
                {p.population ? ` · ${t("population", { n: p.population })}` : ""}
              </div>
            </div>
            <div className="shrink-0 text-end tabular-nums">
              <div className="text-sm font-semibold text-fg">{time(a.eta)}</div>
              <div className={a.passed ? "text-xs text-fg-muted" : "text-xs font-semibold text-bad"}>{etaText(a, now)}</div>
            </div>
          </li>
        ))}
      </ul>
      {list.length > ARRIVALS && (
        <Button variant="ghost" size="sm" className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t("showFewer") : t("showAllPlaces", { n: list.length })}
        </Button>
      )}
    </>
  );
}
