/** Stream health: what is broken first, then the stations it touches, then what was resolved. Each part is bounded, so many incidents do not make a long page. */
import { useSearchParams } from "react-router";
import { useT } from "@openkaldera/app-sdk";
import { HOPS, useHealth, useQc } from "@openkaldera/sdk";
import { ageSeconds, ErrorState, Loading, PageHeader, shortDuration, useNow, Verdict } from "@openkaldera/ui";
import { linkedSid, linkedWindow } from "../deepLink";
import { History } from "../history/History";
import { OpenIncidents } from "../incidents/OpenIncidents";
import { streamHealthMessages } from "../messages";
import { flagCounts, streamFlags, verdict } from "../model";
import { HOP_KEY, layerName } from "../shared/labels";
import { StationStreams } from "../stream/StationStreams";
import { StreamDetail } from "../stream/StreamDetail";

export function StreamHealthPage() {
  const t = useT(streamHealthMessages);
  const health = useHealth();
  const qc = useQc();
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const select = (sid: string | null) => {
    const p = new URLSearchParams(params);
    if (sid) p.set("sid", sid);
    else p.delete("sid");
    p.delete("start");
    p.delete("end");
    setParams(p, { replace: true });
  };

  if (health.isPending) return <Loading label={t("loading")} />;
  if (health.isError) return <ErrorState error={health.error} onRetry={() => health.refetch()} />;
  const r = health.data;
  const at = Date.parse(r.at) || now;
  const v = verdict(r, at);
  const headline =
    v.status === "unknown"
      ? t("verdictUnknown")
      : v.stopped > 0
        ? t("verdictStopped", { stopped: v.stopped, total: v.total })
        : v.late > 0
          ? t("verdictLate", { late: v.late })
          : r.open.length > 0
            ? t("verdictIncidents", { open: r.open.length })
            : t("verdictOk", { total: v.total });
  const c = flagCounts(r, qc.data);
  const stops = HOPS.filter((h) => v.byHop[h] > 0).map((h) => t("whereHop", { hop: t(HOP_KEY[h]).toLowerCase(), count: v.byHop[h] }));
  const detail = [
    stops.length > 0 ? t("verdictWhere", { hops: stops.join(", ") }) : null,
    v.lowest ? t("verdictLayer", { layer: layerName(v.lowest) }) : null,
    c.fault + c.warning > 0 ? t("verdictQc", { fault: c.fault, warning: c.warning }) : null,
  ]
    .filter(Boolean)
    .join(" ");
  const selected = linkedSid(r.streams.map((s) => s.sid), params.get("sid"));
  const stream = r.streams.find((s) => s.sid === selected);

  return (
    <>
      <PageHeader title={t("title")} meta={<span>{t("updated", { time: shortDuration(ageSeconds(r.at, now) ?? 0) })}</span>} />
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <Verdict status={v.status} detail={detail || undefined}>
          {headline}
        </Verdict>
        {qc.isError && <ErrorState error={qc.error} onRetry={() => qc.refetch()} />}
        {r.open.length > 0 && <OpenIncidents report={r} now={now} onInspect={select} />}
        {r.streams.length > 0 && <StationStreams report={r} qc={qc.data} at={at} now={now} selected={stream?.sid} onSelect={select} />}
        <History now={now} />
      </div>
      {stream && <StreamDetail stream={stream} window={linkedWindow(params)} flags={streamFlags(stream, qc.data)} at={at} now={now} onClose={() => select(null)} />}
    </>
  );
}
