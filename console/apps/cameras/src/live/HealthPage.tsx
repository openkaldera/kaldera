import { useEffect, useId, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { AlertTriangle, Gauge, SlidersHorizontal } from "lucide-react";
import { useNotify } from "@openkaldera/app-sdk";
import { useLiveHealth, useLiveSettings, usePlatformPermissions, useSaveLiveSettings, type FeedHealth } from "@openkaldera/sdk";
import { Button, Card, Dialog, EmptyState, ErrorState, Field, FieldError, FigureStrip, inputClass, Loading, PageHeader, Pager, StatusGlyph, Table, Td, Th, useNow, usePaged, type Freshness } from "@openkaldera/ui";
import { feedKey, type Cam } from "../cams";
import { liveHref } from "../links";
import { useCams } from "../shared/hooks";
import { useAppPath } from "../shared/path";
import { fmt } from "../text";
import { firstFrameScale, modeOf, offlineMinutesOf, summarize, type FeedMode } from "./health";
import { useStreamT } from "./streamMessages";

const MODE_KEY: Record<FeedMode, "modeWarm" | "modeHeld" | "modeOnDemand"> = { warm: "modeWarm", overLimit: "modeHeld", onDemand: "modeOnDemand" };

const secs = (ms: number) => fmt.count(Math.round(ms / 100) / 10);

/** Each managed feed's last day of viewing: how fast the first picture came, stalls, the link, key frames and cost. */
export function HealthPage() {
  const t = useStreamT();
  const q = useLiveHealth();
  const { cams } = useCams();
  const now = useNow(15_000);
  const byId = new Map(cams.filter((c) => c.feed).map((c) => [c.feed!.id, c]));
  return (
    <>
      <PageHeader title={t("healthTitle")} description={q.data ? t("healthWindow", { hours: q.data.window_hours }) : undefined} actions={<Settings />} />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className="flex flex-col gap-[var(--d-gap)]">
          {q.data.feeds.length === 0 ? (
            <EmptyState icon={Gauge} title={t("healthEmpty")} description={t("healthEmptyHint")} />
          ) : (
            <>
              <Summary feeds={q.data.feeds} now={now} offlineMinutes={q.data.offline_warn_minutes} />
              <FeedTable feeds={q.data.feeds} byId={byId} now={now} offlineMinutes={q.data.offline_warn_minutes} />
            </>
          )}
        </div>
      )}
    </>
  );
}

function Summary({ feeds, now, offlineMinutes }: { feeds: FeedHealth[]; now: number; offlineMinutes: number }) {
  const t = useStreamT();
  const s = summarize(feeds, now, offlineMinutes);
  const ms = (v: number | null) => (v === null ? "–" : t("seconds", { s: secs(v) }));
  return (
    <FigureStrip
      label={t("healthTitle")}
      items={[
        { label: t("tileFirstFrame"), lead: true, value: ms(s.firstFrameP50), hint: t("tileFirstFrameSplit", { warm: ms(s.warmP50), cold: ms(s.coldP50) }) },
        { label: t("tileOffline"), value: fmt.count(s.offline), tone: s.offline ? "bad" : "neutral" },
        { label: t("tileSlowKeyframes"), value: fmt.count(s.slowKeyframes), tone: s.slowKeyframes ? "warn" : "neutral" },
        { label: t("tileWarm"), value: t("ofTotal", { n: fmt.count(s.warm), total: fmt.count(s.feeds) }), hint: t("tileWarmCost", { kbps: fmt.count(s.warmKbps) }) },
      ]}
    />
  );
}

function statusOf(f: FeedHealth, now: number, offlineMinutes: number): Freshness {
  if (offlineMinutesOf(f, now) >= offlineMinutes) return "stopped";
  if (f.keyframe_slow || f.stalls_per_min >= 1) return "late";
  return f.sessions ? "ok" : "unknown";
}

const RANK: Record<Freshness, number> = { stopped: 0, late: 1, unknown: 2, ok: 3 };

