import { useState } from "react";
import { Link } from "react-router";
import { ChevronDown, Package, Trash2 } from "lucide-react";
import { STANDARD_FLAVOR, resourceName, usePermissions, useDeleteRelease, useFleetStations, useReleases, useRollouts, type FleetStation, type Release } from "@openkaldera/sdk";
import { Badge, ConfirmDialog, Container, CopyButton, EmptyState, ErrorState, IconButton, ListFilter, Loading, PageHeader, Pager, ProportionBar, Table, Td, textMatches, Th, usePaged, type SummaryTone } from "@openkaldera/ui";
import { agentLabel, groupReleases, shortHash, versionInUse, type VersionGroup } from "../model";
import { fmt, useUpdatesT } from "../text";
import { UploadNote } from "../UploadNote";

export function ReleasesPage() {
  const t = useUpdatesT();
  const releases = useReleases();
  const stations = useFleetStations();
  const rollouts = useRollouts();
  const [removing, setRemoving] = useState<Release | null>(null);
  const remove = useDeleteRelease();

  const failed = [releases, stations, rollouts].find((q) => q.isError);
  return (
    <>
      <PageHeader title={t("releasesTitle")} description={t("releasesDescription")} />
      {releases.isPending || stations.isPending || rollouts.isPending ? (
        <Loading />
      ) : failed ? (
        <ErrorState error={failed.error} onRetry={() => failed.refetch()} />
      ) : (
        <Versions releases={releases.data ?? []} stations={stations.data ?? []} inUse={(g) => versionInUse(g.version, rollouts.data ?? [], "", g.flavor)} onRemove={setRemoving} />
      )}
      {releases.data && releases.data.length > 0 && <UploadNote title={t("uploadTitle")} body={t("uploadBody")} />}
      {removing && (
        <ConfirmDialog
          open
          title={t("deleteTitle", { version: agentLabel(removing.flavor, removing.version), platform: removing.platform })}
          description={t("deleteBody")}
          confirmLabel={t("deleteConfirm")}
          busy={remove.isPending}
          error={remove.error}
          onCancel={() => setRemoving(null)}
          onConfirm={() => remove.mutate({ flavor: removing.flavor, version: removing.version, platform: removing.platform }, { onSuccess: () => setRemoving(null) })}
        />
      )}
    </>
  );
}

function Versions({ releases, stations, inUse, onRemove }: { releases: Release[]; stations: FleetStation[]; inUse: (g: VersionGroup) => boolean; onRemove: (r: Release) => void }) {
  const t = useUpdatesT();
  const { versions, other } = groupReleases(releases, stations);
  const { rows: shown, pager } = usePaged(versions, "", 10);
  if (versions.length === 0 && other.length === 0) return <EmptyState icon={Package} title={t("noReleases")} description={t("uploadBody")} />;
  const newest = (g: VersionGroup, i: number) => versions.findIndex((x) => x.flavor === g.flavor) === i;
  const tone = (g: VersionGroup, i: number): SummaryTone => (inUse(g) ? "info" : newest(g, i) ? "ok" : "muted");
  return (
    <div className="flex flex-col gap-6">
      {stations.length > 0 && (
        <Container title={t("fleetByVersion")}>
          <ProportionBar
            label={t("fleetByVersion")}
            items={[
              ...versions.map((g, i) => ({ key: g.key, label: g.key, count: g.stations.length, tone: tone(g, i) })).filter((x) => x.count > 0),
              ...(other.length ? [{ key: "__other", label: t("otherVersions"), count: other.length, tone: "warn" as const }] : []),
            ]}
          />
        </Container>
      )}
      {versions.length > 0 && (
        <Container flush className="overflow-hidden">
          <Table label={t("releasesTitle")}>
            <thead>
              <tr>
                <Th>{t("fieldVersion")}</Th>
                <Th>{t("stationPlatform")}</Th>
                <Th align="right">{t("buildSize")}</Th>
                <Th>{t("sha256")}</Th>
                <Th>{t("colUploaded")}</Th>
                <Th>
                  <span className="sr-only">{t("colActions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((g) => (
                <VersionRows key={g.key} group={g} newest={newest(g, versions.indexOf(g))} inUse={inUse(g)} onRemove={onRemove} />
              ))}
            </tbody>
          </Table>
          {versions.length > 10 && <Pager page={pager.page} pageSize={pager.pageSize} total={pager.total} onPage={pager.onPage} noun={t("versionsNoun")} />}
        </Container>
      )}
      {other.length > 0 && (
        <Container title={t("otherVersions")} description={t("otherVersionsHint")}>
          <StationChips stations={other} label={t("otherVersions")} withVersion />
        </Container>
      )}
    </div>
  );
}

