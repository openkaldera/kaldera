import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Archive, EllipsisVertical, Pencil, Trash2 } from "lucide-react";
import { formatRelative } from "@openkaldera/i18n";
import {
  AcquisitionDialog,
  acquisitionStateLabel,
  ChangeHistory,
  DeleteDialog,
  deleteAcquisition,
  methodLabel,
  outputLabel,
  protocolLabel,
  registryMessages,
  siteLocation,
  updateAcquisition,
  type Acquisition,
  type NetworkDocument,
} from "@openkaldera/registry";
import { format } from "@openkaldera/app-sdk";
import { resourceName, usePermissions } from "@openkaldera/sdk";
import { Badge, Button, buttonClass, Container, EmptyState, KeyValuePairs, Menu, PageHeader, StatusGlyph, StatusIndicator, TextLink, Verdict, When } from "@openkaldera/ui";
import { gatewayFor, gatewayFresh, HEALTH_STATUS, healthOf, isAgentMethod, type Live } from "../model";
import { Chain } from "../shared/Chain";
import { WithAcquisitions } from "../shared/data";
import { neverSeen } from "../shared/StationLine";
import { RegisterComputerLink } from "../shared/RegisterAcquisition";
import { useAcquisitionT } from "../text";

export function AcquisitionPage() {
  const t = useAcquisitionT();
  const { id = "" } = useParams();
  return (
    <WithAcquisitions>
      {({ doc, live }) => {
        const a = doc.acquisitions.find((x) => x.id === id);
        if (!a)
          return (
            <>
              <PageHeader title={t("notFoundTitle")} />
              <EmptyState title={t("notFoundTitle")} description={t("notFoundDetail", { id })} />
            </>
          );
        return <Detail doc={doc} acquisition={a} live={live} />;
      }}
    </WithAcquisitions>
  );
}

