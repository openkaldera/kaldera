import { useId, useState, type FormEvent } from "react";
import { useNotify } from "@openkaldera/app-sdk";
import { hasGeo, useNetwork } from "@openkaldera/registry";
import { Button, Dialog, ErrorNote, Field, Input, Select, Toggle } from "@openkaldera/ui";
import { QUANTITIES, useSaveStation, type Quantity, type Station } from "./api";
import { useWT } from "./messages";

const num = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

export function StationDialog({ volcano, station, onClose, onSaved }: { volcano: string; station: Station | null; onClose: () => void; onSaved: (id: string) => void }) {
  const t = useWT();
  const id = useId();
  const notify = useNotify();
  const save = useSaveStation();
  const net = useNetwork();
  const sites = (net.data?.sites ?? []).filter((s) => hasGeo(s.placement));
  const [f, setF] = useState({
    name: station?.display_name ?? "", station: station?.station ?? "", site: station?.site_id ?? "", lat: str(station?.lat), lon: str(station?.lon), elevation: str(station?.elevation_m),
    rainTotal: station?.rain_total ?? false, active: station?.active ?? true,
  });
  const [channels, setChannels] = useState<Partial<Record<Quantity, string>>>(station?.channels ?? {});
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const pickSite = (site: string) => {
    const p = sites.find((s) => s.id === site)?.placement;
    set({ site, ...(p && hasGeo(p) ? { lat: String(p.lat), lon: String(p.lon), ...("elevation_m" in p && typeof p.elevation_m === "number" ? { elevation: String(p.elevation_m) } : {}) } : {}) });
  };
  const lat = num(f.lat);
  const lon = num(f.lon);
  const named = Object.fromEntries(QUANTITIES.flatMap((q) => (channels[q]?.trim() ? [[q, channels[q]!.trim()]] : []))) as Station["channels"];
  const errors = {
    name: f.name.trim() ? null : t("errRequired"),
    station: f.station.trim() ? null : t("errRequired"),
    lat: lat !== null && Math.abs(lat) <= 90 ? null : t("errLat"),
    lon: lon !== null && Math.abs(lon) <= 180 ? null : t("errLon"),
    channels: Object.keys(named).length ? null : t("errChannels"),
  };
  const shown = (k: keyof typeof errors) => (tried ? errors[k] : null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    save.mutate(
      { id: station?.id, body: { display_name: f.name.trim(), volcano, station: f.station.trim(), site_id: f.site || null, lat: lat!, lon: lon!, elevation_m: num(f.elevation), channels: named, rain_total: f.rainTotal, active: f.active } },
      { onSuccess: (s) => { notify({ type: "success", header: t("stationSaved", { name: s.display_name }) }); onSaved(s.id); } },
    );
  };
  return (
    <Dialog
      open
      title={station ? t("editStation") : t("addStation")}
      description={t("stationDialogHelp")}
      onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>{t("cancel")}</Button><Button type="submit" form={id} variant="primary" loading={save.isPending}>{t("save")}</Button></>}
    >
      <form id={id} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("stationName")} error={shown("name")}><Input value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label={t("stationCode")} hint={t("stationCodeHint")} error={shown("station")}><Input value={f.station} maxLength={80} onChange={(e) => set({ station: e.target.value })} /></Field>
        </div>
        <Field label={t("site")} hint={t("siteHint")}><Select value={f.site} onChange={(e) => pickSite(e.target.value)} options={[{ value: "", label: t("noSite") }, ...sites.map((s) => ({ value: s.id, label: s.display_name }))]} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("latitude")} error={shown("lat")}><Input type="number" step="any" inputMode="decimal" value={f.lat} onChange={(e) => set({ lat: e.target.value })} /></Field>
          <Field label={t("longitude")} error={shown("lon")}><Input type="number" step="any" inputMode="decimal" value={f.lon} onChange={(e) => set({ lon: e.target.value })} /></Field>
          <Field label={t("elevation")}><Input type="number" step="any" inputMode="decimal" value={f.elevation} onChange={(e) => set({ elevation: e.target.value })} /></Field>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold text-fg">{t("channels")}</legend>
          <p className="mb-2 text-xs text-fg-muted">{t("channelsHint")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {QUANTITIES.map((q) => <Field key={q} label={t(`q_${q}`)}><Input value={channels[q] ?? ""} maxLength={80} onChange={(e) => setChannels((c) => ({ ...c, [q]: e.target.value }))} /></Field>)}
          </div>
          {shown("channels") && <p role="alert" className="mt-2 text-xs text-bad">{errors.channels}</p>}
        </fieldset>
        {channels.rain?.trim() && <Toggle checked={f.rainTotal} onChange={(rainTotal) => set({ rainTotal })} description={t("rainTotalHint")}>{t("rainTotal")}</Toggle>}
        <Toggle checked={f.active} onChange={(active) => set({ active })}>{t("active")}</Toggle>
        <ErrorNote error={save.error} />
      </form>
    </Dialog>
  );
}
