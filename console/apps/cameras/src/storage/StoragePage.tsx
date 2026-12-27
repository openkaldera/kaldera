import { useMemo, useState } from "react";
import { Link } from "react-router";
import { HardDrive } from "lucide-react";
import { formatDateTime } from "@openkaldera/i18n";
import { useMediaStreams, useMediaUsage, useStorage, type MediaStream, type MediaUsage } from "@openkaldera/sdk";
import { Card, CardHeader, EmptyState, ErrorState, FigureStrip, Loading, PageHeader, Pager, Table, Td, Th, buttonClass, usePaged } from "@openkaldera/ui";
import { bytesPerDay, cameraName, isStill, storageSummary } from "../model";
import { fmt, useCamerasT } from "../text";
import { cameraPath } from "../links";
import { DayBytes } from "./DayBytes";
import { useRetention, type Retention } from "../recordings/api";
import { useRecT } from "../recordings/messages";
import { classOfKind, effective } from "../recordings/model";
import { ProjectionChart } from "./ProjectionChart";
import { dailyRate, projectStorage } from "./projection";

const DAYS = 30;

export function StoragePage() {
  const t = useCamerasT();
  const q = useMediaStreams();
  return (
    <>
      <PageHeader
        title={t("storageTitle")}
        actions={
          <Link to="/storage" className={buttonClass("secondary")}>
            <HardDrive aria-hidden className="size-4" />
            {t("allStorage")}
          </Link>
        }
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState title={t("noCameras")} description={t("noCamerasHint")} />
      ) : (
        <Body list={q.data} />
      )}
    </>
  );
}

function Body({ list }: { list: MediaStream[] }) {
  const t = useCamerasT();
  const rt = useRecT();
  const s = storageSummary(list);
  const { rows, pager } = usePaged(s.rows, "");
  const stores = useStorage();
  const platformBytes = (stores.data?.stores ?? []).filter((x) => x.configured).reduce((n, x) => n + x.bytes, 0);
  const win = useMemo(() => {
    const to = Date.now();
    return { from: new Date(to - (DAYS - 1) * 86_400_000).toISOString().slice(0, 10) + "T00:00:00Z", to: new Date(to).toISOString() };
  }, []);
  const usage = useMediaUsage(
    list.map((c) => c.sid),
    win.from,
    win.to,
    86_400,
  );
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <FigureStrip
        label={t("storageTitle")}
        items={[
          { label: t("statStored"), lead: true, value: fmt.bytes(s.bytes), hint: t("statStoredHint", { count: s.files }) },
          { label: t("statLast24h"), value: fmt.bytes(s.day), hint: t("statCameras", { count: list.length }) },
          { label: t("statPerYear"), value: fmt.bytes(s.perYear), hint: t("statPerYearHint") },
          { label: rt("statCameraShare"), value: platformBytes ? fmt.pct(s.bytes / platformBytes) : "–", hint: platformBytes ? rt("statCameraShareHint", { total: fmt.bytes(platformBytes) }) : undefined },
        ]}
      />
      <div className={usage.data ? "grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : "grid"}>
        {usage.data && <Projection list={list} usage={usage.data} store={stores.data?.stores.find((x) => x.id === "segments")} />}
        <Card>
          <CardHeader title={t("addedTitle", { days: DAYS })} />
          <div className="px-4 pb-4">
            {usage.isPending ? <Loading /> : usage.isError ? <ErrorState error={usage.error} onRetry={() => usage.refetch()} /> : <DayBytes height={180} days={bytesPerDay(usage.data.streams, win.from, win.to)} />}
          </div>
        </Card>
      </div>
      <Card>
        <CardHeader title={t("perCameraTitle")} description={t("storageNote")} />
        <Table label={t("perCameraTitle")}>
          <thead>
            <tr>
              <Th>{t("colCamera")}</Th>
              <Th width="28%">{t("colShare")}</Th>
              <Th align="right">{t("colStored")}</Th>
              <Th align="right">{t("colLast24h")}</Th>
              <Th align="right">{t("colPerYear")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ stream: c, share, perYear }) => (
              <tr key={c.sid}>
                <Td>
                  <Link to={`../${cameraPath(c.sid)}`} relative="path" className="font-medium text-fg hover:underline">
                    {cameraName(c)}
                  </Link>
                  <span className="block text-xs text-fg-muted">
                    {c.station} · {isStill(c) ? t("kindStills") : t("kindClips")} · {t("frameCount", { count: c.files })}
                  </span>
                </Td>
                <Td>
                  <span className="grid grid-cols-[minmax(3rem,1fr)_3rem] items-center gap-2">
                    <span aria-hidden className="h-2 rounded-sm bg-surface-2"><span className="block h-2 rounded-sm bg-accent/80" style={{ width: `${share * 100}%`, minWidth: 2 }} /></span>
                    <span className="text-end tabular-nums text-fg-muted">{fmt.pct(share)}</span>
                  </span>
                </Td>
                <Td align="right"><span className="tabular-nums">{fmt.bytes(c.bytes)}</span></Td>
                <Td align="right"><span className="tabular-nums">{fmt.bytes(c.bytes_24h)}</span></Td>
                <Td align="right"><span className="tabular-nums">{fmt.bytes(perYear)}</span></Td>
              </tr>
            ))}
          </tbody>
        </Table>
        {s.rows.length > 25 && <Pager {...pager} noun={t("camerasNoun")} />}
      </Card>
    </div>
  );
}

