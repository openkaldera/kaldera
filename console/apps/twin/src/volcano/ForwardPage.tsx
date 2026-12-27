/**
 * Forward models: pick a source (a Mogi point or a rectangular dislocation) and see at once the velocity it would
 * give at each station against what was observed, the residuals and the misfit; keep a run with its inputs.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { formatDateTime, formatNumber } from "@openkaldera/app-sdk";
import { resourceName, usePermissions } from "@openkaldera/sdk";
import { Button, Card, CardHeader, ErrorState, FigureStrip, Loading, Pager, Table, Td, Th, usePaged } from "@openkaldera/ui";
import { useForward, useScene, useVolcanoes, type ForwardResult } from "./api";
import { PlanView } from "./PlanView";
import { RunDialog, RunsCard } from "./Runs";
import { Swatch } from "./SceneView";
import { SourceForm, sourceFromForm, defaultForm, formFromSource, type SourceFormValue } from "./SourceForm";
import { useTT } from "../shared/condition";
import { useBase } from "../shared/links";
import { TwinPage } from "../shared/TwinPage";

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const h = setTimeout(() => setD(v), ms);
    return () => clearTimeout(h);
  }, [v, ms]);
  return d;
}

export function ForwardPage() {
  const t = useTT();
  const base = useBase();
  const { id = "" } = useParams();
  const vs = useVolcanoes();
  const scene = useScene(id, null, 7);
  const perms = usePermissions(resourceName("volcano", id), ["twin.forwardRuns.update"]);
  const [form, setForm] = useState<SourceFormValue | null>(null);
  const [saving, setSaving] = useState(false);
  const preferred = scene.data?.source ?? null;

  useEffect(() => {
    if (form === null && scene.data) setForm(defaultForm(preferred));
  }, [scene.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = form ? sourceFromForm(form) : null;
  const source = useDebounced(parsed?.source ?? null, 350);
  const fwd = useForward(id, source);
  const volcano = vs.data?.find((v) => v.id === id);
  const title = volcano ? t("fTitleOf", { name: volcano.display_name }) : t("fTitle");

  if (scene.isError) return <TwinPage title={title}><ErrorState error={scene.error} onRetry={() => scene.refetch()} /></TwinPage>;
  if (!scene.data || !form) return <TwinPage title={title}><Loading label={t("loading")} /></TwinPage>;
  const r = fwd.data;

  return (
    <TwinPage
      title={title}
      breadcrumbs={
        <Link to={`${base}/volcano/${encodeURIComponent(id)}`} className="inline-flex items-center gap-1 text-sm text-link hover:underline">
          <ArrowLeft aria-hidden className="size-3.5" />
          {t("fBack")}
        </Link>
      }
      actions={
        perms.can("twin.forwardRuns.update") ? (
          <Button variant="primary" disabled={!parsed?.source} disabledReason={parsed?.error ? t(parsed.error) : undefined} onClick={() => setSaving(true)}>{t("fSave")}</Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-[var(--d-gap)]">
        <Misfit r={r} />
        <div className="grid gap-[var(--d-gap)] lg:grid-cols-[22rem_minmax(0,1fr)]">
          <SourceForm value={form} onChange={setForm} error={parsed?.error ?? null} preferred={preferred} onPreferred={() => setForm(preferred ? formFromSource(preferred) : defaultForm(null))} />
          <Card>
            <CardHeader title={t("fPlanTitle")} description={r ? t("fPlanDescription", { from: formatDateTime(r.window.from, { dateStyle: "medium" }), to: formatDateTime(r.window.to, { dateStyle: "medium" }) }) : undefined} />
            {fwd.isError && <div className="px-4"><ErrorState error={fwd.error} /></div>}
            <div className="mx-auto w-full max-w-[36rem] px-3">
              {r ? <ForwardPlan r={r} name={scene.data.volcano.display_name} /> : <Loading label={t("loading")} />}
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 px-4 py-3 text-xs text-fg-muted">
              <Swatch kind="observed" label={t("vLegendObserved")} />
              <Swatch kind="modelled" label={t("fLegendPredicted")} />
              <span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-5 rounded-sm bg-gradient-to-r from-info/50 via-transparent to-bad/50" />{t("fLegendField")}</span>
            </div>
          </Card>
        </div>
        <Residuals r={r} />
        <RunsCard volcano={id} canUpdate={perms.can("twin.forwardRuns.update")} onLoad={(src) => setForm(formFromSource(src))} />
      </div>
      <RunDialog open={saving} volcano={id} source={parsed?.source ?? null} onClose={() => setSaving(false)} />
    </TwinPage>
  );
}

function ForwardPlan({ r, name }: { r: ForwardResult; name: string }) {
  const t = useTT();
  const radius = Math.abs(r.field.e0_m);
  const s = r.source;
  return (
    <PlanView
      ground={null}
      radius={radius}
      stations={r.stations.map((st) => ({ code: st.station, e: st.e_m, n: st.n_m, observed: st.observed, modelled: st.predicted }))}
      source={
        s.kind === "okada"
          ? { e: s.east_km * 1000, n: s.north_km * 1000, rect: { strike: s.strike_deg ?? 0, dip: s.dip_deg ?? 90, length: (s.length_km ?? 1) * 1000, width: (s.width_km ?? 1) * 1000 } }
          : { e: s.east_km * 1000, n: s.north_km * 1000, dv: s.dv_m3_per_yr ?? 0 }
      }
      field={{ e0: r.field.e0_m, n0: r.field.n0_m, step: r.field.step_m, cols: r.field.cols, rows: r.field.rows, up: r.field.up_mm_yr }}
      show={{ observed: true, modelled: true, source: true }}
      label={t("fPlanLabel", { n: r.stations.length })}
      summitName={name}
    />
  );
}

function Misfit({ r }: { r: ForwardResult | undefined }) {
  const t = useTT();
  const m = r?.misfit;
  const compared = (m?.stations ?? 0) > 0;
  const vr = m ? m.variance_reduction : null;
  return (
    <FigureStrip
      items={[
        { label: t("fMisfitWrms"), lead: true, value: compared ? formatNumber(m!.wrms_mm_yr, { maximumFractionDigits: 1 }) : "—", unit: compared ? t("vUnitMmYr") : undefined, hint: t("fMisfitWrmsHint") },
        { label: t("fMisfitChi"), tone: compared ? (m!.chi2r <= 2 ? "neutral" : m!.chi2r <= 5 ? "warn" : "bad") : "neutral", value: compared ? formatNumber(m!.chi2r, { maximumFractionDigits: 2 }) : "—", hint: t("fMisfitChiHint") },
        { label: t("fMisfitVr"), tone: compared && vr !== null ? (vr >= 0.7 ? "neutral" : vr >= 0.3 ? "warn" : "bad") : "neutral", value: compared && vr !== null ? t("fPercent", { v: formatNumber(vr * 100, { maximumFractionDigits: 0 }) }) : "—" },
        { label: t("fMisfitStations"), value: r ? `${m!.stations} / ${r.stations.length}` : "—", hint: r && r.deformation.status !== "ok" ? t("fNoObserved") : undefined },
      ]}
    />
  );
}

function Residuals({ r }: { r: ForwardResult | undefined }) {
  const t = useTT();
  const rows = useMemo(() => r?.stations ?? [], [r]);
  const { rows: shown, pager } = usePaged(rows, "");
  const cells = (v: { ve: number; vn: number; vu: number } | null) =>
    (["ve", "vn", "vu"] as const).map((k) => (
      <Td key={k} align="right"><span className="tabular-nums">{v ? formatNumber(v[k], { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "—"}</span></Td>
    ));
  const maxN = Math.max(1, ...rows.map((s) => s.normalised ?? 0));
  return (
    <Card>
      <CardHeader title={t("fResidualsTitle")} />
      <Table label={t("fResidualsTitle")}>
        <thead>
          <tr>
            <td />
            {[t("fColObserved"), t("fColPredicted"), t("fColResidual")].map((name) => (
              <th key={name} scope="colgroup" colSpan={3} className="px-[var(--d-cell-x)] pt-1 text-end text-xs font-semibold text-fg-muted">{name}</th>
            ))}
            <td />
          </tr>
          <tr>
            <Th>{t("fColStation")}</Th>
            {[0, 1, 2].flatMap((g) => [<Th key={`e${g}`} align="right">{t("fColE")}</Th>, <Th key={`n${g}`} align="right">{t("fColN")}</Th>, <Th key={`u${g}`} align="right">{t("fColU")}</Th>])}
            <Th align="right">{t("fColNormalised")}</Th>
          </tr>
        </thead>
        <tbody>
          {shown.map((s) => (
            <tr key={s.station}>
              <Td className="font-medium">{s.station}</Td>
              {cells(s.observed)}
              {cells(s.predicted)}
              {cells(s.residual)}
              <Td align="right">
                {s.normalised !== null ? (
                  <span className="inline-flex items-center gap-2">
                    <span aria-hidden className="h-2 w-16 rounded-sm bg-surface-2"><span className={s.normalised <= 1 ? "block h-full rounded-sm bg-fg-muted" : s.normalised <= 2 ? "block h-full rounded-sm bg-warn" : "block h-full rounded-sm bg-bad"} style={{ width: `${Math.min(100, (s.normalised / maxN) * 100)}%` }} /></span>
                    <span className="w-12 text-end tabular-nums">{formatNumber(s.normalised, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </span>
                ) : "—"}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {rows.length > 25 && <Pager {...pager} noun={t("stationsNoun")} />}
      {r && r.tilt.length > 0 && (
        <p className="px-4 py-2.5 text-xs text-fg-muted">
          {t("fTilt", { list: r.tilt.map((x) => `${x.station} ${formatNumber(x.radial_urad_per_yr, { maximumFractionDigits: 1 })}`).join(", ") })}
        </p>
      )}
    </Card>
  );
}
