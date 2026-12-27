import { useState } from "react";
import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { AudioWaveform, Pencil } from "lucide-react";
import { displayZone, useNotify, zoneName } from "@openkaldera/app-sdk";
import { useRecordVolcano } from "@openkaldera/registry";
import { fetchSeries, toColumns, useStreams } from "@openkaldera/sdk";
import { Button, Dialog, ErrorState, Field, FigureStrip, Input, Loading, Pager, Select, Textarea, usePaged } from "@openkaldera/ui";
import { useCreateTemplate, useFamily, useMatrix, usePatchFamily, useRate, useWaveforms } from "../api/client";
import type { Family, RateSeries } from "../api/schemas";
import { familyName, LABEL, num, Panel, short, SimPage, TEMPLATES, useSimPermissions, useST, useVolcano, when } from "../shared/frame";
import { CcHeatmap } from "../visual/CcHeatmap";
import { envelopePath, TimePanels, type Lane } from "../visual/TimePanels";
import { WaveStack } from "../visual/WaveStack";

export function FamilyPage() {
  const t = useST();
  const { id = "" } = useParams();
  const fam = useFamily(id);
  const perms = useSimPermissions();
  const [editing, setEditing] = useState(false);
  const make = useCreateTemplate();
  const notify = useNotify();
  const { volcano } = useVolcano();
  useRecordVolcano(fam.data?.volcano);
  const f = fam.data;
  const canTpl = perms.can(TEMPLATES);
  const actions = f ? (
    <>
      <Button onClick={() => setEditing(true)} disabled={!perms.can(LABEL)} disabledReason={perms.can(LABEL) ? undefined : perms.reason(LABEL)}>
        <Pencil aria-hidden className="size-4" />
        {t("labelFamily")}
      </Button>
      <Button
        variant="primary"
        loading={make.isPending}
        disabled={!canTpl}
        disabledReason={canTpl ? undefined : perms.reason(TEMPLATES)}
        onClick={() =>
          make.mutate(
            { family_id: f.id, name: t("templateNameFor", { name: familyName(f) }) },
            { onSuccess: () => notify({ type: "success", header: t("templateMade") }), onError: (e) => notify({ type: "error", header: t("templateFailed"), content: e.message }) },
          )
        }
      >
        <AudioWaveform aria-hidden className="size-4" />
        {t("makeTemplate")}
      </Button>
    </>
  ) : undefined;
  const body = (() => {
    if (fam.error) return <ErrorState error={fam.error} onRetry={() => void fam.refetch()} />;
    if (!f) return <Loading label={t("loading")} />;
    return (
      <div className="flex flex-col gap-[var(--d-gap)]">
        <Facts f={f} windowH={volcano?.settings.alarm.window_h ?? null} />
        <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Waves id={f.id} />
          <Panel id="sm-matrix" title={t("matrixTitle")}>
            <MatrixBody id={f.id} />
          </Panel>
        </div>
        <RatePanel id={f.id} />
        <Members f={f} volcano={volcano?.id ?? f.volcano} />
      </div>
    );
  })();
  return (
    <SimPage title={f ? familyName(f) : t("familyTitle")} description={f?.note || undefined} actions={actions}>
      {body}
      {editing && f && <LabelDialog f={f} onClose={() => setEditing(false)} />}
    </SimPage>
  );
}

function Facts({ f, windowH }: { f: Family; windowH: number | null }) {
  const t = useST();
  const firing = !!f.rate?.firing;
  return (
    <>
      <FigureStrip
        items={[
          {
            label: windowH === null ? t("factRate") : t("colRecent", { h: windowH }),
            value: f.rate ? String(f.rate.recent) : "—",
            unit: f.rate ? t("eventsUnit") : undefined,
            hint: f.rate ? `${t("rateAgainst", { thr: num(f.rate.threshold, 1), base: num(f.rate.baseline, 1) })}${firing ? ` · ${t("speedingUp")}` : ""}` : undefined,
            tone: firing ? "warn" : "neutral",
            lead: true,
          },
          { label: t("factSize"), value: String(f.size), hint: f.first && f.last ? `${short(f.first)} – ${short(f.last)} ${zoneName(displayZone())}` : undefined },
          { label: t("factMeanCc"), value: num(f.mean_cc, 3), hint: t("masterIs", { id: f.master }) },
          { label: t("factMagnitude"), value: f.magnitude ? `${num(f.magnitude.min, 1)} – ${num(f.magnitude.max, 1)}` : "—" },
        ]}
      />
      {f.merged_into && <p className="text-sm text-fg-muted">{t("mergedInto", { id: f.merged_into, when: when(f.ended_at) })}</p>}
    </>
  );
}