const YEARS = 5;

function Projection({ list, usage, store }: { list: MediaStream[]; usage: MediaUsage; store: { bytes: number; growth_per_day: number | null; disk?: { free: number; total: number } | null } | undefined }) {
  const t = useRecT();
  const retention = useRetention();
  const [now] = useState(() => Date.now());
  const r: Retention | undefined = retention.data;
  const p = useMemo(() => {
    const byStream = new Map(usage.streams.map((u) => [u.sid, u.buckets]));
    const flows = list.map((s) => ({
      bytes: s.bytes,
      perDay: dailyRate(byStream.get(s.sid) ?? [], now, s.first, DAYS - 1),
      deleteAfterDays: r ? effective(r.defaults, r.overrides.find((o) => o.sid === s.sid), classOfKind(s.kind)).delete : 0,
    }));
    const cameraBytes = flows.reduce((n, f) => n + f.bytes, 0);
    const cameraPerDay = flows.reduce((n, f) => n + f.perDay, 0);
    const capacity = store?.disk?.total || r?.defaults.capacity_bytes || 0;
    const used = store?.disk ? store.disk.total - store.disk.free : Math.max(store?.bytes ?? 0, cameraBytes);
    const otherPerDay = Math.max(0, (store?.growth_per_day ?? cameraPerDay) - cameraPerDay);
    return { capacity, ...projectStorage({ now, capacity, used, otherPerDay, flows, deleteDelayDays: r?.defaults.delete_delay_days ?? 0, years: YEARS }) };
  }, [list, usage, store, r, now]);
  if (retention.isPending) return <Card><Loading /></Card>;
  const verdict = p.capacity <= 0 ? t("projNoCapacity") : p.full ? t("projAlready") : p.fullAt !== null ? t("projFull", { date: formatDateTime(p.fullAt, { dateStyle: "medium" }) }) : t("projNotFull", { years: YEARS });
  return (
    <Card>
      <CardHeader title={t("projTitle")} description={t("projHint")} />
      <div className="px-4 pb-4">
        <p className={`mb-3 text-lg font-semibold ${p.fullAt !== null ? "text-bad" : "text-fg"}`}>{verdict}</p>
        <ProjectionChart p={p} capacity={p.capacity} verdict={verdict} height={180} />
        <p className="mt-2 text-xs text-fg-muted">
          {!r ? t("projNoRetention") : p.cameraPlateau === null ? t("projGrows") : t("projPlateau", { bytes: fmt.bytes(p.cameraPlateau) })}
        </p>
      </div>
    </Card>
  );
}
