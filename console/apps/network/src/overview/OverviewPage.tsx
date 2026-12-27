import { useMemo, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, Plus, X } from "lucide-react";
import { format, useT } from "@openkaldera/app-sdk";
import { formatNumber, usePlatformPermissions } from "@openkaldera/sdk";
import { Button, buttonClass, Container, FigureStrip, GeoMap, IconButton, PageHeader, type MapLink, type MapPoint } from "@openkaldera/ui";
import { dependents, hasGeo, hazardUnderlay, HazardFailed, HazardLegend, HazardToggle, useHazardMaps, zoneCorners, SiteDialog, siteLabel, type LinkFlowState, type NetworkDocument } from "@openkaldera/registry";
import { networkMessages } from "../messages";
import { probeText } from "../probeText";
import { WithNetwork, type NetworkData } from "../shared/data";
import { activePlaces, placeStatus, type ProbeMap } from "../shared/model";
import { PlaceActions } from "../shared/PlaceActions";
import { FlowToggle } from "../shared/FlowToggle";
import { FlowPanel } from "./FlowPanel";
import { HazardPanel } from "./HazardPanel";
import { zoneOfSite } from "./hazards";
import { describe, selectionFor, type Selection } from "./describe";
import { Legend } from "./Legend";

/** The network at a glance: the map with link states leads; beside it the selected place and the links to check. */
export function OverviewPage() {
  return <WithNetwork>{(d) => <Overview {...d} />}</WithNetwork>;
}

