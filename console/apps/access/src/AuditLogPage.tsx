import { useState } from "react";
import { useT } from "@openkaldera/app-sdk";
import { auditActionOptions, auditName, useAuditPage } from "@openkaldera/sdk";
import { Container, EmptyState, ErrorState, Loading, PageHeader, Pager, Select } from "@openkaldera/ui";
import { accessMessages } from "./messages";
import { AuditTable } from "./AuditTable";
import { Requires } from "./shared";

const WHEN = [
  { key: "when1h", hours: 1 },
  { key: "when24h", hours: 24 },
  { key: "when7d", hours: 168 },
  { key: "whenAll", hours: null },
] as const;

export function AuditLogPage() {
  const t = useT(accessMessages);
  return (
    <>
      <PageHeader title={t("auditLog")} />
      <Requires permission="iam.audit.read">
        <AuditLog />
      </Requires>
    </>
  );
}

/** The start of a "within the last N hours" window, rounded to the minute so the query stays the same between renders. */
function sinceHours(hours: number | null): string | undefined {
  if (hours === null) return undefined;
  return new Date(Math.floor(Date.now() / 60_000) * 60_000 - hours * 3_600_000).toISOString();
}

/** The audit log a page at a time; filters are applied by IAM, so every page and the total match them. */
function AuditLog() {
  const t = useT(accessMessages);
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [when, setWhen] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const audit = useAuditPage({ limit: pageSize, offset: (page - 1) * pageSize, service: "iam", actor, action, since: sinceHours(when) });
  const filter = (set: () => void) => {
    set();
    setPage(1);
  };
  if (audit.isPending) return <Loading label={t("loadingAuditLog")} />;
  if (audit.isError) return <ErrorState error={audit.error} onRetry={() => audit.refetch()} />;
  const { events, total, actors, actions } = audit.data;
  return (
    <Container flush>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <Select width="auto" aria-label={t("filterActor")} value={actor} onChange={(e) => filter(() => setActor(e.target.value))} options={[{ value: "", label: t("anyActor") }, ...actors.map((a) => ({ value: a, label: auditName(a) }))]} />
        <Select width="auto" aria-label={t("filterAction")} value={action} onChange={(e) => filter(() => setAction(e.target.value))} options={auditActionOptions(actions, t("anyAction"))} />
        <Select
          width="auto"
          aria-label={t("filterWhen")}
          value={when === null ? "" : String(when)}
          onChange={(e) => filter(() => setWhen(e.target.value === "" ? null : Number(e.target.value)))}
          options={WHEN.map((w) => ({ value: w.hours === null ? "" : String(w.hours), label: t(w.key) }))}
        />
      </div>
      {total === 0 ? (
        <EmptyState headingLevel={2} title={t("noEventsMatch")} description={t("noEventsMatchBody")} />
      ) : (
        <>
          <AuditTable events={events} />
          <Pager page={page} pageSize={pageSize} total={total} noun={t("eventsNoun")} onPage={setPage} onPageSize={(n) => filter(() => setPageSize(n))} />
        </>
      )}
    </Container>
  );
}
