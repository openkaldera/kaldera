import { useMemo, useState } from "react";
import { useT } from "@openkaldera/app-sdk";
import { stationsMessages } from "./messages";
import { usePlatformPermissions, useStationStatus } from "@openkaldera/sdk";
import { RegisterStation } from "./register/RegisterStation";
import { Button, Container, EmptyState, ErrorState, ListFilter, Loading, PageHeader, Pager, SegmentedControl, usePaged } from "@openkaldera/ui";
import type { StationStatus } from "@openkaldera/sdk";
import { StationTable } from "@openkaldera/sdk";

const FILTERS: { value: "all" | StationStatus; label: "filterAll" | "filterOnline" | "filterOffline" | "filterNeverSeen" }[] = [
  { value: "all", label: "filterAll" },
  { value: "online", label: "filterOnline" },
  { value: "offline", label: "filterOffline" },
  { value: "never_seen", label: "filterNeverSeen" },
];

/** The station agents (device service) page: status filter, search and the table. */
export function AgentsPage() {
  const t = useT(stationsMessages);
  const status = useStationStatus();
  const [filter, setFilter] = useState<"all" | StationStatus>("all");
  const [query, setQuery] = useState("");
  const [registering, setRegistering] = useState(false);
  const register = usePlatformPermissions(["iam.serviceTokens.create"]);

  const all = status.data?.stations ?? [];
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter(
      (s) => (filter === "all" || s.status === filter) && (q === "" || s.station_id.toLowerCase().includes(q)),
    );
  }, [all, filter, query]);

  const counts = {
    all: all.length,
    online: all.filter((s) => s.status === "online").length,
    offline: all.filter((s) => s.status === "offline").length,
    never_seen: all.filter((s) => s.status === "never_seen").length,
  };

  const { rows: page, pager } = usePaged(rows, `${filter}|${query}`, 25);

  return (
    <>
      {registering && <RegisterStation open onClose={() => setRegistering(false)} />}
      <PageHeader
        title={t("agentsTitle")}
        actions={
          <Button variant="primary" onClick={() => setRegistering(true)} disabled={!register.can("iam.serviceTokens.create")} disabledReason={register.reason("iam.serviceTokens.create")}>
            {t("registerStation")}
          </Button>
        }
      />
      {status.isPending ? (
        <Loading label={t("loadingStations")} />
      ) : status.isError ? (
        <ErrorState error={status.error} onRetry={() => status.refetch()} />
      ) : counts.all === 0 ? (
        <EmptyState title={t("noStationsRegistered")} description={t("stationsAppearHereOnce")} />
      ) : (
        <Container flush>
          <div className="flex flex-wrap items-center justify-between gap-2 p-3">
            <SegmentedControl
              label={t("statusFilter")}
              value={filter}
              onChange={setFilter}
              options={FILTERS.filter((f) => f.value === "all" || f.value === filter || counts[f.value] > 0).map((f) => ({ value: f.value, label: t(f.label), count: counts[f.value] }))}
            />
            <ListFilter count={counts.all} value={query} onChange={setQuery} label={t("filterStationsById")} />
          </div>
          {rows.length === 0 ? <EmptyState title={t("noStationsMatch")} description={t("tryADifferentFilter")} /> : <StationTable rows={page} to={(id) => `/stations/workbench?station=${encodeURIComponent(id)}`} label={t("stations")} />}
          {rows.length > 25 && <Pager {...pager} noun={t("stationsNoun")} />}
        </Container>
      )}
    </>
  );
}