function Detail({ doc, acquisition: a, live }: { doc: NetworkDocument; acquisition: Acquisition; live: Live }) {
  const t = useAcquisitionT();
  const perms = usePermissions(a.name || resourceName("acquisition", a.id), ["registry.acquisitions.update", "registry.acquisitions.delete"]);
  const canUpdate = perms.can("registry.acquisitions.update");
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<"edit" | "retire" | "delete" | null>(null);
  const health = healthOf(a, live);
  const host = doc.assets.find((x) => x.id === a.host_asset_id);
  const retired = a.state === "retired";
  const linkName = (id: string) => {
    const l = doc.links.find((x) => x.id === id);
    if (!l) return id;
    return t("linkName", { from: siteLocation(doc, l.from_site_id), to: siteLocation(doc, l.to_site_id), kind: format(registryMessages, `linkKind.${l.kind}` as never) });
  };
  const instrumentName = (id: string) => {
    const i = doc.instruments.find((x) => x.id === id);
    return i ? t("instrumentAt", { kind: i.kind, model: i.model, site: siteLocation(doc, i.site_id) }) : id;
  };
  const items = [
    { label: t("fieldState"), value: <Badge tone={retired ? "neutral" : a.state === "managed" ? "ok" : a.state === "legacy" ? "warn" : "info"}>{acquisitionStateLabel(a.state)}</Badge> },
    { label: t("fieldMethod"), value: methodLabel(a.method) },
    { label: t("fieldProtocol"), value: protocolLabel(a.protocol) },
    { label: t("fieldStation"), value: a.station_code || "—" },
    { label: t("fieldComputer"), value: host ? <TextLink to={`/assets/${encodeURIComponent(host.id)}`}>{t("computerTitle", { tag: host.asset_tag, model: host.model })}</TextLink> : a.host_asset_id || "—" },
    { label: t("fieldOutput"), value: a.output_detail ? t("outputWith", { output: outputLabel(a.output), detail: a.output_detail }) : outputLabel(a.output) },
    ...(a.endpoint ? [{ label: t("fieldEndpoint"), value: <span className="font-mono">{a.endpoint}</span> }] : []),
    { label: t("fieldSoftware"), value: a.software || "—" },
    { label: t("fieldInstruments"), value: a.instrument_ids.length ? <ul>{a.instrument_ids.map((i) => <li key={i}>{instrumentName(i)}</li>)}</ul> : "—" },
    { label: t("fieldLinks"), value: a.link_ids.length ? <ul>{a.link_ids.map((l) => <li key={l}>{linkName(l)}</li>)}</ul> : "—" },
    ...(a.notes ? [{ label: t("fieldNotes"), value: <span className="whitespace-pre-wrap">{a.notes}</span> }] : []),
  ];
  const more = [
    ...(canUpdate && !retired ? [{ key: "retire", label: t("retire"), icon: Archive, onSelect: () => setDialog("retire") }] : []),
    ...(perms.can("registry.acquisitions.delete") && (a.state === "planned" || a.state === "legacy") ? [{ key: "delete", label: t("delete"), icon: Trash2, danger: true, onSelect: () => setDialog("delete") }] : []),
  ];
  const legacy = a.method === "legacy-script";
  const detail = !retired && legacy ? (a.output_detail ? t("legacyWrites", { output: outputLabel(a.output), detail: a.output_detail }) : t("legacyWritesUnknown")) : retired ? undefined : t(`healthDetail_${health}`);
  const reader = !retired && (isAgentMethod(a.method) || a.method === "gateway");
  return (
    <>
      <PageHeader
        title={a.display_name}
        actions={
          canUpdate || perms.can("registry.acquisitions.delete") ? (
            <>
              {canUpdate && (
                <Button onClick={() => setDialog("edit")}>
                  <Pencil aria-hidden className="size-4" />
                  {t("edit")}
                </Button>
              )}
              {/* The registry deletes only planned or legacy records never retired; others are retired. */}
              {more.length > 0 && (
                <Menu label={t("moreActions")} className={buttonClass("secondary", "md", true)} items={more}>
                  <EllipsisVertical aria-hidden className="size-4" />
                </Menu>
              )}
            </>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <Verdict status={retired ? "unknown" : HEALTH_STATUS[health]} detail={detail}>
          {retired ? t("retiredVerdict") : t(`health_${health}`)}
        </Verdict>
        <Container title={t("pathTitle")}>
          <Chain doc={doc} acquisition={a} live={live} large />
        </Container>
        <div className={reader ? "grid items-start gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]" : ""}>
          <Container title={t("detailsTitle")}>
            <KeyValuePairs items={items} columns={reader ? 2 : 3} />
          </Container>
          {reader && <LiveStatus acquisition={a} live={live} />}
        </div>
        <ChangeHistory doc={doc} objectType="acquisition" objectId={a.id} />
      </div>
      {dialog === "edit" && <AcquisitionDialog open onClose={() => setDialog(null)} doc={doc} acquisition={a} registerComputer={<RegisterComputerLink />} />}
      {dialog === "retire" && (
        <DeleteDialog
          open
          title={t("retireTitle", { name: a.display_name })}
          body={t("retireBody")}
          onClose={() => setDialog(null)}
          run={(reason) => updateAcquisition(a.id, { state: "retired", reason })}
          confirmLabel={t("retire")}
          tone="primary"
        />
      )}
      {dialog === "delete" && (
        <DeleteDialog
          open
          title={t("deleteTitle", { name: a.display_name })}
          body={t("deleteBody")}
          onClose={() => setDialog(null)}
          run={(reason) => deleteAcquisition(a.id, reason)}
          onDeleted={() => navigate("/acquisition")}
        />
      )}
    </>
  );
}

function NoAccess({ title }: { title: string }) {
  const t = useAcquisitionT();
  return (
    <Container title={title}>
      <p className="text-sm text-fg-muted">{t("liveNoAccess")}</p>
    </Container>
  );
}

/** What the reader itself reports: the agent's heartbeat and components, or the gateway's push and conditions. */
function LiveStatus({ acquisition: a, live }: { acquisition: Acquisition; live: Live }) {
  const t = useAcquisitionT();
  if (isAgentMethod(a.method)) {
    if (!live.stations) return <NoAccess title={t("agentTitle", { code: a.station_code })} />;
    const st = live.stations.get(a.station_code);
    return (
      <Container title={t("agentTitle", { code: a.station_code })}>
        {!st ? (
          <p className="text-sm text-fg-muted">{t("agentNotReporting", { code: a.station_code })}</p>
        ) : (
          <div className="flex flex-col gap-4">
            <KeyValuePairs
              columns={2}
              items={[
                { label: t("agentStatus"), value: <StatusIndicator status={st.status} /> },
                { label: t("agentLastSeen"), value: neverSeen(st.last_seen) ? t("never") : <When at={st.last_seen} now={live.now} /> },
                { label: t("agentVersionLabel"), value: st.agent_version || "—" },
                { label: t("agentPlatform"), value: st.platform || "—" },
              ]}
            />
            {st.components.length > 0 && (
              <ul aria-label={t("componentsLabel")} className="flex flex-col gap-1.5 text-sm">
                {st.components.map((c) => (
                  <li key={c.name} className="flex items-start gap-2">
                    <StatusGlyph status={c.ok ? "ok" : "stopped"} className="mt-1" />
                    <span className="min-w-0">
                      <span className="font-mono text-fg">{c.name}</span>
                      <span className="sr-only">{c.ok ? t("componentOk") : t("componentFailing")}</span>
                      {c.detail && <span className="ms-2 text-fg-muted">{c.detail}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Container>
    );
  }
  if (a.method === "gateway") {
    if (!live.gateways) return <NoAccess title={t("gatewayTitle")} />;
    const g = gatewayFor(a.station_code, live.gateways);
    return (
      <Container title={t("gatewayTitle")}>
        {!g ? (
          <p className="text-sm text-fg-muted">{t("gatewayNotReporting", { code: a.station_code })}</p>
        ) : (
          <div className="flex flex-col gap-4">
            <KeyValuePairs
              columns={2}
              items={[
                { label: t("gatewayId"), value: <TextLink to={`/gateways/${encodeURIComponent(g.id)}`}>{g.id}</TextLink> },
                { label: t("agentStatus"), value: <StatusIndicator status={gatewayFresh(g, live.now) ? "online" : "offline"} /> },
                { label: t("gatewayLastPush"), value: t("ago", { ago: formatRelative(g.received_at, live.now) }) },
              ]}
            />
            <ul aria-label={t("conditionsLabel")} className="flex flex-col gap-1.5 text-sm">
              {g.status.conditions.map((c) => (
                <li key={c.type} className="flex items-start gap-2">
                  <StatusGlyph status={c.status ? "ok" : "stopped"} className="mt-1" />
                  <span className="min-w-0">
                    <span className="font-mono text-fg">{c.type}</span>
                    <span className="sr-only">{c.status ? t("componentOk") : t("componentFailing")}</span>
                    {!c.status && (c.message || c.reason) && <span className="ms-2 text-fg-muted">{c.message || c.reason}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Container>
    );
  }
  return null;
}
