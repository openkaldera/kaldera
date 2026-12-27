import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { formatDateTime, formatRelative } from "@openkaldera/app-sdk";
import { Button, Container, EmptyState, ErrorState, Loading, Pager, Select, useNow, usePaged } from "@openkaldera/ui";
import type { FlowEvent } from "../api/schemas";
import { kmh } from "../model/flow";
import { LaharPage, useLaharPermissions, useLT } from "../shared/frame";
import { RiverSchematic } from "../shared/RiverSchematic";
import { riverGauges, useLaharData, type LaharData } from "../shared/useLaharData";
import { DetectorSignals } from "./DetectorSignals";
import { ReviewBadge } from "./ReviewBadge";
import { ReviewDialog } from "./ReviewDialog";

const RANGES = { "6h": 6, "24h": 24, "3d": 72, "7d": 168 } as const;
type Range = keyof typeof RANGES;
const EARLIER = 5;

export function FlowPage() {
  const t = useLT();
  const q = useLaharData();
  if (!q.noVolcano && !q.error && q.data && q.data.rivers.length > 0) return <Flow d={q.data} />;
  return (
    <LaharPage title={t("flowTitle")}>
      {q.noVolcano ? (
        <EmptyState title={t("noVolcano")} description={t("noVolcanoBody")} headingLevel={2} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={q.refetch} />
      ) : q.pending || !q.data ? (
        <Loading label={t("loading")} />
      ) : (
        <EmptyState title={t("noRivers")} description={t("noRiversBody")} headingLevel={2} />
      )}
    </LaharPage>
  );
}

function Flow({ d }: { d: LaharData }) {
  const t = useLT();
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();
  const river = d.rivers.find((r) => r.id === params.get("river")) ?? d.rivers[0]!;
  const range = (params.get("range") as Range) in RANGES ? (params.get("range") as Range) : "6h";
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    p.set(k, v);
    setParams(p, { replace: true });
  };
  const detectors = d.detectors.filter((x) => x.river_id === river.id).sort((a, b) => a.distance_km - b.distance_km);
  const points = d.points.filter((p) => p.river_id === river.id);
  const events = d.events.filter((e) => e.river_id === river.id);
  const pending = events.filter((e) => e.status === "pending");
  const reviewed = events.filter((e) => e.status !== "pending");
  const live = events.find((e) => e.status !== "rejected" && now - Date.parse(e.detected_at) < 3 * 3_600_000) ?? null;
  const { rows: earlier, pager } = usePaged(reviewed, river.id, EARLIER);
  const end = Math.floor(now / 60_000) * 60_000;
  const from = new Date(end - RANGES[range] * 3_600_000).toISOString();
  const to = new Date(end).toISOString();
  return (
    <LaharPage
      title={t("flowTitle")}
      actions={
        <>
          <Select aria-label={t("river")} width="auto" value={river.id} onChange={(e) => set("river", e.target.value)} options={d.rivers.map((r) => ({ value: r.id, label: r.display_name }))} />
          <Select aria-label={t("range")} width="auto" value={range} onChange={(e) => set("range", e.target.value)} options={(Object.keys(RANGES) as Range[]).map((k) => ({ value: k, label: t(`range_${k}`) }))} />
        </>
      }
    >
      <div className="flex flex-col gap-[var(--d-gap)]">
        {pending.length > 0 && (
          <Container title={t("pendingTitle", { n: pending.length })} description={t("detectionsDescription")} flush>
            <ul className="divide-y divide-line">
              {pending.map((e) => <DetectionRow key={e.id} e={e} d={d} now={now} />)}
            </ul>
          </Container>
        )}
        <Container title={t("profileTitle", { river: river.display_name })} description={live ? undefined : t("profileQuiet")}>
          <RiverSchematic river={river} detectors={detectors} detectorStatus={d.overview.detectors} points={points} gauges={riverGauges(d, river.id)} event={live} now={now} />
        </Container>
        <Container title={t("signalsTitle")}>
          {detectors.length === 0 ? (
            <EmptyState title={t("noDetectors")} description={t("noDetectorsBody")} />
          ) : (
            <DetectorSignals d={d} river={river} detectors={detectors} events={events} from={from} to={to} />
          )}
        </Container>
        <Container title={t("earlierTitle")} flush>
          {reviewed.length === 0 ? (
            <p className="px-[var(--d-pad)] pb-[var(--d-pad)] text-sm text-fg-muted">{t("noDetections")}</p>
          ) : (
            <ul className="divide-y divide-line">
              {earlier.map((e) => <DetectionRow key={e.id} e={e} d={d} now={now} />)}
            </ul>
          )}
          {reviewed.length > EARLIER && <Pager page={pager.page} pageSize={pager.pageSize} total={pager.total} onPage={pager.onPage} noun={t("detectionsNoun")} />}
        </Container>
      </div>
    </LaharPage>
  );
}

function DetectionRow({ e, d, now }: { e: FlowEvent; d: LaharData; now: number }) {
  const t = useLT();
  const perms = useLaharPermissions();
  const [decision, setDecision] = useState<"confirm" | "reject" | null>(null);
  const river = d.rivers.find((r) => r.id === e.river_id)!;
  const first = d.detectors.find((x) => x.id === e.stations[0]?.detector_id);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-[var(--d-pad)] py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/lahar/flow/events/${e.id}`} className="font-semibold text-link hover:underline">
            {formatDateTime(e.detected_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
          </Link>
          <ReviewBadge status={e.status} />
          <span className="text-xs text-fg-muted">{formatRelative(e.detected_at, now)}</span>
        </div>
        <p className="mt-0.5 text-sm text-fg-muted">
          {t("detectionLine", { n: e.stations.length, first: first?.display_name ?? "", peak: Math.max(...e.stations.map((s) => s.peak)) })}
          {e.front_speed_ms !== null && ` · ${t("speedValue", { ms: e.front_speed_ms, kmh: kmh(e.front_speed_ms) })}`}
        </p>
        {e.review?.note && <p className="mt-0.5 text-xs text-fg-muted">{t("reviewNote", { who: e.review.by, note: e.review.note })}</p>}
      </div>
      {e.status === "pending" && perms.can("lahar.detections.review") && (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setDecision("reject")}>{t("reject")}</Button>
          <Button size="sm" variant="primary" onClick={() => setDecision("confirm")}>{t("confirm")}</Button>
        </div>
      )}
      <ReviewDialog event={e} decision={decision} river={river.display_name} onClose={() => setDecision(null)} />
    </li>
  );
}
