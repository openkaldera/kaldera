import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Check, Play, Plus, X } from "lucide-react";
import { useNotify } from "@openkaldera/app-sdk";
import { Badge, Button, Checkbox, Drawer, EmptyState, ErrorState, Field, Input, Loading, SegmentedControl, Select, Table, Td, Textarea, Th } from "@openkaldera/ui";
import { useWidth } from "../chartKit";
import { CALIBRATE, SETTINGS_UPDATE, useCalibration, useCalibrations, useHypocenters, useReview, useRunCalibration, type Calibration, type Volcano } from "./api";
import { AslPage, num, Panel, useAslPermissions, when } from "./frame";
import { useAT } from "./messages";

const DAYS = ["7", "30", "90"] as const;
type Days = (typeof DAYS)[number];
const STATUS_TONE = { queued: "neutral", running: "info", done: "ok", failed: "bad" } as const;
const REVIEW_TONE = { pending: "warn", accepted: "ok", rejected: "neutral" } as const;

const stateOf = (c: Calibration) => (c.status === "done" ? ({ key: `review_${c.review}`, tone: REVIEW_TONE[c.review] } as const) : ({ key: `status_${c.status}`, tone: STATUS_TONE[c.status] } as const));

export function CalibrationPage() {
  const t = useAT();
  return (
    <AslPage title={t("calTitle")} description={t("calDescription")}>
      {(v) => <Calibrations key={v.id} volcano={v} />}
    </AslPage>
  );
}

function Calibrations({ volcano }: { volcano: Volcano }) {
  const t = useAT();
  const perms = useAslPermissions();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const list = useCalibrations(volcano.id);
  const chosen = params.get("cal") ?? list.data?.[0]?.id ?? null;
  const choose = (id: string) => {
    const p = new URLSearchParams(params);
    p.set("cal", id);
    setParams(p, { replace: true });
  };
  const add = (
    <Button disabled={!perms.can(CALIBRATE)} disabledReason={perms.reason(CALIBRATE)} onClick={() => setAdding(true)}>
      <Plus aria-hidden className="size-4" />
      {t("calNewTitle")}
    </Button>
  );
  const shown = list.data?.some((c) => c.id === chosen);
  return (
    <div className="grid gap-[var(--d-gap)]">
      {list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <Loading label={t("loading")} />
      ) : list.data.length === 0 ? (
        <EmptyState title={t("calNone")} description={t("calNewBody")} headingLevel={2} action={add} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-[var(--d-gap-s)]">
          <Select
            aria-label={t("calListTitle")}
            width="auto"
            value={shown ? chosen! : ""}
            onChange={(e) => choose(e.target.value)}
            options={[...(shown ? [] : [{ value: "", label: "—" }]), ...list.data.map((c) => ({ value: c.id, label: t("calOption", { at: when(c.created_at), n: c.events, state: t(stateOf(c).key) }) }))]}
          />
          {add}
        </div>
      )}
      {chosen && <Review id={chosen} volcano={volcano} />}
      {adding && <NewCalibration volcano={volcano} onQueued={choose} onClose={() => setAdding(false)} />}
    </div>
  );
}

