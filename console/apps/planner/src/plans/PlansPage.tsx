import { clsx } from "clsx";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Compass, Plus } from "lucide-react";
import { useCurrentApp } from "@openkaldera/app-sdk";
import { Button, EmptyState, ErrorState, Flashbar, ListFilter, Loading, Pager, shortList, textMatches, usePaged } from "@openkaldera/ui";
import { usePlans } from "../api/client";
import type { Plan } from "../api/schemas";
import { PLAN_STATUSES, type PlanStatus } from "../model/domain";
import { awaitingReview, planCompletion, planHealth, riskScore, slipDays } from "../model/plans";
import { AvatarStack, Meter } from "../shared/bits";
import { PlannerPage } from "../shared/Frame";
import { StateFilter } from "../shared/StateFilter";
import { fmt, usePT } from "../shared/text";
import { useMe, usePermissionsFor, useToday } from "../shared/usePlanner";
import { NewPlanDialog } from "./PlanForms";
import { PlanTabs } from "./PlanTabs";
import { PlanStatusBadge } from "./status";

export function PlansPage() {
  const t = usePT();
  const q = usePlans();
  const perms = usePermissionsFor();
  // ?new=1 (from the command palette) opens the new-plan dialog, ?template= with a template chosen.
  const [search, setSearch] = useSearchParams();
  const [creating, setCreating] = useState(() => search.get("new") === "1" || search.has("template"));
  const [fromTemplate] = useState(() => search.get("template") ?? "");
  return (
    <PlannerPage
      title={t("plansTitle")}
      description={t("plansDescription")}
      toolbar={<PlanTabs />}
      actions={
        <Button size="sm" variant="primary" onClick={() => setCreating(true)} disabled={!perms.can("planner.plans.create")} disabledReason={perms.reason("planner.plans.create")}>
          <Plus aria-hidden className="size-4" />
          {t("newPlan")}
        </Button>
      }
    >
      {q.isPending ? <Loading /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data.length === 0 ? <EmptyState headingLevel={2} icon={Compass} title={t("noPlansTitle")} description={t("noPlansBody")} /> : <Plans plans={q.data} />}
      {creating && (
        <NewPlanDialog
          initialTemplate={fromTemplate}
          onClose={() => {
            setCreating(false);
            if (search.has("new") || search.has("template")) {
              const p = new URLSearchParams(search);
              p.delete("new");
              p.delete("template");
              setSearch(p, { replace: true });
            }
          }}
        />
      )}
    </PlannerPage>
  );
}

/** What is happening first, what is over last. */
const ORDER: PlanStatus[] = ["in_progress", "proposed", "approved", "draft", "done", "cancelled"];

function Plans({ plans }: { plans: Plan[] }) {
  const t = usePT();
  const me = useMe();
  const todayDay = useToday();
  const perms = usePermissionsFor();
  const base = useCurrentApp()?.basePath ?? "/planner";
  const [params, setParams] = useSearchParams();
  const status = PLAN_STATUSES.find((s) => s === params.get("status")) ?? null;
  const awaiting = awaitingReview(plans, me);
  const shown = [...plans.filter((p) => (status ? p.status === status : p.status !== "cancelled"))].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.start.localeCompare(b.start));

  const [query, setQuery] = useState("");
  const found = shown.filter((p) => textMatches(query, `${p.title} ${t(`planKind_${p.kind}`)} ${p.stations.join(" ")}`));
  const { rows, pager } = usePaged(found, `${status ?? ""}|${query}`);

  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {perms.can("planner.plans.approve") && awaiting.length > 0 && (
        <Flashbar tone="warn" title={t("awaitingReview", { count: awaiting.length })}>
          {awaiting.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ", "}
              <Link to={`${base}/plans/${encodeURIComponent(p.id)}`} className="text-link hover:underline">{p.title}</Link>
            </span>
          ))}
        </Flashbar>
      )}
      <section aria-label={t("plansList")} className="rounded-xl bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-2">
          <StateFilter
            label={t("planPipeline")}
            items={PLAN_STATUSES.map((s) => ({ id: s, label: t(`planStatus_${s}`), count: plans.filter((p) => p.status === s).length }))}
            value={status}
            onChange={(s) =>
              setParams((p) => {
                const next = new URLSearchParams(p);
                if (s) next.set("status", s);
                else next.delete("status");
                return next;
              }, { replace: true })
            }
          />
          <ListFilter count={shown.length} value={query} onChange={setQuery} className="me-2" />
        </div>
        {found.length === 0 ? (
          query ? <EmptyState headingLevel={2} title={t("noMatchTitle")} description={t("noPlanMatch")} /> : <EmptyState headingLevel={2} title={t("noPlansInStatus")} description={t("noPlansInStatusBody")} />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((p) => (
              <PlanRow key={p.id} plan={p} todayDay={todayDay} />
            ))}
          </ul>
        )}
        {found.length > 25 && <Pager {...pager} noun={t("plansTitle").toLowerCase()} />}
      </section>
    </div>
  );
}

function PlanRow({ plan: p, todayDay }: { plan: Plan; todayDay: string }) {
  const t = usePT();
  const base = useCurrentApp()?.basePath ?? "/planner";
  const h = planHealth(p, todayDay);
  const slip = slipDays(p);
  const high = p.risks.filter((r) => r.status === "open" && riskScore(r) >= 10).length;
  return (
    <li className="@container">
      <Link
        data-compact
        to={`${base}/plans/${encodeURIComponent(p.id)}`}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1.5 px-4 py-3 text-sm hover:bg-surface-2/60 @4xl:grid-cols-[minmax(0,1fr)_6.5rem_9.5rem_11rem_9.5rem_5.5rem]"
      >
        <span className="min-w-0">
          <span className="block truncate font-medium text-fg">{p.title}</span>
          <span className="block truncate text-xs text-fg-muted">{[t(`planKind_${p.kind}`), shortList(p.stations, 4)].filter(Boolean).join(" · ")}</span>
        </span>
        <span><PlanStatusBadge status={p.status} /></span>
        <span className="tabular-nums text-fg-muted">
          {t("dateRange", { from: fmt.day(p.start), to: fmt.day(p.end) })}
          {slip !== 0 && <span className={clsx("block text-xs", slip > 0 ? "font-medium text-warn" : "text-ok")}>{slip > 0 ? t("slip", { days: slip }) : t("slipEarly", { days: -slip })}</span>}
        </span>
        <span className="flex items-center gap-2 @max-4xl:min-w-28">
          {p.progress.tasks > 0 && <Meter value={planCompletion(p)} tone={h === "late" ? "bad" : h === "at_risk" ? "warn" : "ok"} label={t("planProgress", { done: p.progress.done, total: p.progress.tasks })} />}
          <span className="shrink-0 text-xs tabular-nums text-fg-muted">{t("tasksDoneShort", { done: p.progress.done, total: p.progress.tasks })}</span>
        </span>
        <span className="flex flex-wrap gap-x-3 text-xs">
          {h !== "none" && <span className={h === "late" ? "font-medium text-bad" : h === "at_risk" ? "font-medium text-warn" : "text-fg-muted"}>{t(`health_${h}`)}</span>}
          {p.progress.overdue > 0 && <span className="font-medium text-bad">{t("overdueTasks", { count: p.progress.overdue })}</span>}
          {high > 0 && <span className="font-medium text-bad">{t("highRisks", { count: high })}</span>}
        </span>
        <span className="justify-self-end @4xl:justify-self-start"><AvatarStack emails={p.team.map((m) => m.email)} max={3} size="xs" /></span>
      </Link>
    </li>
  );
}