function Waves({ id }: { id: string }) {
  const t = useST();
  const q = useWaveforms(id);
  const [station, setStation] = useState<string | null>(null);
  const st = station ?? q.data?.stations[0]?.station ?? "";
  return (
    <Panel
      id="sm-waves"
      title={t("wavesTitle")}
      actions={
        q.data && q.data.stations.length > 1 ? (
          <Select aria-label={t("station")} width="auto" value={st} onChange={(e) => setStation(e.target.value)} options={q.data.stations.map((s) => ({ value: s.station, label: s.station }))} />
        ) : undefined
      }
    >
      {q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? <Loading label={t("loading")} /> : <WaveStack data={q.data} station={st} />}
      {q.data && <p className="mt-1 text-xs text-fg-muted">{t("wavesKey", { lo: q.data.band_hz?.[0] ?? "—", hi: q.data.band_hz?.[1] ?? "—" })}</p>}
    </Panel>
  );
}

function MatrixBody({ id }: { id: string }) {
  const t = useST();
  const q = useMatrix(id);
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  return <CcHeatmap data={q.data} />;
}

/** RSAM of the family's first reference station that reports it, over the rate window. */
function useRsam(rate: RateSeries | undefined) {
  const streams = useStreams();
  const sid = (() => {
    for (const st of rate?.stations ?? []) {
      const [net, sta] = st.split(".");
      const s = streams.data?.find((x) => x.network === net && x.station === sta && x.location === "RS" && x.channel === "UXZ");
      if (s) return s.sid;
    }
    return null;
  })();
  const q = useQuery({
    queryKey: ["fdsnws", "series", sid, rate?.start, rate?.end],
    queryFn: ({ signal }) => fetchSeries({ sid: sid!, start: rate!.start, end: rate!.end, maxPoints: 800 }, signal).then((s) => (s ? toColumns(s) : null)),
    enabled: !!sid && !!rate,
    staleTime: 120_000,
  });
  return { sid, data: q.data ?? null, pending: q.isPending && !!sid };
}

const RATE_SPANS = [7, 30, 90, 365] as const;

function RatePanel({ id }: { id: string }) {
  const t = useST();
  const [days, setDays] = useState<number | null>(null);
  const start = days ? new Date(Date.now() - days * 86_400_000).toISOString() : undefined;
  const q = useRate(id, start);
  const rsam = useRsam(q.data);
  const r = q.data;
  const lanes: Lane[] = [];
  let t0 = 0;
  let t1 = 1;
  if (r) {
    t0 = Date.parse(r.start) / 1000;
    t1 = Date.parse(r.end) / 1000;
    const peak = Math.max(1, ...r.counts.map((c, i) => c + (r.detections[i] ?? 0)));
    const total = r.counts.reduce((a, b) => a + b, 0);
    const dtotal = r.detections.reduce((a, b) => a + b, 0);
    lanes.push({
      id: "count",
      label: t("laneCount", { bin: t(`bin_${r.bin}` as "bin_hour") }),
      range: ["0", String(peak)],
      height: 90,
      aria: t("laneCountAria", { n: total, d: dtotal, bin: t(`bin_${r.bin}` as "bin_hour") }),
      draw: (x, _w, h) =>
        r.counts.map((c, i) => {
          const a = t0 + i * r.bin_s;
          const bw = Math.max(1, x(a + r.bin_s) - x(a) - 1);
          const d = r.detections[i] ?? 0;
          const hc = (c / peak) * (h - 4);
          const hd = (d / peak) * (h - 4);
          return (
            <g key={i}>
              {c > 0 && <rect x={x(a)} y={h - hc} width={bw} height={hc} fill="var(--c-accent)" />}
              {d > 0 && <rect x={x(a)} y={h - hc - hd} width={bw} height={hd} fill="var(--c-accent)" fillOpacity={0.35} stroke="var(--c-accent)" strokeWidth={0.6} />}
            </g>
          );
        }),
    });
    const amps = r.points.map((p) => p.amplitude).filter((v): v is number => v !== null && v > 0);
    const lo = amps.length ? Math.log10(Math.min(...amps)) - 0.1 : 0;
    const hi = amps.length ? Math.log10(Math.max(...amps)) + 0.1 : 1;
    lanes.push({
      id: "amp",
      label: t("laneAmplitude"),
      range: amps.length ? [num(Math.min(...amps), 0), num(Math.max(...amps), 0)] : undefined,
      height: 90,
      aria: t("laneAmplitudeAria", { n: amps.length, lo: num(10 ** lo, 1), hi: num(10 ** hi, 1) }),
      draw: (x, _w, h) =>
        r.points.map((p, i) =>
          p.amplitude === null || p.amplitude <= 0 ? null : (
            <circle
              key={i}
              cx={x(Date.parse(p.t) / 1000)}
              cy={h - 4 - ((Math.log10(p.amplitude) - lo) / Math.max(hi - lo, 0.1)) * (h - 8)}
              r={3}
              fill={p.kind === "member" ? "var(--c-accent)" : "none"}
              stroke="var(--c-accent)"
              strokeWidth={1.2}
            />
          ),
        ),
    });
    const c = rsam.data;
    if (c && c.t.length) {
      let max = 0;
      for (let i = 0; i < c.max.length; i++) max = Math.max(max, c.max[i]!);
      lanes.push({
        id: "rsam",
        label: t("laneRsam"),
        range: ["0", num(max, 0)],
        height: 90,
        aria: t("laneRsamAria", { max: num(max, 0) }),
        draw: (x, _w, h) => <path d={envelopePath(c.t, c.min, c.max, x, (v) => h - 2 - (v / (max || 1)) * (h - 6))} fill="var(--c-fg-muted)" fillOpacity={0.35} stroke="var(--c-fg-muted)" strokeWidth={0.8} />,
      });
    }
  }
  return (
    <Panel
      id="sm-rate"
      title={t("rateTitle")}
      actions={
        <Select
          aria-label={t("span")}
          width="auto"
          value={String(days ?? "")}
          onChange={(e) => setDays(e.target.value ? Number(e.target.value) : null)}
          options={[{ value: "", label: t("spanFamily") }, ...RATE_SPANS.map((d) => ({ value: String(d), label: t("spanDays", { n: d }) }))]}
        />
      }
    >
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !r ? (
        <Loading label={t("loading")} />
      ) : (
        <>
          <TimePanels t0={t0} t1={t1} lanes={lanes} />
          <p className="mt-1 text-xs text-fg-muted">
            {t("rateKey")} {!rsam.sid ? t("rsamNone") : !rsam.data && !rsam.pending ? t("rsamEmpty") : ""}
            {r.alarm ? ` ${t("rateAlarmKey", { min: r.alarm.min_events, h: r.alarm.window_h, f: num(r.alarm.factor, 1) })}` : ""}
          </p>
        </>
      )}
    </Panel>
  );
}

