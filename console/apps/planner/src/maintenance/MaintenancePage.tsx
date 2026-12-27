import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { CalendarPlus, CircleCheck, ClipboardList, Grid3x3, Plus, Wrench } from "lucide-react";
import { useAppNavigate, useCurrentApp, useNotify } from "@openkaldera/app-sdk";
import { Button, buttonClass, Container, EmptyState, ErrorState, errorSummary, IconButton, ListFilter, Loading, Pager, SegmentedControl, Select, textMatches, usePaged } from "@openkaldera/ui";
import { useScheduleTask, useSchedules } from "../api/client";
import type { Schedule } from "../api/schemas";
import { MAINTENANCE_STATES, type MaintenanceState } from "../model/domain";
import { complianceRate, STATE_RANK, worstState } from "../model/maintenance";
import { addDays } from "../model/dates";
import { Avatar } from "../shared/bits";
import { PlannerPage } from "../shared/Frame";
import { placeKey, useInfrastructure } from "../shared/infrastructure";
import { StateFilter } from "../shared/StateFilter";
import { TaskLink, useTaskActions } from "../shared/taskActions";
import { dueText, fmt, usePT } from "../shared/text";
import { useParam } from "../shared/useParam";
import { usePermissionsFor, useToday } from "../shared/usePlanner";
import { ComplianceHeat } from "./ComplianceHeat";
import { MarkDoneDialog, ScheduleDialog } from "./MaintenanceDialogs";
import { STATE_TONE } from "./state";

export function MaintenancePage() {
  const t = usePT();
  const q = useSchedules();
  const perms = usePermissionsFor();
  const [view, setView] = useParam("view");
  const [creating, setCreating] = useState(false);
  return (
    <PlannerPage
      title={t("maintenanceTitle")}
      description={t("maintenanceDescription")}
      toolbar={
        <SegmentedControl
          label={t("maintenanceView")}
          value={view === "record" ? "record" : "schedules"}
          onChange={(v) => setView(v === "record" ? v : "")}
          options={[
            { value: "schedules", label: t("viewSchedules"), icon: ClipboardList },
            { value: "record", label: t("viewCompliance"), icon: Grid3x3 },
          ]}
        />
      }
      actions={
        <Button size="sm" variant="primary" onClick={() => setCreating(true)} disabled={!perms.can("planner.maintenance.update")} disabledReason={perms.reason("planner.maintenance.update")}>
          <Plus aria-hidden className="size-4" />
          {t("newSchedule")}
        </Button>
      }
    >
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState headingLevel={2} icon={Wrench} title={t("noSchedulesTitle")} description={t("noSchedulesBody")} />
      ) : view === "record" ? (
        <OnTimeRecord schedules={q.data} />
      ) : (
        <Schedules schedules={q.data} />
      )}
      {creating && <ScheduleDialog onClose={() => setCreating(false)} />}
    </PlannerPage>
  );
}

const STATE_ORDER = [...MAINTENANCE_STATES].sort((a, b) => STATE_RANK[a] - STATE_RANK[b]);
const byUrgency = (a: Schedule, b: Schedule) => STATE_RANK[a.state] - STATE_RANK[b.state] || (a.next_due ?? "").localeCompare(b.next_due ?? "");

function Schedules({ schedules }: { schedules: Schedule[] }) {
  const t = usePT();
  const todayDay = useToday();
  const infra = useInfrastructure();
  const [params, setParams] = useSearchParams();
  const station = params.get("station") ?? "";
  const state = MAINTENANCE_STATES.find((s) => s === params.get("state")) ?? null;
  const [query, setQuery] = useState("");
  const narrow = (next: { station?: string; state?: string }) =>
    setParams(
      (p) => {
        const out = new URLSearchParams(p);
        for (const [k, v] of Object.entries(next)) if (v) out.set(k, v);
        else out.delete(k);
        return out;
      },
      { replace: true },
    );
  const places = useMemo(() => {
    const m = new Map<string, MaintenanceState[]>();
    for (const s of schedules) m.set(placeKey(s), [...(m.get(placeKey(s)) ?? []), s.state]);
    return [...m]
      .map(([key, states]) => ({ key, worst: worstState(states)!, label: infra.place(key).label }))
      .sort((a, b) => STATE_RANK[a.worst] - STATE_RANK[b.worst] || a.label.localeCompare(b.label));
  }, [schedules, infra]);
  const shown = useMemo(
    () => schedules.filter((s) => (!station || placeKey(s) === station) && (!state || s.state === state) && textMatches(query, `${s.title} ${infra.place(placeKey(s)).label}`)).sort(byUrgency),
    [schedules, station, state, query, infra],
  );
  const { rows, pager } = usePaged(shown, `${station}|${state ?? ""}|${query}`);
  return (
    <section aria-label={t("schedulesTitle")} className="rounded-xl bg-surface">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2 py-2">
        <StateFilter
          label={t("maintenanceSummary")}
          items={STATE_ORDER.map((s) => ({ id: s, label: t(`mstate_${s}`), count: schedules.filter((x) => x.state === s).length, tone: STATE_TONE[s] }))}
          value={state}
          onChange={(s) => narrow({ state: s ?? "" })}
        />
        <div className="ms-auto flex flex-wrap items-center gap-2 pe-2">
          {(station || state) && <Button size="sm" variant="ghost" onClick={() => narrow({ station: "", state: "" })}>{t("clearFilters")}</Button>}
          <ListFilter count={schedules.length} value={query} onChange={setQuery} />
          <Select
            width="auto"
            className="max-w-64"
            aria-label={t("stationGrid")}
            value={station}
            onChange={(e) => narrow({ station: e.target.value })}
            options={[{ value: "", label: t("allPlaces") }, ...places.map((p) => ({ value: p.key, label: t("placeOption", { place: p.label, state: t(`mstate_${p.worst}`) }) }))]}
          />
        </div>
      </div>
      {shown.length === 0 ? (
        <EmptyState headingLevel={2} title={t("noMatchTitle")} description={t("noScheduleMatch")} />
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((s) => (
            <ScheduleRow key={s.id} schedule={s} todayDay={todayDay} />
          ))}
        </ul>
      )}
      {shown.length > 25 && <Pager {...pager} noun={t("schedulesTitle").toLowerCase()} />}
    </section>
  );
}

