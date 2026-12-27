import { useMemo } from "react";
import { Link } from "react-router";
import { formatDateTime, useT } from "@openkaldera/app-sdk";
import { parseSid, SeriesChart, type StreamHealth } from "@openkaldera/sdk";
import { ageSeconds, buttonClass, Drawer, shortDuration } from "@openkaldera/ui";
import { streamHealthMessages } from "../messages";
import { hopParts, type StreamFlag } from "../model";
import { SeverityBadge } from "../shared/flags";
import { HOP_KEY, kindName } from "../shared/labels";
import { HopTable } from "./HopTable";

/** One stream beside the list: where it stops, its hops, its quality flags, and the last hour (or a linked window) from the archive. */
export function StreamDetail({ stream, window: linked, flags, at, now, onClose }: { stream: StreamHealth; window?: { start: Date; end: Date } | null; flags: StreamFlag[]; at: number; now: number; onClose: () => void }) {
  const t = useT(streamHealthMessages);
  const code = parseSid(stream.sid)?.code;
  const from = linked?.start.getTime();
  const to = linked?.end.getTime();
  const window = useMemo(() => {
    if (from !== undefined && to !== undefined) return { start: new Date(from), end: new Date(to) };
    const end = new Date();
    return { start: new Date(end.getTime() - 3600_000), end };
  }, [stream.sid, from, to]);
  return (
    <Drawer
      open
      width="44rem"
      title={stream.sid}
      description={stream.stops_at ? t("detailStops", { hop: t(HOP_KEY[stream.stops_at]).toLowerCase(), cause: stream.root_cause ?? "–" }) : t("detailFlows")}
      onClose={onClose}
      footer={code && <Link to={`/live?ch=${encodeURIComponent(code)}`} className={buttonClass("secondary")}>{t("detailLive")}</Link>}
    >
      <div className="flex flex-col gap-6 py-4">
        <HopTable sid={stream.sid} parts={hopParts(stream, at)} />
        {flags.length > 0 && (
          <section aria-labelledby="stream-quality" className="px-5">
            <h3 id="stream-quality" className="type-subheading mb-2 text-fg">{t("qualityTitle")}</h3>
            <ul className="flex flex-col gap-2">
              {flags.map((f) => (
                <li key={f.kind} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <SeverityBadge severity={f.severity} />
                  <span className="text-fg">{kindName(t, f.kind)}</span>
                  <span className="text-xs text-fg-muted" title={formatDateTime(f.since)}>
                    {t("flagSince", { time: shortDuration(ageSeconds(f.since, now) ?? 0) })}
                  </span>
                  {f.detail && <span className="text-xs text-fg-muted">{f.detail}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="px-5">
          <SeriesChart sid={stream.sid} start={window.start} end={window.end} label={linked ? t("chartWindow", { from: formatDateTime(window.start), to: formatDateTime(window.end) }) : t("chartLabel")} height={280} />
        </div>
      </div>
    </Drawer>
  );
}