function Members({ f, volcano }: { f: Family; volcano: string }) {
  const t = useST();
  const { rows, pager } = usePaged(f.members, f.id, 25);
  return (
    <Panel id="sm-members" title={t("membersTitle", { n: f.members.length })}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t("membersTitle", { n: f.members.length })}</caption>
          <thead className="border-b border-line text-xs text-fg-muted">
            <tr>
              <th className="px-2 py-1 text-start font-normal">{t("colTime", { zone: zoneName(displayZone()) })}</th>
              <th className="px-2 py-1 text-start font-normal">{t("colType")}</th>
              <th className="px-2 py-1 text-end font-normal">{t("colMag")}</th>
              <th className="px-2 py-1 text-end font-normal">{t("colCcMaster")}</th>
              <th className="px-2 py-1 text-end font-normal">{t("colDepth")}</th>
              <th className="px-2 py-1 text-start font-normal">{t("colStations")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/60">
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="px-2 py-1 whitespace-nowrap">
                  <Link to={`/seismic/picker?event=${encodeURIComponent(m.id)}&volcano=${encodeURIComponent(volcano)}`} title={m.id} className="tabular-nums text-link hover:underline">
                    {when(m.time)}
                  </Link>
                </td>
                <td className="px-2 py-1">{m.type}</td>
                <td className="px-2 py-1 text-end tabular-nums">{num(m.magnitude, 1)}</td>
                <td className="px-2 py-1 text-end tabular-nums">{m.id === f.master ? t("master") : num(m.cc_to_master, 3)}</td>
                <td className="px-2 py-1 text-end tabular-nums">{num(m.depth_km, 1)}</td>
                <td className="px-2 py-1 text-xs">{m.stations.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {f.members.length > 25 && <Pager {...pager} noun={t("eventsUnit")} />}
    </Panel>
  );
}

function LabelDialog({ f, onClose }: { f: Family; onClose: () => void }) {
  const t = useST();
  const notify = useNotify();
  const save = usePatchFamily();
  const [label, setLabel] = useState(f.label);
  const [note, setNote] = useState(f.note);
  return (
    <Dialog
      open
      title={t("labelFamily")}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button
            variant="primary"
            loading={save.isPending}
            disabled={label.length > 80}
            onClick={() =>
              save.mutate(
                { id: f.id, label: label.trim(), note: note.trim() },
                { onSuccess: () => { notify({ type: "success", header: t("labelSaved") }); onClose(); }, onError: (e) => notify({ type: "error", header: t("labelFailed"), content: e.message }) },
              )
            }
          >
            {t("save")}
          </Button>
        </>
      }
    >
      <div className="grid gap-[var(--d-gap-s)]">
        <Field label={t("fieldLabel")} hint={t("fieldLabelHint")}>
          <Input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field label={t("fieldNote")}>
          <Textarea rows={4} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}
