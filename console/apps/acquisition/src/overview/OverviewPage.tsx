import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { AlertTriangle } from "lucide-react";
import { acquisitionStateLabel, osLabel, siteLocation, type Acquisition, type NetworkDocument } from "@openkaldera/registry";
import { Button, Container, ListFilter, PageHeader, Pager, ProportionBar, textMatches, TextLink, usePaged, Verdict } from "@openkaldera/ui";
import { agentSupportPending, byComputer, countHealth, gapsOf, healthOf, isRetired, STATE_BAR, stateCounts, verdictOf, type ComputerGroup, type Live } from "../model";
import { Chain } from "../shared/Chain";
import { WithAcquisitions } from "../shared/data";
import { HealthBadge } from "../shared/HealthBadge";
import { RegisterAcquisition } from "../shared/RegisterAcquisition";
import { StationLine } from "../shared/StationLine";
import { useAcquisitionT } from "../text";

export function OverviewPage() {
  const t = useAcquisitionT();
  return (
    <WithAcquisitions>
      {({ doc, live }) => (
        <>
          <PageHeader title={t("overviewTitle")} actions={<RegisterAcquisition doc={doc} />} />
          <Overview doc={doc} live={live} />
        </>
      )}
    </WithAcquisitions>
  );
}

function Overview({ doc, live }: { doc: NetworkDocument; live: Live }) {
  const t = useAcquisitionT();
  const acqs = doc.acquisitions;
  const v = verdictOf(countHealth(acqs, live));
  const retired = acqs.filter(isRetired).length;
  const states = stateCounts(acqs);
  const groups = byComputer(doc, acqs, live);
  return (
    <div className="flex flex-col gap-[var(--d-gap-l)]">
      <Verdict
        status={v.status}
        detail={v.total === 0 ? t("verdictNoneDetail") : retired ? t("verdictRetired", { count: retired }) : undefined}
      >
        {v.total === 0 ? t("verdictNone") : t("verdict", { total: v.total, parts: v.parts.map((p) => t(`part_${p.health}`, { count: p.count })).join(", ") })}
      </Verdict>
      {groups.length > 0 && <Computers doc={doc} groups={groups} live={live} />}
      <Gaps doc={doc} acqs={acqs} />
      {v.total > 0 && (
        <Container title={t("progressTitle")}>
          <ProportionBar label={t("progressLabel")} items={STATE_BAR.map((s) => ({ key: s.state, label: acquisitionStateLabel(s.state), count: states[s.state] ?? 0, tone: s.tone }))} />
        </Container>
      )}
    </div>
  );
}

const COMPUTERS = 10;

/** One row per computer, the troubled first: what it is on the left, what it reads on the right. */
function Computers({ doc, groups, live }: { doc: NetworkDocument; groups: ComputerGroup[]; live: Live }) {
  const t = useAcquisitionT();
  const [query, setQuery] = useState("");
  const found = groups.filter((g) => textMatches(query, [g.asset?.asset_tag, g.asset?.model, g.asset?.site_id ? siteLocation(doc, g.asset.site_id) : "", ...g.stations, ...g.acquisitions.map((a) => a.display_name)].join(" ")));
  const { rows, pager } = usePaged(found, query, COMPUTERS);
  return (
    <Container title={t("byComputerTitle")} actions={<ListFilter count={groups.length} value={query} onChange={setQuery} />} flush>
      <ul className="divide-y divide-line border-t border-line">
        {rows.map((g) => (
          <li key={g.hostId} className="grid gap-x-6 gap-y-2 px-[var(--d-pad)] py-3 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
            <Computer doc={doc} group={g} live={live} />
            <ul className="flex min-w-0 flex-col gap-2.5">
              {g.acquisitions.map((x) => (
                <li key={x.id} className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <Link to={`/acquisition/${encodeURIComponent(x.id)}`} className="text-sm font-medium text-link hover:underline">{x.display_name}</Link>
                  <HealthBadge health={healthOf(x, live)} />
                  <Chain doc={doc} acquisition={x} live={live} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {found.length > COMPUTERS && <Pager {...pager} noun={t("computersNoun")} />}
    </Container>
  );
}

function Computer({ doc, group: g, live }: { doc: NetworkDocument; group: ComputerGroup; live: Live }) {
  const t = useAcquisitionT();
  const a = g.asset;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <h3 className="type-subheading text-fg">
        {a ? (
          <Link to={`/assets/${encodeURIComponent(a.id)}`} className="hover:underline">
            {t("computerTitle", { tag: a.asset_tag, model: a.model })}
          </Link>
        ) : (
          t("unknownComputerId", { id: g.hostId || "—" })
        )}
      </h3>
      <p className="text-xs text-fg-muted">{[a?.site_id ? siteLocation(doc, a.site_id) : t("noPlace"), a?.os ? osLabel(a.os) : t("osNotRecorded")].join(" · ")}</p>
      {agentSupportPending(a) && (
        <p className="flex items-center gap-1.5 text-xs text-warn">
          <AlertTriangle aria-hidden className="size-3.5" />
          {t("agentSupportPending")}
        </p>
      )}
      {g.stations.map((code) => (
        <StationLine key={code} code={code} live={live} />
      ))}
    </div>
  );
}

const GAPS = 5;

/** What is not yet accounted for; nothing when all is. */
function Gaps({ doc, acqs }: { doc: NetworkDocument; acqs: Acquisition[] }) {
  const t = useAcquisitionT();
  const g = gapsOf(doc, acqs);
  const [all, setAll] = useState(false);
  if (g.instruments.length + g.computers.length + g.toMigrate.length === 0) return null;
  const col = (title: string, items: ReactNode[]) =>
    items.length > 0 && (
      <div className="min-w-0">
        <h3 className="type-subheading mb-2 text-fg">
          {title} <span className="font-normal tabular-nums text-fg-muted">{items.length}</span>
        </h3>
        <ul className="flex flex-col gap-1.5 text-sm">{all ? items : items.slice(0, GAPS)}</ul>
      </div>
    );
  const long = Math.max(g.instruments.length, g.computers.length, g.toMigrate.length) > GAPS;
  return (
    <Container title={t("gapsTitle")} actions={long && <Button size="sm" variant="link" onClick={() => setAll(!all)}>{t(all ? "gapsFewer" : "gapsAll")}</Button>}>
      <div className="grid gap-6 md:auto-cols-fr md:grid-flow-col">
        {col(
          t("gapInstruments"),
          g.instruments.map((i) => (
            <li key={i.id} className="flex flex-col">
              <span className="text-fg">{t("instrumentHop", { kind: i.kind, model: i.model })}</span>
              <span className="text-xs text-fg-muted">{siteLocation(doc, i.site_id)}</span>
            </li>
          )),
        )}
        {col(
          t("gapComputers"),
          g.computers.map((c) => (
            <li key={c.id} className="flex flex-col">
              <TextLink to={`/assets/${encodeURIComponent(c.id)}`}>
                {t("computerTitle", { tag: c.asset_tag, model: c.model })}
              </TextLink>
              <span className="text-xs text-fg-muted">{c.site_id ? siteLocation(doc, c.site_id) : t("noPlace")}</span>
            </li>
          )),
        )}
        {col(
          t("gapMigrate"),
          g.toMigrate.map((a) => (
            <li key={a.id} className="flex flex-col">
              <TextLink to={`/acquisition/${encodeURIComponent(a.id)}`}>
                {a.display_name}
              </TextLink>
              <span className="break-all font-mono text-xs text-fg-muted">{a.output_detail || t("outputUnknown")}</span>
            </li>
          )),
        )}
      </div>
    </Container>
  );
}