function Overview(data: NetworkData) {
  const { doc, stationStatus, probes, flows, now } = data;
  const t = useT(networkMessages);
  const create = usePlatformPermissions(["registry.sites.create"]);
  const [selection, setSelection] = useState<Selection>(null);
  const [registering, setRegistering] = useState(false);
  const [still, setStill] = useState(false);
  const hazards = useHazardMaps(doc.volcanoes.map((v) => v.id));
  const [zones, setZones] = useState(true);
  const underlay = useMemo(() => hazardUnderlay(zones ? hazards.maps : []), [zones, hazards.maps]);
  const extent = useMemo(() => (zones ? hazards.maps.flatMap(zoneCorners) : []), [zones, hazards.maps]);
  const places = activePlaces(doc);
  const stations = places.filter((s) => s.kind === "station");
  const posts = places.filter((s) => s.kind === "post");

  const points = useMemo<MapPoint[]>(() => {
    const out: MapPoint[] = [];
    for (const s of places) {
      if (!hasGeo(s.placement)) continue;
      const kind = s.kind === "station" ? "station" : s.kind === "post" ? "post" : "office";
      out.push({ id: s.id, name: siteLabel(s), kind, lon: s.placement.lon, lat: s.placement.lat, status: placeStatus(s, stationStatus) });
    }
    for (const v of doc.volcanoes) {
      if (hasGeo(v.placement)) out.push({ id: v.id, name: v.display_name, kind: "volcano", lon: v.placement.lon, lat: v.placement.lat, status: "facility" });
    }
    return out;
  }, [doc, places, stationStatus]);
  const links = useMemo(() => mapLinks(doc, places.filter((s) => s.planned_only).map((s) => s.id), probes, flows, now), [doc, places, probes, flows, now]);
  const moving = links.some((l) => l.flow === "flowing" || l.flow === "weak");

  const hidden = [...places.map((s) => s.placement), ...doc.volcanoes.map((v) => v.placement)].filter((p) => p.kind === "redacted").length;
  const installed = stations.filter((s) => !s.planned_only);
  const planned = stations.length - installed.length;
  const count = (st: string) => installed.filter((s) => placeStatus(s, stationStatus) === st).length;
  const online = count("online");
  const offline = count("offline");
  const neverSeen = count("never_seen");
  const relayed = new Set(posts.flatMap((p) => dependents(doc, p.id).filter((d) => d.kind === "station").map((d) => d.id))).size;
  const selected = selection ? describe(doc, selection, stationStatus, probes, now) : null;
  const selectedZone = selection?.kind === "site" ? zoneOfSite(doc, selection.id, hazards.maps) : null;
  if (selected && selectedZone) selected.rows.push([t("hazardZone"), selectedZone]);
  const selectedSite = selection?.kind === "site" ? doc.sites.find((s) => s.id === selection.id) : undefined;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={doc.networks.map((n) => `${n.code} · ${n.display_name}`).join(", ") || t("noNetworks")}
        actions={
          <Button variant="primary" onClick={() => setRegistering(true)} disabled={!!create.reason("registry.sites.create")} disabledReason={create.reason("registry.sites.create")}>
            <Plus aria-hidden className="size-4" />
            {t("registerPlace")}
          </Button>
        }
      />
      {registering && <SiteDialog open onClose={() => setRegistering(false)} doc={doc} />}

      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <FigureStrip
          label={t("title")}
          items={[
            { label: t("reportingNow"), value: `${formatNumber(online)} / ${formatNumber(installed.length)}`, hint: planned ? t("stationsHint", { planned }) : undefined, tone: offline > 0 ? "warn" : undefined, href: "/network/stations" },
            { label: t("offline"), value: formatNumber(offline), hint: neverSeen ? t("reportingHint", { never: neverSeen }) : undefined, tone: offline > 0 ? "bad" : undefined, href: "/network/stations?status=offline" },
            { label: t("posts"), value: formatNumber(posts.length), hint: t("postsHint", { relayed }), href: "/network/places?kind=post" },
            ...(hidden > 0 ? [{ label: t("hiddenByAccess"), value: formatNumber(hidden), hint: t("hiddenHint") }] : []),
          ]}
        />

        <div className="grid items-start gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
          <Container
            title={t("geography")}
            actions={
              <>
                {hazards.maps.length > 0 && <HazardToggle on={zones} onChange={setZones} />}
                {moving && <FlowToggle still={still} onChange={setStill} />}
              </>
            }
            flush
          >
            <div className="px-[min(1rem,var(--d-pad))]">
              <GeoMap label={t("mapLabel")} points={points} links={links} hiddenCount={hidden} selectedId={selection?.id ?? null} onSelect={(id) => setSelection(selectionFor(doc, id))} still={still} underlay={underlay} extent={extent} />
            </div>
            <div className="flex flex-col gap-2 px-[var(--d-pad)] py-3">
              <Legend points={points} links={links} />
              {hazards.failed && <HazardFailed />}
              {zones && hazards.maps.length > 0 && <HazardLegend maps={hazards.maps} />}
            </div>
          </Container>

          <div className="flex flex-col gap-[var(--d-gap-l)]">
            <div aria-live="polite" className="empty:hidden">
              {selected && selection && (
                <Container
                  title={selected.rows[0]?.[1] ?? selected.kind}
                  description={selected.kind}
                  actions={
                    <>
                      {selectedSite && <PlaceActions doc={doc} site={selectedSite} />}
                      <IconButton variant="ghost" icon={X} label={t("clearSelection")} onClick={() => setSelection(null)} />
                    </>
                  }
                >
                  <dl className="grid grid-cols-[7rem_1fr] gap-y-[var(--d-gap-s)] text-sm">
                    {selected.rows.slice(1).map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-fg-muted">{k}</dt>
                        <dd className="text-fg">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <Link
                    to={selection.kind === "site" ? `sites/${encodeURIComponent(selection.id)}` : `volcanoes/${encodeURIComponent(selection.id)}`}
                    className={`${buttonClass("secondary", "sm")} mt-[var(--d-gap)]`}
                  >
                    {t("openDetails")}
                    <ArrowRight aria-hidden className="size-4" />
                  </Link>
                </Container>
              )}
            </div>
            <FlowPanel {...data} />
            {hazards.maps.length > 0 && <HazardPanel doc={doc} maps={hazards.maps} />}
          </div>
        </div>
      </div>
    </>
  );
}

const FLOW_TEXT = { flowing: "flowFlowing", weak: "flowWeak", silent: "flowSilent", down: "flowDown" } as const;

function mapLinks(doc: NetworkDocument, plannedIds: string[], probes: ProbeMap, flows: Map<string, LinkFlowState>, now: number): MapLink[] {
  const planned = new Set(plannedIds);
  return doc.links.map((l) => {
    const p = probes.get(l.id);
    const f = flows.get(l.id);
    return {
      id: l.id,
      fromId: l.from_site_id,
      toId: l.to_site_id,
      kind: l.kind,
      planned: planned.has(l.from_site_id) || planned.has(l.to_site_id),
      status: p?.status,
      flow: f?.flow ?? undefined,
      detail: [f?.flow && format(networkMessages, FLOW_TEXT[f.flow]), probeText(p, now)].filter(Boolean).join(" · ") || undefined,
    };
  });
}