function VersionRows({ group: g, newest, inUse, onRemove }: { group: VersionGroup; newest: boolean; inUse: boolean; onRemove: (r: Release) => void }) {
  const t = useUpdatesT();
  const [open, setOpen] = useState(false);
  const buildName = (b: Release) => b.name || resourceName("agent_release", b.flavor, b.version, b.platform);
  const perms = usePermissions(g.builds.map(buildName), ["fleet.releases.delete"]);
  return (
    <>
      {g.builds.map((b, i) => (
        <tr key={b.platform}>
          <Td>
            {i > 0 ? (
              <span className="sr-only">{g.key}</span>
            ) : (
              <>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold">{g.version}</span>
                  {g.flavor !== STANDARD_FLAVOR && <Badge>{t("flavorBadge", { flavor: g.flavor })}</Badge>}
                  {newest && <Badge tone="ok">{t("newest")}</Badge>}
                  {inUse && <Badge tone="info">{t("inRollout")}</Badge>}
                </span>
                {g.stations.length > 0 ? (
                  <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-0.5 inline-flex min-h-6 items-center gap-1 rounded-sm text-xs text-link hover:underline">
                    {t("versionStations", { count: g.stations.length })}
                    <ChevronDown aria-hidden className={`size-3.5 ${open ? "rotate-180" : ""}`} />
                  </button>
                ) : (
                  <span className="mt-0.5 block text-xs text-fg-muted">{t("versionStations", { count: 0 })}</span>
                )}
              </>
            )}
          </Td>
          <Td mono>{b.platform}</Td>
          <Td align="right" className="whitespace-nowrap">{fmt.bytes(b.size)}</Td>
          <Td>
            <span className="flex items-center gap-2">
              <code className="font-mono text-xs" title={b.sha256}>
                {shortHash(b.sha256)}
              </code>
              <CopyButton variant="ghost" text={b.sha256} label={t("copySha", { version: agentLabel(b.flavor, b.version), platform: b.platform })} />
            </span>
          </Td>
          <Td className="text-fg-muted">
            <span title={b.uploaded_at ? fmt.dateTime(b.uploaded_at) : undefined}>{t("buildUploaded", { when: b.uploaded_at ? fmt.ago(b.uploaded_at) : "—", who: b.uploaded_by || "—" })}</span>
          </Td>
          <Td align="right">
            {perms.can("fleet.releases.delete", buildName(b) ?? "") && (
              <IconButton
                variant="ghost"
                icon={Trash2}
                label={t("deleteBuild", { version: agentLabel(b.flavor, b.version), platform: b.platform })}
                disabled={inUse}
                disabledReason={t("deleteInUse")}
                onClick={() => onRemove(b)}
              />
            )}
          </Td>
        </tr>
      ))}
      {open && (
        <tr>
          <Td colSpan={6}>
            <StationChips stations={g.stations} label={t("stationsOnVersion", { version: g.key })} />
          </Td>
        </tr>
      )}
    </>
  );
}

function StationChips({ stations, label, withVersion }: { stations: FleetStation[]; label: string; withVersion?: boolean }) {
  const t = useUpdatesT();
  const [query, setQuery] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <ListFilter count={stations.length} value={query} onChange={setQuery} />
      <ul aria-label={label} className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
        {stations
          .filter((s) => textMatches(query, `${s.station_id} ${s.platform} ${s.agent_version}`))
          .sort((a, b) => a.station_id.localeCompare(b.station_id))
          .map((s) => (
            <li key={s.station_id}>
              <Link
                to={`/stations/${encodeURIComponent(s.station_id)}`}
                title={s.platform || t("noPlatform")}
                className="inline-flex items-center gap-1.5 rounded-md bg-tonal px-2 py-1 font-mono text-xs text-fg hover:bg-tonal-hover"
              >
                <span aria-hidden className={`size-2 rounded-full ${s.status === "online" ? "bg-ok" : "bg-fg-subtle"}`} />
                {withVersion ? t("onVersion", { station: s.station_id, version: agentLabel(s.flavor, s.agent_version) }) : s.station_id}
                {s.platform && <span className="text-fg-muted">{s.platform}</span>}
              </Link>
            </li>
          ))}
      </ul>
    </div>
  );
}
