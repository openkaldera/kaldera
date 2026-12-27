import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { displayZone, zoneName } from "@openkaldera/app-sdk";
import { ErrorState, Loading, Pager, Select, Table, Td, Th, useNow, usePaged } from "@openkaldera/ui";
import { useHotspots, useImports, useVolcanoes, useVrp } from "../api/client";
import { ThermalPage, useThermalPermissions, useTT, useVolcano } from "../shared/frame";
import { mw, num, Panel, when } from "../shared/ui";
import { HotspotMap, MapKey } from "../visual/HotspotMap";
import { VrpChart, VrpKey } from "../visual/VrpChart";

const DAYS = [7, 30, 90, 365] as const;
const DAY = 86_400_000;

export function HotspotsPage() {
  const t = useTT();
  const { volcano } = useVolcano();
  const perms = useThermalPermissions();
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();
  const days = DAYS.find((d) => String(d) === params.get("days")) ?? 30;
  const from = new Date(Math.floor((now - days * DAY) / DAY) * DAY).toISOString();
  const hs = useHotspots(volcano?.id ?? null, from);
  const vrp = useVrp(volcano?.id ?? null, from);
  const vols = useVolcanoes();
  const tuning = vols.data?.find((v) => v.id === volcano?.id)?.tuning;
  const [sel, setSel] = useState<string | null>(null);
  const list = [...(hs.data?.hotspots ?? [])].reverse();
  const paged = usePaged(list, `${volcano?.id} ${days}`);
  const actions = (
    <Select aria-label={t("window")} width="auto" value={String(days)} onChange={(e) => { const p = new URLSearchParams(params); p.set("days", e.target.value); setParams(p, { replace: true }); }}
      options={DAYS.map((d) => ({ value: String(d), label: t("lastDays", { n: d }) }))} />
  );
  const body = (() => {
    if (hs.error || vrp.error) return <ErrorState error={hs.error ?? vrp.error} onRetry={() => { void hs.refetch(); void vrp.refetch(); }} />;
    if (!hs.data || !vrp.data || !volcano) return <Loading label={t("loading")} />;
    const radius = hs.data.volcano.radius_km;
    return (
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <div className="grid gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Panel id="th-vrp" title={t("vrpTitle", { n: days })}>
            <VrpChart vrp={vrp.data} warning={tuning?.alarm.warning_vrp_mw ?? null} height={340} />
            <VrpKey vrp={vrp.data} />
          </Panel>
          <Panel id="th-map" title={t("mapTitle", { n: days })}>
            <HotspotMap volcano={volcano} radiusKm={radius} hotspots={hs.data.hotspots} now={now} selected={sel} height={340} />
            <MapKey volcano={volcano} radiusKm={radius} hotspots={hs.data.hotspots} now={now} />
          </Panel>
        </div>
        <Panel id="th-list" title={t("hotspotsList", { n: list.length })}>
          {tuning && <p className="mb-3 text-sm text-fg-muted">{t("vrpRule", { radius: num(tuning.radius_km, 1), conf: t(`conf_${tuning.min_confidence}`), h: tuning.alarm.new_within_h, mw: mw(tuning.alarm.warning_vrp_mw, 0) })}</p>}
          {list.length === 0 ? <p className="text-sm text-fg-muted">{t("noHotspots")}</p> : (
            <div className="overflow-x-auto [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <Table label={t("hotspotsList", { n: list.length })}>
                <thead>
                  <tr><Th>{t("acquired", { zone: zoneName(displayZone()) })}</Th><Th>{t("satellite")}</Th><Th align="right">{t("frp")}</Th><Th align="right">{t("brightness")}</Th><Th align="right">{t("distance")}</Th><Th>{t("confidence")}</Th></tr>
                </thead>
                <tbody>
                  {paged.rows.map((h) => (
                    <tr key={h.id} className={sel === h.id ? "bg-accent-soft" : undefined} onMouseEnter={() => setSel(h.id)} onMouseLeave={() => setSel(null)}>
                      <Td>{when(h.acquired_at)}</Td>
                      <Td>{h.satellite} <span className="text-xs text-fg-muted">{h.source} · {h.daynight === "N" ? t("night") : t("day")}</span></Td>
                      <Td align="right">{h.frp_mw === null ? "—" : num(h.frp_mw, 1)}</Td>
                      <Td align="right">{h.brightness_k === null ? "—" : num(h.brightness_k, 1)}</Td>
                      <Td align="right">{num(h.distance_km, 1)}</Td>
                      <Td>{t(`conf_${h.confidence as "low"}`)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
          {list.length > 25 && <Pager {...paged.pager} noun={t("hotspotsNoun")} />}
        </Panel>
        <Imports canImport={perms.can("thermal.hotspots.import")} />
      </div>
    );
  })();
  return <ThermalPage title={t("hotspotsTitle")} description={t("hotspotsDescription")} actions={actions}>{body}</ThermalPage>;
}

function Imports({ canImport }: { canImport: boolean }) {
  const t = useTT();
  const im = useImports();
  const paged = usePaged(im.data?.imports ?? [], "", 10);
  if (!im.data) return null;
  return (
    <Panel id="th-imports" title={t("importsTitle")} actions={canImport ? <Link to="/thermal/import" className="text-sm text-link hover:underline">{t("importFirms")}</Link> : undefined}>
      <p className="mb-2 text-sm text-fg-muted">{im.data.fetcher.enabled ? t("fetcherOn") : t("fetcherOff")}</p>
      {im.data.imports.length === 0 ? <p className="text-sm text-fg-muted">{t("noImports")}</p> : (
        <div className="overflow-x-auto">
          <Table label={t("importsTitle")}>
            <thead><tr><Th>{t("when")}</Th><Th>{t("file")}</Th><Th align="right">{t("rows")}</Th><Th align="right">{t("matched")}</Th><Th align="right">{t("inserted")}</Th><Th align="right">{t("duplicates")}</Th><Th align="right">{t("rejected")}</Th></tr></thead>
            <tbody>
              {paged.rows.map((r) => (
                <tr key={r.id}>
                  <Td>{when(r.created_at)}</Td><Td>{r.filename} <span className="text-xs text-fg-muted">{r.created_by}</span></Td><Td align="right">{r.rows}</Td><Td align="right">{r.matched}</Td><Td align="right">{r.inserted}</Td><Td align="right">{r.duplicates}</Td><Td align="right">{r.rejected}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {im.data.imports.length > 10 && <Pager {...paged.pager} noun={t("importsNoun")} />}
        </div>
      )}
    </Panel>
  );
}