const DUE_TEXT: Record<MaintenanceState, string> = { overdue: "font-medium text-bad", due_soon: "font-medium text-warn", never: "font-medium text-fg", ok: "text-fg-muted" };

function ScheduleRow({ schedule: s, todayDay }: { schedule: Schedule; todayDay: string }) {
  const t = usePT();
  const base = useCurrentApp()?.basePath ?? "/planner";
  const infra = useInfrastructure();
  const perms = usePermissionsFor();
  const [marking, setMarking] = useState(false);
  const place = infra.place(placeKey(s));
  return (
    <li className="@container">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 hover:bg-surface-2/60 @xl:flex-nowrap">
        <div className="min-w-0 flex-1 basis-52">
          <Link to={`${base}/maintenance/${encodeURIComponent(s.id)}`} className="block truncate text-sm font-medium text-fg hover:underline">
            {s.title}
          </Link>
          <span className="block truncate text-xs text-fg-muted">
            {place.label}
            {s.asset_id && <> · {infra.asset(s.asset_id).label}</>}
          </span>
        </div>
        <span className="hidden w-32 shrink-0 text-sm text-fg-muted @4xl:block">{t("everyN", { count: s.every, unit: t(`unit_${s.unit}`, { count: s.every }) })}</span>
        <span className="hidden w-36 shrink-0 text-sm text-fg-muted @3xl:block">{s.last_done && t("lastDoneOn", { date: fmt.day(s.last_done) })}</span>
        <span className={clsx("w-36 shrink-0 text-sm", DUE_TEXT[s.state])}>{s.next_due ? dueText(t, s.next_due, todayDay) : t("neverDone")}</span>
        <span className="w-6 shrink-0">{s.default_assignee && <Avatar email={s.default_assignee} size="xs" />}</span>
        {perms.can("planner.maintenance.record") && (
          <span className="flex w-36 shrink-0 items-center justify-end gap-1">
            <TaskButton schedule={s} compact />
            <IconButton icon={CircleCheck} label={t("markVisitDone", { title: s.title, station: place.short })} onClick={() => setMarking(true)} />
          </span>
        )}
      </div>
      {marking && <MarkDoneDialog schedule={s} onClose={() => setMarking(false)} />}
    </li>
  );
}

/** Opens the schedule's task, or creates it from the checklist when there is none. */
export function TaskButton({ schedule: s, compact }: { schedule: Schedule; compact?: boolean }) {
  const t = usePT();
  const make = useScheduleTask();
  const notify = useNotify();
  const navigate = useAppNavigate();
  const { canPeek, open } = useTaskActions();
  if (s.open_task_id)
    return (
      <TaskLink id={s.open_task_id} className={buttonClass("ghost", "sm")}>
        {t("openTask")}
      </TaskLink>
    );
  const create = () =>
    make.mutate(s.id, {
      onSuccess: (task) => {
        notify({ type: "success", header: t("taskCreated", { title: task.title }) });
        if (canPeek) open(task.id);
        else navigate(`tasks/${encodeURIComponent(task.id)}`);
      },
      onError: (e) => notify({ type: "error", header: t("createTaskFailed"), content: errorSummary(e) }),
    });
  if (compact) return <IconButton icon={CalendarPlus} label={t("createTaskFor", { title: s.title })} loading={make.isPending} onClick={create} />;
  return (
    <Button size="sm" variant="ghost" loading={make.isPending} onClick={create}>
      <CalendarPlus aria-hidden className="size-4" />
      {t("createTask")}
    </Button>
  );
}

/** How much of the last twelve months' work was done on time, station by station. */
function OnTimeRecord({ schedules }: { schedules: Schedule[] }) {
  const t = usePT();
  const todayDay = useToday();
  const logs = schedules.flatMap((s) => s.log).filter((l) => l.day >= addDays(todayDay, -365));
  const rate = complianceRate(logs);
  return (
    <Container title={t("complianceTitle")} description={rate === null ? undefined : t("complianceYear", { rate: fmt.pct(rate), count: logs.length })}>
      <ComplianceHeat schedules={schedules} />
    </Container>
  );
}
