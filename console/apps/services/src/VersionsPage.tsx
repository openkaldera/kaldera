import { useState } from "react";
import { Link } from "react-router";
import { categoryLabel, useT, type AppCategory } from "@openkaldera/app-sdk";
import { PLATFORM_SERVICES, usePlatformPermissions } from "@openkaldera/sdk";
import { Container, EmptyState, ErrorState, formatRelative, Loading, PageHeader, SegmentedControl, StatusBadge, Table, Td, Th, useNow, Verdict } from "@openkaldera/ui";
import { servicesMessages } from "./messages";
import { differs, overallStatus, sortVersions, useVersions, versionCounts, versionStatus, type ServiceVersion, type Versions } from "./versions";

const STATE_KEY = { current: "stateCurrent", carried: "stateCarried", skewed: "stateSkewed", unreachable: "stateUnreachable", unknown: "stateUnknown" } as const;
const STATE_HINT = { current: "hintCurrent", carried: "hintCarried", skewed: "hintSkewed", unreachable: "hintUnreachable", unknown: "hintUnknown" } as const;
const NAMES = new Map(PLATFORM_SERVICES.map((s) => [s.id, s.name]));

/** What every service runs, against the platform release; the services that differ come first. */
export function VersionsPage() {
  const t = useT(servicesMessages);
  const perms = usePlatformPermissions(["health.platform.read"]);
  const canRead = perms.can("health.platform.read");
  const q = useVersions(canRead);
  return (
    <>
      <PageHeader title={t("versions")} description={t("versionsDescription")} />
      {perms.pending ? (
        <Loading />
      ) : !canRead ? (
        <EmptyState title={t("versionsNoAccess")} description={t("versionsNoAccessHint")} />
      ) : q.isPending ? (
        <Loading />
      ) : q.isError || !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <Body v={q.data} />
      )}
    </>
  );
}

function Body({ v }: { v: Versions }) {
  const t = useT(servicesMessages);
  const now = useNow(10_000);
  const [show, setShow] = useState<"all" | "differing">("all");
  const c = versionCounts(v.services);
  const rows = sortVersions(show === "differing" ? v.services.filter(differs) : v.services);
  const status = overallStatus(v.services);
  const trouble = (["skewed", "unreachable", "unknown"] as const).filter((s) => c[s] > 0);
  return (
    <>
      <Verdict status={status} detail={trouble.map((s) => `${t(STATE_KEY[s])}: ${c[s]}`).join(" · ") || undefined}>
        {v.release ? t("onRelease", { on: c.onRelease, total: c.total, release: v.release }) : t("noRelease")}
      </Verdict>

      <Container
        title={t("serviceVersions")}
        flush
        actions={
          <SegmentedControl
            label={t("show")}
            value={show}
            onChange={setShow}
            options={[
              { value: "all", label: t("showAll"), count: c.total },
              { value: "differing", label: t("showDiffering"), count: c.skewed + c.unreachable + c.unknown },
            ]}
          />
        }
      >
        {rows.length === 0 ? (
          <p className="px-[var(--d-cell-x)] py-[var(--d-pad)] text-sm text-fg-muted">{t(c.total === 0 ? "noRelease" : "noneDiffer")}</p>
        ) : (
          <Table label={t("serviceVersions")}>
            <thead>
              <tr>
                <Th>{t("service")}</Th>
                <Th>{t("layer")}</Th>
                <Th>{t("release")}</Th>
                <Th>{t("commit")}</Th>
                <Th>{t("state")}</Th>
                <Th align="right">{t("readAge")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <Row key={s.service} s={s} release={v.release} now={now} />
              ))}
            </tbody>
          </Table>
        )}
      </Container>
    </>
  );
}

function Row({ s, release, now }: { s: ServiceVersion; release: string; now: number }) {
  const t = useT(servicesMessages);
  const name = NAMES.get(s.service)?.() ?? s.service;
  return (
    <tr>
      <Td className="font-medium">
        {name}
        {s.details?.mode && (
          <span className="ml-2 text-xs font-normal text-fg-muted" title={models(s.details)}>
            {t("detailMode", { mode: s.details.mode })}
            {s.service === "assistant" && (
              <>
                {" · "}
                <Link to="/assistant/usage" className="text-link hover:underline">
                  {t("detailUsage")}
                </Link>
              </>
            )}
          </span>
        )}
      </Td>
      <Td className="text-fg-muted">{s.layer ? categoryLabel(s.layer as AppCategory) : "—"}</Td>
      <Td mono className={s.release && s.release !== release ? "font-semibold text-warn" : "text-fg"}>
        {s.release || "—"}
      </Td>
      <Td mono className="text-fg-muted">
        {s.commit ? (
          <code translate="no" title={s.commit} className="select-all">
            {s.commit.slice(0, 12)}
          </code>
        ) : (
          "—"
        )}
      </Td>
      <Td>
        <span title={t(STATE_HINT[s.state])}>
          <StatusBadge status={versionStatus(s.state)}>{t(STATE_KEY[s.state])}</StatusBadge>
        </span>
      </Td>
      <Td align="right" className="whitespace-nowrap tabular-nums text-fg-muted">
        {s.read_at ? formatRelative(s.read_at, now) : t("neverAnswered")}
      </Td>
    </tr>
  );
}

/** The models a service names in its details (model.chat, model.deep…), as "chat claude-…, deep …". */
const models = (d: Record<string, string>) =>
  Object.entries(d)
    .filter(([k]) => k.startsWith("model."))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k.slice(6)} ${v}`)
    .join(", ") || undefined;