function NewCalibration({ volcano, onQueued, onClose }: { volcano: Volcano; onQueued: (id: string) => void; onClose: () => void }) {
  const t = useAT();
  const notify = useNotify();
  const perms = useAslPermissions();
  const [days, setDays] = useState<Days>("30");
  const [now] = useState(() => Math.floor(Date.now() / 60_000) * 60_000);
  const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
  const hypo = useHypocenters(volcano.id, iso(now - Number(days) * 86400_000), iso(now));
  const rows = useMemo(() => [...(hypo.data ?? [])].sort((a, b) => b.time.localeCompare(a.time)), [hypo.data]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [p, setP] = useState({ lapse_factor: "2", min_lapse_s: "10", window_s: "5" });
  const run = useRunCalibration();
  const can = perms.can(CALIBRATE);
  const values = { lapse_factor: Number(p.lapse_factor), min_lapse_s: Number(p.min_lapse_s), window_s: Number(p.window_s) };
  const bad = {
    lapse_factor: !(values.lapse_factor >= 1.5 && values.lapse_factor <= 10),
    min_lapse_s: !(values.min_lapse_s >= 0 && values.min_lapse_s <= 120),
    window_s: !(values.window_s >= 1 && values.window_s <= 60),
  };
  const ready = can && picked.size >= 2 && picked.size <= 200 && !bad.lapse_factor && !bad.min_lapse_s && !bad.window_s;
  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  };
  const submit = () =>
    run.mutate(
      { volcano: volcano.id, events: [...picked], ...values },
      {
        onSuccess: (c) => {
          notify({ type: "success", header: t("calQueued") });
          onQueued(c.id);
          onClose();
        },
      },
    );
  const reason = !can ? perms.reason(CALIBRATE) : picked.size < 2 ? t("calPickTwo") : undefined;
  return (
    <Drawer
      open
      title={t("calNewTitle")}
      description={t("calNewBody")}
      onClose={onClose}
      footer={
        <Button variant="primary" disabled={!ready || run.isPending} disabledReason={reason} loading={run.isPending} onClick={submit}>
          {!run.isPending && <Play aria-hidden className="size-4" />}
          {t("calRun")}
        </Button>
      }
    >
      <div className="p-5">
        <SegmentedControl<Days> className="mb-[var(--d-gap)]" label={t("calSpan")} value={days} onChange={setDays} options={DAYS.map((d) => ({ value: d, label: t("lastDays", { n: d }) }))} />
        {hypo.error ? (
          <ErrorState error={hypo.error} onRetry={() => hypo.refetch()} />
        ) : !hypo.data ? (
          <Loading label={t("loading")} />
        ) : rows.length === 0 ? (
          <p className="text-sm text-fg-muted">{t("calNoEvents")}</p>
        ) : (
          <>
            <div className="mb-1 flex items-center justify-between text-xs text-fg-muted">
              <span role="status">{t("calPicked", { n: picked.size, total: rows.length })}</span>
              <span className="flex gap-2">
                <button type="button" className="text-link hover:underline" onClick={() => setPicked(new Set(rows.slice(0, 200).map((r) => r.id)))}>
                  {t("pickAll")}
                </button>
                <button type="button" className="text-link hover:underline" onClick={() => setPicked(new Set())}>
                  {t("pickNone")}
                </button>
              </span>
            </div>
            <ul aria-label={t("calEventList")} className="max-h-[50dvh] overflow-y-auto rounded-lg bg-surface-2">
              {rows.map((r) => (
                <li key={r.id} className="border-b border-line px-2 py-1 text-sm last:border-b-0">
                  <Checkbox checked={picked.has(r.id)} onChange={(on) => toggle(r.id, on)}>
                    <span className="tabular-nums">{when(r.time)}</span>
                    <span className="ms-2 text-fg-muted">{t("eventDetail", { type: r.type, mag: num(r.magnitude, 1), depth: num(r.depth_km, 1) })}</span>
                  </Checkbox>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="mt-[var(--d-gap)] grid grid-cols-3 gap-[var(--d-gap)]">
          {(["lapse_factor", "min_lapse_s", "window_s"] as const).map((k) => (
            <Field key={k} label={t(`param_${k}`)} hint={t(`paramHint_${k}`)} error={bad[k] ? t(`paramBad_${k}`) : null}>
              <Input type="number" step="any" value={p[k]} invalid={bad[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} />
            </Field>
          ))}
        </div>
        {run.error != null && <ErrorState error={run.error} />}
      </div>
    </Drawer>
  );
}

function Review({ id, volcano }: { id: string; volcano: Volcano }) {
  const t = useAT();
  const q = useCalibration(id);
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  const c = q.data;
  const state = stateOf(c);
  const meta = [
    t("calMeta", { by: c.created_by || "—", at: when(c.created_at), n: c.events, lapse: num(c.params.lapse_factor ?? null, 1), min: num(c.params.min_lapse_s ?? null), window: num(c.params.window_s ?? null) }),
    c.status === "done" && c.review !== "pending" && t("calReviewed", { decision: t(`review_${c.review}`), by: c.reviewed_by || "—", at: when(c.reviewed_at) }),
    c.note,
  ].filter(Boolean);
  const done = c.status === "done";
  const pending = done && c.review === "pending";
  const events = done && c.per_event.length > 0 && <PerEvent cal={c} />;
  return (
    <>
      <div className={pending || events ? "grid gap-[var(--d-gap)] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "grid"}>
        <Panel id="cal-review" title={t("factorChart")} note={meta.join(" · ")} actions={<Badge tone={state.tone}>{t(state.key)}</Badge>}>
          {c.status === "failed" ? <EmptyState title={t("calFailed")} description={c.error} headingLevel={3} /> : !done ? <Loading label={t("calRunning")} /> : <FactorChart cal={c} current={volcano.settings.site_factors} />}
        </Panel>
        {pending ? <Decide cal={c} /> : events}
      </div>
      {pending && events}
    </>
  );
}

/** Whether the station's factor in force has changed since the calibration ran. */
const moved = (cal: Calibration, current: Record<string, number>, st: string) => Math.abs((current[st] ?? cal.previous[st] ?? 1) - (cal.previous[st] ?? 1)) > 1e-6;

/** Each station's new factor with its scatter, against the factor in force when it ran and the one in force now, on a log axis. */
function FactorChart({ cal, current }: { cal: Calibration; current: Record<string, number> }) {
  const t = useAT();
  const rows = Object.entries(cal.factors).sort(([a], [b]) => a.localeCompare(b));
  const all = rows.flatMap(([st, f]) => [f.factor * 10 ** f.scatter_log10, f.factor / 10 ** f.scatter_log10, cal.previous[st] ?? 1, current[st] ?? 1]);
  const lo = Math.log10(Math.min(0.5, ...all)) - 0.05;
  const hi = Math.log10(Math.max(2, ...all)) + 0.05;
  const [ref, measured] = useWidth<HTMLDivElement>();
  const W = measured || 520;
  const L = 84;
  const R = 56;
  const rowH = Math.max(24, Math.min(36, 260 / Math.max(1, rows.length)));
  const H = rows.length * rowH;
  const changed = rows.some(([st]) => moved(cal, current, st));
  const x = (v: number) => L + ((Math.log10(v) - lo) / (hi - lo)) * (W - L - R);
  const ticks = [0.25, 0.5, 1, 2, 4, 8].filter((v) => Math.log10(v) >= lo && Math.log10(v) <= hi);
  const summary = rows.map(([st, f]) => t("factorRow", { station: st, factor: num(f.factor, 2), previous: num(cal.previous[st] ?? 1, 2) })).join("; ");
  return (
    <figure className="m-0">
      <div ref={ref} role="group" tabIndex={0} aria-label={t("factorChart")} className="max-h-[60dvh] overflow-y-auto">
        <svg role="img" aria-label={`${t("factorChart")}. ${summary}`} width={W} height={H} className="block max-w-full">
          {ticks.map((v) => (
            <line key={v} x1={x(v)} x2={x(v)} y1={0} y2={H} stroke={v === 1 ? "var(--c-fg-muted)" : "var(--c-line)"} />
          ))}
          {rows.map(([st, f], i) => {
            const y = i * rowH + rowH / 2;
            const s = 10 ** f.scatter_log10;
            const prev = cal.previous[st] ?? 1;
            return (
              <g key={st}>
                <text x={L - 6} y={y + 4} textAnchor="end" fontSize={12} fill="var(--c-fg)">
                  {st}
                </text>
                <line x1={x(prev)} x2={x(f.factor)} y1={y} y2={y} stroke="var(--c-fg-subtle)" strokeDasharray="2 2" />
                <rect x={x(f.factor / s)} y={y - 4} width={Math.max(1, x(f.factor * s) - x(f.factor / s))} height={8} rx={2} fill="var(--c-accent)" fillOpacity={0.25} />
                <circle cx={x(prev)} cy={y} r={4.5} fill="var(--c-surface)" stroke="var(--c-fg-muted)" strokeWidth={1.5} />
                {moved(cal, current, st) && <path d={`M${x(current[st]!) - 4},${y - 4} l8,8 m0,-8 l-8,8`} stroke="var(--c-warn)" strokeWidth={1.5} />}
                <circle cx={x(f.factor)} cy={y} r={5} fill="var(--c-accent)" />
                <text x={W - 4} y={y + 4} textAnchor="end" fontSize={12} fontWeight={600} fill="var(--c-fg)" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {num(f.factor, 2)}
                </text>
              </g>
            );
          })}
        </svg>
        <svg aria-hidden width={W} height={20} className="sticky bottom-0 block max-w-full bg-surface">
          {ticks.map((v) => (
            <text key={v} x={x(v)} y={15} textAnchor="middle" fontSize={12} fill="var(--c-fg-muted)">{v}</text>
          ))}
        </svg>
      </div>
      <ul className="mt-[var(--d-gap-s)] flex flex-wrap gap-x-[var(--d-gap-l)] gap-y-1 text-xs text-fg-muted">
        <li className="flex items-center gap-1.5">
          <svg aria-hidden width={12} height={12}>
            <circle cx={6} cy={6} r={5} fill="var(--c-accent)" />
          </svg>
          {t("legendNew")}
        </li>
        <li className="flex items-center gap-1.5">
          <svg aria-hidden width={12} height={12}>
            <circle cx={6} cy={6} r={4.5} fill="var(--c-surface)" stroke="var(--c-fg-muted)" strokeWidth={1.5} />
          </svg>
          {t("legendPrevious")}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2 w-5 rounded-sm bg-accent/25" />
          {t("legendScatter")}
        </li>
        {changed && (
          <li className="flex items-center gap-1.5">
            <svg aria-hidden width={12} height={12}>
              <path d="M2,2 l8,8 m0,-8 l-8,8" stroke="var(--c-warn)" strokeWidth={1.5} />
            </svg>
            {t("legendCurrent")}
          </li>
        )}
      </ul>
    </figure>
  );
}

function PerEvent({ cal }: { cal: Calibration }) {
  const t = useAT();
  return (
    <Panel id="cal-events" title={t("perEventTitle", { used: cal.per_event.filter((e) => e.used).length, n: cal.per_event.length })}>
      <div role="group" tabIndex={0} aria-label={t("calEventList")} className="max-h-80 overflow-auto">
        <Table label={t("calEventList")}>
          <thead>
            <tr>
              <Th>{t("colEvent")}</Th>
              <Th align="right">{t("colMagnitude")}</Th>
              <Th align="right">{t("colLapse")}</Th>
              <Th align="right">{t("colStations")}</Th>
              <Th>{t("colUsed")}</Th>
            </tr>
          </thead>
          <tbody>
            {cal.per_event.map((e) => (
              <tr key={e.id}>
                <Td>{e.time ? when(e.time) : e.id}</Td>
                <Td align="right">{num(e.magnitude, 1)}</Td>
                <Td align="right">{num(e.lapse_s, 1)}</Td>
                <Td align="right">{Object.keys(e.amplitudes).length}</Td>
                <Td className={e.used ? "text-fg-muted" : undefined}>{e.used ? t("used") : t("notUsed", { reason: e.reason })}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Panel>
  );
}

function Decide({ cal }: { cal: Calibration }) {
  const t = useAT();
  const notify = useNotify();
  const perms = useAslPermissions();
  const review = useReview();
  const [note, setNote] = useState("");
  const canReview = perms.can(CALIBRATE);
  const canAccept = canReview && perms.can(SETTINGS_UPDATE);
  const go = (decision: "accepted" | "rejected") =>
    review.mutate({ cal, decision, note }, { onSuccess: () => notify({ type: "success", header: t(decision === "accepted" ? "calAccepted" : "calRejected") }) });
  return (
    <Panel id="cal-decide" title={t("calReviewTitle")}>
      <div className="grid gap-[var(--d-gap)]">
        <p className="text-sm text-fg-muted">{t("decideBody")}</p>
        <Field label={t("note")}>
          <Textarea value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!canAccept || review.isPending} disabledReason={canReview ? perms.reason(SETTINGS_UPDATE) : perms.reason(CALIBRATE)} loading={review.isPending && review.variables?.decision === "accepted"} onClick={() => go("accepted")}>
            <Check aria-hidden className="size-4" />
            {t("accept")}
          </Button>
          <Button disabled={!canReview || review.isPending} disabledReason={perms.reason(CALIBRATE)} loading={review.isPending && review.variables?.decision === "rejected"} onClick={() => go("rejected")}>
            <X aria-hidden className="size-4" />
            {t("reject")}
          </Button>
        </div>
        {review.error != null && <ErrorState error={review.error} />}
      </div>
    </Panel>
  );
}
