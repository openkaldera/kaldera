import { useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { SlidersHorizontal, X } from "lucide-react";
import { formatDateTime, formatNumber } from "@openkaldera/i18n";
import { useT } from "@openkaldera/app-sdk";
import { mediaUrl, useMediaObjectUrl, useMediaStreams, usePlatformPermissions } from "@openkaldera/sdk";
import { useNetwork } from "@openkaldera/registry";
import { Button, Card, CardHeader, EmptyState, ErrorState, FigureStrip, Flashbar, Loading, SegmentedControl, Select } from "@openkaldera/ui";
import { useCameraDetections, useCounts, useDomeCameras, useProfiles, type CameraBody, type DomeCamera } from "./api";
import { CountsChart, DetectionLanes, HeightChart, TimeAxis, VolumeChart } from "./Charts";
import { DetectionList, RegionFilter } from "./Detections";
import { bodyKeyed, Editor, StartTracking } from "./Editor";
import { domeMessages } from "./messages";
import { hourSpan, nextRoiId, volumeScale } from "./model";
import { OverlayLegend, StillOverlay } from "./StillOverlay";

const UPDATE = "infrasound.cameras.update";
const RANGES = [24, 168, 720] as const;
type Hours = (typeof RANGES)[number];

/**
 * Dome growth and rockfall seen by a station camera: the newest still with the foot, the regions and recent outlines,
 * beside it the detections, and below volume, height and rockfalls on one time axis. What is measured is adjusted on
 * the still in the tracking settings, which take the place of the results while they are open.
 */
export function DomePage() {
  const t = useT(domeMessages);
  const [params, setParams] = useSearchParams();
  const cams = useDomeCameras();
  const media = useMediaStreams(["image"]);
  const net = useNetwork();
  const perms = usePlatformPermissions([UPDATE]);
  const can = perms.can(UPDATE);
  const reason = perms.reason(UPDATE);
  const [hours, setHours] = useState<Hours>(168);
  const [now] = useState(() => Date.now());
  const { from, to } = useMemo(() => hourSpan(hours, now), [hours, now]);

  const tracked = cams.data?.cameras ?? [];
  const untracked = (cams.data?.streams ?? []).filter((s) => !s.configured);
  const options = [
    ...tracked.map((c) => ({ value: c.sid, label: c.label || c.sid })),
    ...untracked.map((s) => ({ value: s.sid, label: t("notTracked", { label: [s.station, s.sensor].filter(Boolean).join(" ") || s.sid }) })),
  ];
  const sid = options.find((o) => o.value === params.get("sid"))?.value ?? options[0]?.value ?? null;
  const camera = tracked.find((c) => c.sid === sid) ?? null;
  const stream = untracked.find((s) => s.sid === sid) ?? null;
  const latest = (media.data ?? []).find((s) => s.sid === sid)?.latest ?? null;
  const volcanoes = (net.data?.volcanoes ?? []).map((v) => ({ value: v.id, label: v.display_name || v.name || v.id }));

  if (cams.isPending) return <Loading label={t("loading")} />;
  return (
    <div className="flex flex-col gap-[var(--d-gap)] p-[min(0.75rem,var(--d-pad))]">
      <header className="flex flex-wrap items-center gap-x-[var(--d-gap-s)] gap-y-2">
        <h1 className="text-lg font-semibold text-fg">{t("title")}</h1>
        {options.length > 0 && (
          <Select width="auto" aria-label={t("camera")} options={options} value={sid ?? ""} onChange={(e) => setParams((p) => (p.set("sid", e.target.value), p), { replace: true })} />
        )}
        {camera && (
          <SegmentedControl
            label={t("range")}
            value={String(hours)}
            onChange={(h) => setHours(Number(h) as typeof hours)}
            options={RANGES.map((h) => ({ value: String(h), label: t(`range${h}`) }))}
          />
        )}
        {camera?.processed_to && <span className="ms-auto text-xs text-fg-muted">{t("processedTo", { time: formatDateTime(camera.processed_to) })}</span>}
      </header>
      {cams.isError ? (
        <ErrorState error={cams.error} onRetry={() => cams.refetch()} />
      ) : !sid ? (
        <EmptyState title={t("noCameras")} description={t("noCamerasHint")} />
      ) : camera ? (
        <Tracked key={`${camera.sid}:${camera.version}`} camera={camera} latest={latest} from={from} to={to} volcanoes={volcanoes} can={can} reason={reason} onReload={() => cams.refetch()} />
      ) : (
        <div className="grid items-start gap-[var(--d-gap)] lg:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
          <StillPanel sid={sid} label={stream?.station ?? sid} latest={latest} body={null} profiles={[]} />
          <StartTracking sid={sid} label={[stream?.station, stream?.sensor].filter(Boolean).join(" ")} thermal={/thermal|ir/i.test(stream?.sensor ?? "")} volcanoes={volcanoes} can={can} reason={reason} />
        </div>
      )}
    </div>
  );
}

type Latest = { start: string; sha256: string } | null;

function Tracked({ camera, latest, from, to, volcanoes, can, reason, onReload }: { camera: DomeCamera; latest: Latest; from: string; to: string; volcanoes: { value: string; label: string }[]; can: boolean; reason?: string; onReload: () => void }) {
  const t = useT(domeMessages);
  const [draft, setDraft] = useState<CameraBody>(() => bodyKeyed(camera));
  const [editing, setEditing] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [roi, setRoi] = useState<string | null>(null);
  const profiles = useProfiles(camera.sid, from, to, 8);
  const counts = useCounts(camera.sid, from, to);
  const dets = useCameraDetections(camera.sid, from, to);
  const rows = profiles.data?.profiles ?? [];
  const last = rows[rows.length - 1] ?? null;
  const c = counts.data;
  const sum = (a: number[] | null | undefined) => (a ?? []).reduce((s, v) => s + v, 0);
  const scale = volumeScale(last ? [last.volume_change_m3] : []);
  const saved = bodyKeyed(camera);
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const span = { from: Date.parse(from), to: Date.parse(to) };
  const still = (
    <StillPanel
      sid={camera.sid}
      label={camera.label || camera.sid}
      latest={latest}
      body={editing ? draft : saved}
      profiles={rows}
      editable={editing && can}
      drawing={drawing}
      onChange={setDraft}
      onDrawn={(r) => {
        setDrawing(false);
        const id = nextRoiId(draft.rois);
        setDraft({ ...draft, rois: [...draft.rois, { id, name: id, kind: "rockfall", ...r }] });
      }}
      actions={
        <>
          {!editing && changed && <span className="text-xs font-medium text-warn">{t("unsavedShort")}</span>}
          <Button size="sm" variant="secondary" aria-pressed={editing} onClick={() => { setDrawing(false); setEditing(!editing); }}>
            {editing ? <X aria-hidden className="size-4" /> : <SlidersHorizontal aria-hidden className="size-4" />}
            {editing ? t("editClose") : t("editOpen")}
          </Button>
        </>
      }
    />
  );
  const problem = camera.error && <Flashbar tone="warn" title={t("problemTitle")}>{camera.error}</Flashbar>;

  return (
    <>
      {problem}
      {!editing && <FigureStrip
        label={t("title")}
        items={[
          { label: t("tileVolume"), lead: true, value: last ? formatNumber(last.volume_change_m3 / scale.by, { maximumFractionDigits: 2, signDisplay: "exceptZero" }) : "—", unit: last ? scale.unit : undefined, tone: last && last.volume_change_m3 > 0 ? "warn" : "neutral", hint: profiles.data?.reference ? t("sinceRef", { time: formatDateTime(profiles.data.reference) }) : t("noProfile") },
          { label: t("tileHeight"), value: last ? formatNumber(last.height_m, { maximumFractionDigits: 1 }) : "—", unit: last ? "m" : undefined, hint: last ? formatDateTime(last.time) : undefined },
          { label: t("tileQuality"), value: last ? formatNumber(last.quality, { style: "percent", maximumFractionDigits: 0 }) : "—", tone: last && last.quality < 0.4 ? "warn" : "neutral" },
          { label: t("tileRockfall"), value: c ? formatNumber(sum(c.rockfall)) : "—", hint: c ? (c.seismic ? t("rockfallSub", { seismic: formatNumber(sum(c.seismic)), linked: formatNumber(sum(c.linked)) }) : t("rockfallSubNoSeismic", { linked: formatNumber(sum(c.linked)) })) : undefined },
        ]}
      />}
      <div className={editing ? "grid items-start gap-[var(--d-gap)] lg:grid-cols-[minmax(0,3fr)_minmax(22rem,2fr)]" : "grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,1fr)_26rem]"}>
        <div className={editing ? "min-w-0 lg:sticky lg:top-2" : "min-w-0"}>{still}</div>
        {editing ? (
          <Editor camera={camera} draft={draft} setDraft={setDraft} volcanoes={volcanoes} can={can} reason={reason} drawing={drawing} setDrawing={setDrawing} onReload={onReload} />
        ) : (
        <div className="min-w-0 xl:relative xl:min-h-96">
          <Card className="xl:absolute xl:inset-0 xl:overflow-y-auto">
            <CardHeader title={dets.data ? t("detTitle", { n: dets.data.length }) : t("detNounTitle")} />
            {dets.isError ? (
              <ErrorState error={dets.error} onRetry={() => dets.refetch()} />
            ) : dets.data ? (
              <>
                {dets.data.length > 0 && <RegionFilter detections={dets.data} rois={camera.rois} selected={roi} onSelect={setRoi} />}
                <DetectionList detections={dets.data} rois={camera.rois} selected={roi} />
              </>
            ) : (
              <Loading label={t("loading")} />
            )}
          </Card>
        </div>
        )}
      </div>
      {!editing && <Card>
        <CardHeader title={t("overTimeTitle")} />
        <div className="flex flex-col gap-4 px-4 pb-4">
          {profiles.isError ? (
            <ErrorState error={profiles.error} onRetry={() => profiles.refetch()} />
          ) : rows.length ? (
            <>
              <VolumeChart profiles={rows} span={span} />
              <HeightChart profiles={rows} span={span} />
            </>
          ) : (
            <p className="text-sm text-fg-muted">{profiles.isPending ? t("loading") : t("noData")}</p>
          )}
          {counts.isError ? (
            <ErrorState error={counts.error} onRetry={() => counts.refetch()} />
          ) : c ? (
            <>
              {c.seismic === null && <Flashbar tone="warn" title={t("countsNoSeismic")} />}
              <CountsChart counts={c} span={span} />
            </>
          ) : (
            <Loading label={t("loading")} />
          )}
          {dets.data && <DetectionLanes detections={dets.data} rois={camera.rois} span={span} selected={roi} />}
          <TimeAxis span={span} />
        </div>
      </Card>}
    </>
  );
}

function StillPanel({
  sid,
  label,
  latest,
  body,
  profiles,
  editable = false,
  drawing = false,
  onChange = () => {},
  onDrawn = () => {},
  actions,
}: {
  sid: string;
  label: string;
  latest: Latest;
  body: CameraBody | null;
  profiles: NonNullable<ReturnType<typeof useProfiles>["data"]>["profiles"];
  editable?: boolean;
  drawing?: boolean;
  onChange?: (b: CameraBody) => void;
  onDrawn?: (r: { x: number; y: number; w: number; h: number }) => void;
  actions?: ReactNode;
}) {
  const t = useT(domeMessages);
  const { src, failed } = useMediaObjectUrl(latest ? mediaUrl(sid, latest.sha256) : null);
  const alt = latest ? t("stillAlt", { label, time: formatDateTime(latest.start) }) : t("noStill");
  const shaped = profiles.filter((p) => p.x_m).length;
  return (
    <Card>
      <CardHeader title={t("stillTitle")} description={latest ? formatDateTime(latest.start) : undefined} actions={actions} />
      {!latest || (failed && !src) ? (
        <p className="px-4 pb-4 text-sm text-fg-muted">{t("noStillHint")}</p>
      ) : (
        <div className="grid gap-2 px-3 pb-3">
          <StillOverlay
            src={src}
            alt={alt}
            body={body ?? EMPTY}
            profiles={profiles}
            editable={editable}
            drawing={drawing}
            onChange={onChange}
            onDrawn={onDrawn}
          />
          {body && <OverlayLegend body={body} profiles={shaped} />}
        </div>
      )}
    </Card>
  );
}

const EMPTY: CameraBody = {
  volcano: "",
  label: "",
  kind: "visible",
  enabled: false,
  baseline: null,
  sky: "bright",
  distance_m: 5000,
  hfov_deg: 45,
  rois: [],
  levels: { change: 25, min_changed: 0.004, glow: 200, min_hot_px: 20 },
  profile_every_min: 10,
  link_window_s: 60,
};
