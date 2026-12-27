import { Fragment, type ReactNode } from "react";
import { ChevronRight, Cpu, Database, FileText, Gauge, Radio, Server } from "lucide-react";
import { clsx } from "clsx";
import { format } from "@openkaldera/app-sdk";
import { osLabel, outputLabel, registryMessages, siteLocation, type Acquisition, type NetworkDocument } from "@openkaldera/registry";
import { FRESHNESS_TEXT, TROUBLE_GROUND, StatusGlyph, type Freshness } from "@openkaldera/ui";
import { chainOf, type Live } from "../model";
import { useAcquisitionT } from "../text";

type HopProps = { icon: typeof Cpu; title: string; sub?: string; status: Freshness; large?: boolean };

function Hop({ icon: Icon, title, sub, status, large }: HopProps) {
  const t = useAcquisitionT();
  if (!large) {
    const trouble = status === "stopped" || status === "late";
    return (
      <span title={sub} className={clsx("inline-flex min-w-0 items-center gap-1 text-xs", trouble ? FRESHNESS_TEXT[status] : "text-fg-muted")}>
        {trouble && <StatusGlyph status={status} size={10} />}
        <span className="truncate">{title}</span>
        <span className="sr-only">{t(`hop_${status}`)}</span>
      </span>
    );
  }
  return (
    <span className={clsx("flex min-w-0 items-center gap-2 rounded-lg px-3 py-2", TROUBLE_GROUND[status] ?? "bg-surface-2")}>
      <Icon aria-hidden className="size-5 shrink-0 text-fg-muted" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-fg">{title}</span>
        {sub && <span className="block truncate text-xs text-fg-muted">{sub}</span>}
      </span>
      <StatusGlyph status={status} size={14} />
      <span className="sr-only">{t(`hop_${status}`)}</span>
    </span>
  );
}

const Arrow = () => <ChevronRight aria-hidden className="size-3.5 shrink-0 text-fg-subtle" />;

/** The acquisition as its path: instruments → links → computer → destination. Large: a box per hop; otherwise one line of words, only the troubled hops coloured. */
export function Chain({ doc, acquisition: a, live, large = false }: { doc: NetworkDocument; acquisition: Acquisition; live: Live; large?: boolean }) {
  const t = useAcquisitionT();
  const c = chainOf(doc, a, live);
  const host = doc.assets.find((x) => x.id === a.host_asset_id);
  const hops: ReactNode[] = [];
  hops.push(
    ...c.instruments.map((i) => (
      <Hop key={`i-${i.id}`} icon={Gauge} title={i.model ? t("instrumentHop", { kind: i.kind, model: i.model }) : i.kind} sub={i.siteId ? siteLocation(doc, i.siteId) : undefined} status={c.instrumentStatus} large={large} />
    )),
  );
  if (c.instruments.length === 0) hops.push(<Hop key="i-none" icon={Gauge} title={t("noInstrument")} status="unknown" large={large} />);
  for (const l of c.links) {
    hops.push(
      <Hop
        key={`l-${l.id}`}
        icon={Radio}
        title={l.kind ? format(registryMessages, `linkKind.${l.kind}` as never) : l.id}
        sub={!l.probed ? t("linkNotProbed") : l.status === "ok" ? t("linkUp") : l.status === "stopped" ? t("linkDown") : t("linkUnknown")}
        status={l.status}
        large={large}
      />,
    );
  }
  hops.push(
    <Hop
      key="host"
      icon={Cpu}
      title={host?.asset_tag || t("unknownComputer")}
      sub={host ? [host.os ? osLabel(host.os) : "", host.site_id ? siteLocation(doc, host.site_id) : ""].filter(Boolean).join(" · ") || undefined : undefined}
      status={c.computerStatus}
      large={large}
    />,
  );
  const d = c.destination;
  hops.push(
    <Hop
      key="dest"
      icon={d.output === "platform" ? Server : d.output === "file" ? FileText : Database}
      title={outputLabel(d.output)}
      sub={d.output === "platform" ? a.station_code || undefined : d.detail || t("notMonitored")}
      status={d.status}
      large={large}
    />,
  );
  return (
    <span className={clsx("flex flex-wrap items-center", large ? "gap-2" : "gap-x-1 gap-y-0.5")}>
      {hops.map((h, i) => (
        <Fragment key={i}>
          {i > 0 && <Arrow />}
          {h}
        </Fragment>
      ))}
    </span>
  );
}
