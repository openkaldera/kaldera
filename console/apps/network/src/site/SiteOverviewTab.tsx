import { useState } from "react";
import { useNavigate } from "react-router";
import { ArrowRight, Plus } from "lucide-react";
import { format, useT } from "@openkaldera/app-sdk";
import { Button, Container, Status, Table, Td, TextLink, Th } from "@openkaldera/ui";
import { dependents, isRetired, lifecycleLabel, LinkDialog, LocationPanel, placePath, registryMessages, routeOf, siteLabel, type NetworkDocument, type Site } from "@openkaldera/registry";
import { networkMessages } from "../messages";
import type { LinkProbe } from "../linkProbes";
import { probeDot, probeText } from "../probeText";

export function SiteOverviewTab({ doc, site, linkReason, probes, now }: { doc: NetworkDocument; site: Site; linkReason: string | undefined; probes: Map<string, LinkProbe>; now: number }) {
  const t = useT(networkMessages);
  const navigate = useNavigate();
  const [linking, setLinking] = useState(false);
  const siteId = site.id;
  const instruments = doc.instruments.filter((i) => i.site_id === siteId);
  const links = doc.links.filter((l) => l.from_site_id === siteId || l.to_site_id === siteId);
  const route = routeOf(doc, siteId);
  const relayed = dependents(doc, siteId);
  const installed = doc.assets.filter((a) => a.site_id === siteId);
  const nameOf = (id: string) => {
    const s = doc.sites.find((x) => x.id === id);
    return s ? siteLabel(s) : id;
  };
  return (
    <>
      <div className="grid items-start gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
        <LocationPanel doc={doc} target={{ type: "site", id: site.id }} name={siteLabel(site)} onSelect={(id) => id !== site.id && navigate(placePath(doc, id))} />
        <Container
          title={t("communications")}
          actions={
            !isRetired(site) ? (
              <Button size="sm" onClick={() => setLinking(true)} disabled={!!linkReason} disabledReason={linkReason}>
                <Plus aria-hidden className="size-4" />
                {t("addLink")}
              </Button>
            ) : undefined
          }
        >
          <div className="flex flex-col gap-4 text-sm">
            <ul className="flex flex-col gap-2.5">
              {links.map((l) => {
                const p = probes.get(l.id);
                return (
                  <li key={l.id}>
                    {l.from_site_id === siteId ? t("linkTo", { name: nameOf(l.to_site_id) }) : t("linkFrom", { name: nameOf(l.from_site_id) })}
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-fg-muted">
                      <span aria-hidden className={`size-2 shrink-0 rounded-full ${probeDot(p)}`} />
                      {format(registryMessages, `linkKind.${l.kind}` as never)} · {probeText(p, now) ?? t("linkNotProbed")}
                    </span>
                  </li>
                );
              })}
              {links.length === 0 && <li className="text-fg-muted">{t("noLinks")}</li>}
            </ul>
            {route.length > 1 && (
              <div>
                <h3 className="text-xs font-semibold text-fg-muted">{t("routeLabel")}</h3>
                <ol className="mt-1 flex flex-wrap items-center gap-1">
                  {route.map((s, i) => (
                    <li key={s.id} className="flex items-center gap-1">
                      {i > 0 && <ArrowRight aria-hidden className="size-3.5 text-fg-subtle" />}
                      {s.id === siteId ? <span>{siteLabel(s)}</span> : <TextLink to={`/network/sites/${encodeURIComponent(s.id)}`}>{siteLabel(s)}</TextLink>}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {relayed.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-fg-muted">{t("relayedThrough")}</h3>
                <p className="mt-1">{relayed.map(siteLabel).join(", ")}</p>
              </div>
            )}
          </div>
        </Container>
      </div>

      <Container title={t("equipment")} flush={instruments.length + installed.length > 0}>
        {instruments.length + installed.length === 0 ? (
          <p className="text-sm text-fg-muted">{t("noEquipment")}</p>
        ) : (
          <Table label={t("equipment")}>
            <thead>
              <tr>
                <Th>{t("model")}</Th>
                <Th>{t("kind")}</Th>
                <Th>{t("serialOrTag")}</Th>
                <Th>{t("channels")}</Th>
                <Th>{t("status")}</Th>
              </tr>
            </thead>
            <tbody>
              {instruments.map((i) => (
                <tr key={i.id} className="hover:bg-surface-2/60">
                  <Td>{i.model}</Td>
                  <Td>{i.kind}</Td>
                  <Td mono>{i.serial}</Td>
                  <Td mono>{doc.sensor_channels.filter((c) => c.instrument_id === i.id).map((c) => c.code).join(" ")}</Td>
                  <Td />
                </tr>
              ))}
              {installed.map((a) => (
                <tr key={a.id} className="hover:bg-surface-2/60">
                  <Td>{a.model}</Td>
                  <Td>{t("asset")}</Td>
                  <Td mono>{a.asset_tag}</Td>
                  <Td />
                  <Td>
                    <Status tone={a.lifecycle === "installed" ? "ok" : a.lifecycle === "in_repair" ? "bad" : "neutral"}>{lifecycleLabel(a.lifecycle)}</Status>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Container>
      {linking && <LinkDialog open onClose={() => setLinking(false)} doc={doc} from={site.id} />}
    </>
  );
}
