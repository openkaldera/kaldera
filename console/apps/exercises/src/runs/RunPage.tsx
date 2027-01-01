import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Download, Printer, Square, Trash2 } from "lucide-react";
import { formatDateTime, useNotify } from "@openkaldera/app-sdk";
import { Alert, Badge, Button, ConfirmDialog, download, ErrorState, Loading, PageHeader, toCsv, useNow } from "@openkaldera/ui";
import { useRemoveRun, useRun, useStop, type Run } from "../api";
import { useET } from "../messages";
import { csvRows, summaryOf } from "../model";
import { Allowed, clock, span, useRights, who, type Rights } from "../shared";
import { Debrief, Messages, Notes } from "./Words";
import { Decisions } from "./Decisions";
import { Signs } from "./Signs";
import "./print.css";

export function RunPage() {
  const t = useET();
  const { id = "" } = useParams();
  const rights = useRights();
  return <Allowed ok={rights.read} pending={rights.pending} title={t("exercise")}>{() => <Loaded key={id} id={id} rights={rights} />}</Allowed>;
}

function Loaded({ id, rights }: { id: string; rights: Rights }) {
  const t = useET();
  const q = useRun(id);
  if (q.data) return <Page r={q.data} rights={rights} />;
  return (
    <>
      <PageHeader title={t("exercise")} />
      {q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Loading label={t("loading")} />}
    </>
  );
}

function Page({ r, rights }: { r: Run; rights: Rights }) {
  const t = useET();
  const live = r.status === "running";
  const left = (Date.parse(r.ends_at) - useNow(live ? 1000 : 60_000)) / 1000;
  const facts = [
    r.volcano.display_name,
    r.scenario && r.scenario.title,
    t("startedBy", { when: formatDateTime(r.started_at), who: who(r.started_by) }),
    r.ended_at && (r.ended_by ? t("endedBy", { when: clock(r.ended_at), who: who(r.ended_by) }) : t("endedUp", { when: clock(r.ended_at) })),
  ].filter(Boolean);
  return (
    <div id="exercise-report">
      <PageHeader
        title={r.title}
        meta={
          <>
            <Badge tone={live ? "info" : "neutral"}>{live ? t("running") : t("ended")}</Badge>
            {live && <strong className="tabular-nums text-fg">{left > 0 ? t("timeLeft", { time: span(left) }) : t("timeUp")}</strong>}
            <span>{facts.join(" · ")}</span>
          </>
        }
        actions={<Actions r={r} control={rights.control} />}
      />
      <div className="flex flex-col gap-[var(--d-gap)]">
        {r.problems.length > 0 && <Alert type="warning" announce={false}>{t("problems", { list: r.problems.join("; ") })}</Alert>}
        {live && !rights.control && (
          <Alert type="info" announce={false}>
            {t("workHint")}
            <span className="mt-1 flex flex-wrap gap-x-4">
              <Link to="/alarms" className="text-link hover:underline">{t("openAlarms")}</Link>
              <Link to="/eruption" className="text-link hover:underline">{t("openEruption")}</Link>
              <Link to="/obslog" className="text-link hover:underline">{t("openObslog")}</Link>
            </span>
          </Alert>
        )}
        {!live && <Totals r={r} />}
        {r.scenario && <Signs r={r} control={rights.control} />}
        {r.scenario && <Decisions r={r} control={rights.control} />}
        {!live && <Debrief r={r} control={rights.control} />}
        <div className="grid items-start gap-[var(--d-gap)] lg:grid-cols-2">
          <Messages r={r} control={rights.control} />
          <Notes r={r} write={rights.note} />
        </div>
      </div>
    </div>
  );
}

function Actions({ r, control }: { r: Run; control: boolean }) {
  const t = useET();
  const notify = useNotify();
  const navigate = useNavigate();
  const stop = useStop(r.id);
  const remove = useRemoveRun();
  const [asking, setAsking] = useState(false);
  const live = r.status === "running";
  return (
    <div className="no-print flex flex-wrap gap-2">
      {!live && <Button onClick={() => window.print()}><Printer aria-hidden className="size-4" />{t("print")}</Button>}
      {!live && <Button onClick={() => download(`exercise-${r.started_at.slice(0, 10)}-${r.id}.csv`, toCsv(csvRows(r)), "text/csv")}><Download aria-hidden className="size-4" />{t("csv")}</Button>}
      {control && live && <Button variant="destructive" onClick={() => setAsking(true)}><Square aria-hidden className="size-4" />{t("stop")}</Button>}
      {control && !live && <Button variant="ghost" onClick={() => setAsking(true)}><Trash2 aria-hidden className="size-4" />{t("remove")}</Button>}
      {asking && (live ? (
        <ConfirmDialog open title={t("stopTitle")} description={t("stopBody")} confirmLabel={t("stop")} busy={stop.isPending} error={stop.error} onCancel={() => setAsking(false)} onConfirm={() => stop.mutate(undefined, { onSuccess: () => setAsking(false) })} />
      ) : (
        <ConfirmDialog
          open title={t("removeTitle")} description={t("removeBody")} confirmLabel={t("remove")} busy={remove.isPending} error={remove.error} onCancel={() => setAsking(false)}
          onConfirm={() => remove.mutate(r.id, { onSuccess: () => { notify({ type: "success", header: t("removed") }); navigate("/exercises"); } })}
        />
      ))}
    </div>
  );
}

function Totals({ r }: { r: Run }) {
  const t = useET();
  const x = summaryOf(r);
  const tile = (label: string, value: ReactNode) => (
    <div className="min-w-0 flex-1 basis-40 rounded-xl bg-surface px-4 py-3">
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd className="type-title mt-0.5 text-fg">{value}</dd>
    </div>
  );
  return (
    <dl aria-label={t("reportHeading")} className="flex flex-wrap gap-[var(--d-gap)]">
      {tile(t("sumNoticed"), x.signs ? t("ofTotal", { n: x.noticed, total: x.signs }) : t("none"))}
      {tile(t("sumTypical"), x.typical === null ? "–" : span(x.typical))}
      {tile(t("sumDecisions"), x.decisions ? t("ofTotal", { n: x.inTime, total: x.decisions }) : t("none"))}
      {tile(t("sumMissed"), x.missed)}
    </dl>
  );
}


