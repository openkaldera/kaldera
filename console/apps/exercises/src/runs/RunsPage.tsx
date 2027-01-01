import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Play, Siren } from "lucide-react";
import { formatDateTime, useLocale } from "@openkaldera/app-sdk";
import { useVolcanoList } from "@openkaldera/registry";
import { Alert, Badge, Button, Dialog, EmptyState, ErrorNote, ErrorState, Field, Input, linkButtonClass, Loading, PageHeader, Panel, Select, Table, Td, Th, useNow } from "@openkaldera/ui";
import { useRuns, useScenarios, useStart, useStatus, type Run, type Status } from "../api";
import { useET, type ET } from "../messages";
import { forLocale, summaryOf } from "../model";
import { Allowed, clock, span, useRights, who, type Rights } from "../shared";

export function RunsPage() {
  const t = useET();
  const rights = useRights();
  return <Allowed ok={rights.read} pending={rights.pending} title={t("appName")}>{() => <Runs rights={rights} />}</Allowed>;
}

function Runs({ rights }: { rights: Rights }) {
  const t = useET();
  const q = useRuns(true);
  const status = useStatus().data;
  const [starting, setStarting] = useState(false);
  const live = q.data?.runs.find((r) => r.status === "running");
  const past = q.data?.runs.filter((r) => r !== live) ?? [];
  const start = rights.control && (
    <Button variant="primary" disabledReason={live ? t("startBusy") : undefined} onClick={() => setStarting(true)}>
      <Play aria-hidden className="size-4" />
      {t("start")}
    </Button>
  );
  return (
    <>
      <PageHeader title={t("appName")} description={t("runsDescription")} actions={start} />
      <div className="flex flex-col gap-[var(--d-gap)]">
        {q.error && !q.data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Loading label={t("loading")} />
        ) : (
          <>
            {live && <Live run={live} />}
            {rights.control && status && <Ready status={status} />}
            {past.length > 0 ? <History runs={past} /> : !live && <EmptyState icon={Siren} title={t("noRuns")} description={t("noRunsBody")} headingLevel={2} />}
          </>
        )}
      </div>
      {starting && <StartDialog onClose={() => setStarting(false)} />}
    </>
  );
}

function Live({ run }: { run: Run }) {
  const t = useET();
  const left = (Date.parse(run.ends_at) - useNow(1000)) / 1000;
  return (
    <Panel title={run.title} actions={<Badge tone="info">{t("running")}</Badge>}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4 pt-1 text-sm">
        <p className="text-fg-muted">{[run.volcano.display_name, t("startedBy", { when: clock(run.started_at), who: who(run.started_by) }), left > 0 ? t("timeLeft", { time: span(left) }) : t("timeUp")].join(" · ")}</p>
        <Link to={`/exercises/runs/${encodeURIComponent(run.id)}`} className={linkButtonClass("primary")}>{t("open")}</Link>
      </div>
    </Panel>
  );
}

/** Whether the copy can play an exercise: signals reach its stations, and the services it reads answer. */
function Ready({ status: { feed, sources, standing_alarms: standing } }: { status: Status }) {
  const t = useET();
  const names = (of: Status["sources"]) => of.map((x) => t(`source_${x.id}`)).join(", ");
  const missing = sources.filter((x) => !x.configured);
  const failing = sources.filter((x) => x.configured && x.error);
  return (
    <div className="flex flex-col gap-2">
      <Alert type={feed.error ? "error" : feed.streams === 0 ? "warning" : "info"} header={t("feedTitle")} announce={false}>
        {feed.error ? t("feedError", { error: feed.error }) : feed.streams === 0 ? t("feedNone") : t("feedOk", { n: feed.streams, when: feed.sent_to ? clock(feed.sent_to) : "–" })}
      </Alert>
      {missing.length > 0 && <Alert type="warning" announce={false}>{t("sourcesMissing", { names: names(missing) })}</Alert>}
      {failing.length > 0 && <Alert type="warning" announce={false}>{t("sourcesFailing", { names: names(failing) })}</Alert>}
      {standing.length > 0 && <Alert type="warning" header={t("standingTitle")} announce={false}>{t("standingBody", { names: standing.join(", ") })}</Alert>}
    </div>
  );
}

function History({ runs }: { runs: Run[] }) {
  const t = useET();
  return (
    <Panel title={t("history")}>
      <Table label={t("history")}>
        <thead><tr><Th>{t("colTitle")}</Th><Th>{t("colWhen")}</Th><Th>{t("colVolcano")}</Th><Th>{t("colScenario")}</Th><Th align="right">{t("colLength")}</Th><Th align="right">{t("colResult")}</Th></tr></thead>
        <tbody>
          {runs.map((r) => {
            const sum = summaryOf(r);
            return (
              <tr key={r.id}>
                <Td><Link to={`/exercises/runs/${encodeURIComponent(r.id)}`} className="font-medium text-link hover:underline">{r.title}</Link></Td>
                <Td>{formatDateTime(r.started_at)}</Td>
                <Td>{r.volcano.display_name}</Td>
                <Td>{r.scenario?.title}</Td>
                <Td align="right">{r.ended_at && span((Date.parse(r.ended_at) - Date.parse(r.started_at)) / 1000)}</Td>
                <Td align="right">{sum.decisions > 0 ? t("ofTotal", { n: sum.inTime, total: sum.decisions }) : "–"}</Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </Panel>
  );
}

export const factsText = (t: ET, x: { duration_min: number; steps: unknown[]; expectations: unknown[] }) => t("scenarioFacts", { minutes: x.duration_min, steps: x.steps.length, expected: x.expectations.length });

function StartDialog({ onClose }: { onClose: () => void }) {
  const t = useET();
  const navigate = useNavigate();
  const scenarios = useScenarios(true);
  const { volcanoes } = useVolcanoList();
  const list = forLocale(scenarios.data?.scenarios ?? [], useLocale());
  const start = useStart();
  const [title, setTitle] = useState(() => t("titleDefault", { date: formatDateTime(Date.now(), { day: "numeric", month: "long", year: "numeric" }) }));
  const [scenarioId, setScenario] = useState("");
  const [volcanoId, setVolcano] = useState("");
  const scenario = list.find((x) => x.id === scenarioId);
  const volcano = volcanoId || volcanoes?.[0]?.id || "";
  const ready = scenario && volcano && title.trim();
  return (
    <Dialog
      open title={t("startTitle")} description={t("startBody")} onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" loading={start.isPending} disabled={!ready} onClick={() => scenario && start.mutate({ title: title.trim(), scenario_id: scenario.id, volcano }, { onSuccess: (r) => navigate(`/exercises/runs/${encodeURIComponent(r.id)}`) })}>{t("startNow")}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t("scenario")}>
          <Select value={scenarioId} onChange={(e) => setScenario(e.target.value)} options={[{ value: "", label: t("pickScenario") }, ...list.map((x) => ({ value: x.id, label: x.title }))]} />
        </Field>
        {scenario && (
          <div className="flex flex-col gap-1 text-sm">
            <p className="text-fg">{factsText(t, scenario)}</p>
            <p className="whitespace-pre-line text-fg-muted">{scenario.description}</p>
          </div>
        )}
        <Field label={t("volcano")}>
          <Select value={volcano} onChange={(e) => setVolcano(e.target.value)} options={(volcanoes ?? []).map((v) => ({ value: v.id, label: v.name }))} />
        </Field>
        <Field label={t("title")} hint={t("titleHint")}>
          <Input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <ErrorNote error={scenarios.error ?? start.error} />
      </div>
    </Dialog>
  );
}


