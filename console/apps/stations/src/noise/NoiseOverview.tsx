/** The network's noise at a glance: one small PSD per seismic channel, sorted by how far it sits from the NLNM. */
import { useState } from "react";
import { Link } from "react-router";
import { formatNumber, useT } from "@openkaldera/app-sdk";
import { useNoiseOverview, type NoiseChannel, type NoiseOverview as Overview } from "@openkaldera/sdk";
import { EmptyState, ErrorState, FigureStrip, ListFilter, Loading, PageHeader, Pager, Select, textMatches, usePaged } from "@openkaldera/ui";
import { bandLabel, noiseMessages } from "./messages";
import { MiniPsd } from "./MiniPsd";
import { noiseState, sortByDistance, STATE_TONE, type SortOrder } from "./model";
import { channelOf } from "./plot";

export function NoiseOverview() {
  const t = useT(noiseMessages);
  const [hours, setHours] = useState(24);
  const [order, setOrder] = useState<SortOrder>("far");
  const q = useNoiseOverview(hours);
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label={t("window")} width="auto" value={String(hours)} onChange={(e) => setHours(Number(e.target.value))} options={[6, 24, 72, 168].map((h) => ({ value: String(h), label: t("hoursOption", { h }) }))} />
      <Select aria-label={t("sort")} width="auto" value={order} onChange={(e) => setOrder(e.target.value as SortOrder)} options={[{ value: "far", label: t("sortFar") }, { value: "near", label: t("sortNear") }]} />
    </div>
  );
  return (
    <>
      <PageHeader title={t("overviewTitle")} description={t("overviewDescription")} actions={controls} />
      {q.isPending ? (
        <Loading label={t("loading")} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.channels.length === 0 ? (
        <EmptyState title={t("noChannels")} description={t("noChannelsHint")} />
      ) : (
        <OverviewBody data={q.data} order={order} />
      )}
    </>
  );
}

function OverviewBody({ data, order }: { data: Overview; order: SortOrder }) {
  const t = useT(noiseMessages);
  const { ranked, noResponse } = sortByDistance(data.channels, order);
  const [query, setQuery] = useState("");
  const found = ranked.filter((c) => textMatches(query, channelOf(c.sid).code));
  const { rows, pager } = usePaged(found, `${query}|${order}`, 48);
  const count = (s: string) => data.channels.filter((c) => noiseState(c) === s).length;
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <FigureStrip
        label={t("overviewTitle")}
        items={[
          { label: t("tileDead"), value: count("dead"), tone: count("dead") ? "bad" : undefined, hint: t("tileDeadHint") },
          { label: t("tileNoisy"), value: count("noisy"), tone: count("noisy") ? "warn" : undefined, hint: t("tileNoisyHint") },
          { label: t("tileOk"), value: count("ok"), hint: t("tileOkHint") },
          ...(count("pending") ? [{ label: t("tilePending"), value: count("pending"), hint: t("tilePendingHint") }] : []),
        ]}
      />
      <ListFilter count={ranked.length} value={query} onChange={setQuery} />
      <ul className="grid gap-[var(--d-gap-s)]" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(256px, 1fr))" }} aria-label={t("gridLabel")}>
        {rows.map((c) => (
          <li key={c.sid}>
            <ChannelTile c={c} data={data} />
          </li>
        ))}
      </ul>
      {found.length > 48 && <Pager {...pager} noun={t("channelsNoun")} />}
      {noResponse.length > 0 && (
        <section aria-labelledby="noise-no-response" className="rounded-xl bg-surface p-[min(0.75rem,var(--d-pad))]">
          <h2 id="noise-no-response" className="text-sm font-semibold text-fg">{t("noResponseTitle")}</h2>
          <p className="mt-1 text-sm text-fg-muted">{t("noResponseHint")}</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {noResponse.map((c) => (
              <li key={c.sid}>
                <Link to={`/stations/inventory`} className="rounded-sm bg-tonal px-2 py-0.5 font-mono text-xs text-link hover:bg-tonal-hover hover:underline">{channelOf(c.sid).code}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ChannelTile({ c, data }: { c: NoiseChannel; data: Overview }) {
  const t = useT(noiseMessages);
  const ch = channelOf(c.sid);
  const state = noiseState(c);
  const curve = c.segments > 0 ? c.median : (c.live?.db ?? null);
  const dist = c.nlnm_distance_db;
  const label = t("tileLabel", { code: ch.code, state: t(`state_${state}`), dist: dist === null ? "–" : formatNumber(dist, { maximumFractionDigits: 0 }) });
  return (
    <Link
      to={`/stations/${encodeURIComponent(ch.station)}?tab=noise&sid=${encodeURIComponent(c.sid)}`}
      className="block rounded-lg bg-surface p-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
    >
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="truncate font-mono font-medium text-fg">
          {ch.code}
        </span>
        <span className={`shrink-0 tabular-nums ${state === "dead" ? "text-bad" : state === "noisy" ? "text-warn" : "text-fg-muted"}`}>
          {dist === null ? t(`state_${state}`) : t("distShort", { v: formatNumber(dist, { maximumFractionDigits: 0, signDisplay: "exceptZero" }) })}
        </span>
      </div>
      <div className="mt-1">
        <MiniPsd periods={data.periods} nlnm={data.nlnm} nhnm={data.nhnm} curve={curve} dashed={c.segments === 0} tone={STATE_TONE[state]} width={240} height={80} label={label} />
      </div>
      <div className="mt-1 flex justify-between gap-2 text-xs text-fg-muted">
        {c.bands.slice(0, 2).map((b) => (
          <span key={b.name} className="truncate tabular-nums">{t("bandShort", { band: bandLabel(t, b.name, true), v: b.db === null ? "–" : formatNumber(b.db, { maximumFractionDigits: 0 }) })}</span>
        ))}
        {c.segments === 0 && c.live && <span className="shrink-0">{t("liveShort")}</span>}
      </div>
    </Link>
  );
}