function FeedTable({ feeds, byId, now, offlineMinutes }: { feeds: FeedHealth[]; byId: Map<string, Cam>; now: number; offlineMinutes: number }) {
  const t = useStreamT();
  const path = useAppPath();
  const max = firstFrameScale(feeds);
  const worst = [...feeds].sort((a, b) => RANK[statusOf(a, now, offlineMinutes)] - RANK[statusOf(b, now, offlineMinutes)]);
  const { rows, pager } = usePaged(worst, "");
  const small = "block text-xs text-fg-muted";
  return (
    <Card>
      <Table label={t("healthTitle")}>
        <thead>
          <tr>
            <Th>{t("colFeed")}</Th>
            <Th>{t("colFirstFrame")}</Th>
            <Th>{t("colKeyframe")}</Th>
            <Th align="right">{t("colStalls")}</Th>
            <Th align="right">{t("colPicture")}</Th>
            <Th align="right">{t("colSessions")}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => {
            const cam = byId.get(f.id);
            const off = offlineMinutesOf(f, now);
            const status = statusOf(f, now, offlineMinutes);
            const picture = [f.width ? t("resolution", { w: f.width, h: f.height }) : "", f.fps === null ? "" : t("fps", { fps: fmt.count(f.fps) }), f.sub_kbps === null ? "" : t("subKbps", { kbps: fmt.count(f.sub_kbps) })].filter(Boolean).join(" · ");
            return (
              <tr key={f.id} className="align-top">
                <Td>
                  <span className="flex items-center gap-2">
                    <StatusGlyph status={status} size={10} />
                    <Link to={path(liveHref(feedKey(f.id)))} className="font-medium text-fg hover:underline">
                      {cam?.name ?? f.id}
                    </Link>
                  </span>
                  <span className={`${small} ps-[18px]`}>{cam?.place ?? f.id} · <span>{t(MODE_KEY[modeOf(f)])}</span></span>
                  {f.offline_since && off >= 1 && <span className={`block ps-[18px] text-xs ${off >= offlineMinutes ? "text-bad" : "text-fg-muted"}`}>{t("offlineFor", { minutes: off })}</span>}
                </Td>
                <Td>
                  {f.first_frame_p50_ms === null ? (
                    <span className="text-fg-muted">{t("noData")}</span>
                  ) : (
                    <>
                      <FirstFrameBar p50={f.first_frame_p50_ms} p95={f.first_frame_p95_ms} max={max} />
                      <span className={`${small} tabular-nums`}>
                        {t("firstFrameRange", { p50: t("seconds", { s: secs(f.first_frame_p50_ms) }), p95: t("seconds", { s: secs(f.first_frame_p95_ms ?? f.first_frame_p50_ms) }) })}
                      </span>
                    </>
                  )}
                </Td>
                <Td>
                  {f.keyframe_ms === null ? (
                    "–"
                  ) : f.keyframe_slow ? (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-warn">
                      <AlertTriangle aria-hidden className="size-3.5" />
                      {t("keyframeSlow", { s: secs(f.keyframe_ms) })}
                    </span>
                  ) : (
                    <span className="whitespace-nowrap tabular-nums">{t("keyframeOk", { s: secs(f.keyframe_ms) })}</span>
                  )}
                </Td>
                <Td align="right">
                  <span className="whitespace-nowrap tabular-nums">{t("stallsPerMin", { n: fmt.count(f.stalls_per_min) })}</span>
                  <span className={`${small} tabular-nums`}>{[t("frozen", { pct: fmt.count(f.freeze_pct) }), f.rtt_ms === null ? "" : t("rtt", { ms: fmt.count(f.rtt_ms) })].filter(Boolean).join(" · ")}</span>
                </Td>
                <Td align="right">
                  <span className="whitespace-nowrap tabular-nums">{f.kbps === null ? "–" : t("kbps", { kbps: fmt.count(f.kbps) })}</span>
                  {picture && <span className={`${small} tabular-nums`}>{picture}</span>}
                </Td>
                <Td align="right">
                  <span className="tabular-nums">{fmt.count(f.sessions)}</span>
                  {f.failed > 0 && <span className="block text-xs text-bad">{t("failedCount", { count: fmt.count(f.failed) })}</span>}
                  {f.hls_sessions > 0 && <span className={small}>{t("hlsCount", { count: fmt.count(f.hls_sessions) })}</span>}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {feeds.length > 25 && <Pager {...pager} noun={t("feedsNoun")} />}
      <div className="flex flex-col gap-1 px-4 py-3 text-xs text-fg-muted">
        <p>{t("firstFrameScale", { max: t("seconds", { s: secs(max) }) })}</p>
        {feeds.some((f) => f.keyframe_slow) && <p>{t("keyframeSlowHint")}</p>}
      </div>
    </Card>
  );
}

/** The median as a bar and the 95th percentile as a tick, on one scale for every feed. */
function FirstFrameBar({ p50, p95, max }: { p50: number; p95: number | null; max: number }) {
  const x = (v: number) => Math.min(100, (v / max) * 100);
  const tone = p50 <= 1000 ? "bg-ok" : p50 <= 3000 ? "bg-warn" : "bg-bad";
  return (
    <div aria-hidden className="relative my-1 h-2 w-36 rounded-sm bg-surface-2">
      <span className={`absolute inset-y-0 start-0 rounded-sm ${tone}`} style={{ width: `${Math.max(2, x(p50))}%` }} />
      {p95 !== null && <span className="absolute -inset-y-0.5 w-0.5 bg-fg" style={{ insetInlineStart: `calc(${x(p95)}% - 1px)` }} />}
    </div>
  );
}

/** The settings every live camera shares, behind one button: they are set once and seldom changed. */
function Settings() {
  const t = useStreamT();
  const notify = useNotify();
  const read = useLiveSettings();
  const perms = usePlatformPermissions(["live.settings.update"]);
  const save = useSaveLiveSettings();
  const can = perms.can("live.settings.update");
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ warm: "2", offline: "10", sessions: "6" });
  useEffect(() => {
    if (read.data) setForm({ warm: String(read.data.warm_per_site), offline: String(read.data.offline_warn_minutes), sessions: String(read.data.page_sessions) });
  }, [read.data]);
  if (!read.data) return null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      { warm_per_site: Number(form.warm), offline_warn_minutes: Number(form.offline), page_sessions: Number(form.sessions) },
      {
        onSuccess: () => {
          setOpen(false);
          notify({ type: "success", header: t("settingsSaved") });
        },
      },
    );
  };
  const num = (key: keyof typeof form, min: number, max: number) => (
    <input type="number" inputMode="numeric" min={min} max={max} required disabled={!can} className={`${inputClass} tabular-nums`} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
  );
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <SlidersHorizontal aria-hidden className="size-4" />
        {t("settingsTitle")}
      </Button>
      <Dialog
        open={open}
        title={t("settingsTitle")}
        description={can ? t("settingsHint") : t("settingsReadOnly")}
        onClose={() => setOpen(false)}
        footer={
          can ? (
            <Button type="submit" form={formId} variant="primary" loading={save.isPending}>
              {t("settingsSave")}
            </Button>
          ) : undefined
        }
      >
        <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
          <Field label={t("settingWarm")} hint={t("settingWarmHint")}>
            {num("warm", 0, 20)}
          </Field>
          <Field label={t("settingOffline")} hint={t("settingOfflineHint")}>
            {num("offline", 1, 1440)}
          </Field>
          <Field label={t("settingSessions")} hint={t("settingSessionsHint")}>
            {num("sessions", 1, 16)}
          </Field>
          {save.error && <FieldError id="live-settings-error">{save.error.message}</FieldError>}
        </form>
      </Dialog>
    </>
  );
}
