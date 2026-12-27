import { useMemo } from "react";
import { BarChart3, Download } from "lucide-react";
import { useCurrentApp } from "@openkaldera/app-sdk";
import { BarList, Button, Container, EmptyState, ErrorState, FigureStrip, Loading } from "@openkaldera/ui";
import { useSchedules, useTasks } from "../api/client";
import type { Task } from "../api/schemas";
import { addDays, daysBetween } from "../model/dates";
import { TASK_KINDS } from "../model/domain";
import { complianceRate } from "../model/maintenance";
import { hoursByWeek, onTimeRate, overdueByTeam, weeklyTrend } from "../model/reports";
import { isOpen, isOverdue } from "../model/tasks";
import { PlannerPage } from "../shared/Frame";
import { fmt, usePT, type PT } from "../shared/text";
import { usePeople, useToday } from "../shared/usePlanner";
import { ComplianceHeat } from "../maintenance/ComplianceHeat";
import { EffortChart, TrendChart } from "./TrendChart";

const WEEKS = 12;

export function ReportsPage() {
  const t = usePT();
  const tasks = useTasks();
  const people = usePeople();
  const todayDay = useToday();
  return (
    <PlannerPage
      title={t("reportsTitle")}
      description={t("reportsDescription")}
      actions={
        tasks.data && (
          <Button size="sm" onClick={() => downloadCsv(tasks.data, t, people.nameOf, todayDay)}>
            <Download aria-hidden className="size-4" />
            {t("exportCsv")}
          </Button>
        )
      }
    >
      {tasks.isPending ? <Loading /> : tasks.isError ? <ErrorState error={tasks.error} onRetry={() => tasks.refetch()} /> : tasks.data.length === 0 ? <EmptyState headingLevel={2} icon={BarChart3} title={t("noReportTitle")} description={t("noReportBody")} /> : <Reports tasks={tasks.data} />}
    </PlannerPage>
  );
}

function Reports({ tasks }: { tasks: Task[] }) {
  const t = usePT();
  const todayDay = useToday();
  const people = usePeople();
  const base = useCurrentApp()?.basePath ?? "/planner";
  const schedules = useSchedules();
  const trend = useMemo(() => weeklyTrend(tasks, todayDay, WEEKS), [tasks, todayDay]);
  const hours = useMemo(() => hoursByWeek(tasks, todayDay, WEEKS), [tasks, todayDay]);
  const open = tasks.filter(isOpen).length;
  const overdue = tasks.filter((x) => isOverdue(x, todayDay)).length;
  const done30 = tasks.filter((x) => x.completed_at && x.completed_at >= addDays(todayDay, -30)).length;
  const ot = onTimeRate(tasks, addDays(todayDay, -90));
  const cycle = median(tasks.filter((x) => x.completed_at && x.completed_at >= addDays(todayDay, -90)).map((x) => daysBetween(x.created_at.slice(0, 10), x.completed_at!)));
  const mLogs = (schedules.data ?? []).flatMap((s) => s.log).filter((l) => l.day >= addDays(todayDay, -365));
  const mRate = complianceRate(mLogs);
  const byTeam = overdueByTeam(tasks, people.list, todayDay);
  const byKind = TASK_KINDS.map((k) => ({ key: k, label: t(`kind_${k}`), count: tasks.filter((x) => isOpen(x) && x.kind === k).length })).filter((x) => x.count > 0).sort((a, b) => b.count - a.count);

  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <FigureStrip
        label={t("reportKpis")}
        items={[
          { label: t("kpiOpen"), value: fmt.num(open), hint: t("kpiDone30", { count: done30 }) },
          { label: t("bucket_overdue"), value: fmt.num(overdue), tone: overdue ? "bad" : "neutral", hint: open ? t("ofOpen", { pct: fmt.pct(overdue / open) }) : undefined, href: `${base}/tasks?due=overdue` },
          { label: t("kpiOnTime"), value: ot.done ? fmt.pct(ot.onTime / ot.done) : "—", hint: t("kpiOnTimeHint", { count: ot.done }), tone: ot.done && ot.onTime / ot.done < 0.8 ? "warn" : "neutral" },
          { label: t("kpiCycle"), value: cycle === null ? "—" : t("daysValue", { count: cycle }), hint: t("kpiCycleHint") },
        ]}
      />
      <div className="grid gap-[var(--d-gap)] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Container title={t("trendTitle")}>
          <TrendChart weeks={trend} />
          <h3 className="mb-2 mt-6 text-sm font-semibold text-fg">{t("effortTitle", { total: fmt.hours(hours.reduce((n, w) => n + w.hours, 0)) })}</h3>
          <EffortChart weeks={hours} />
        </Container>
        <Container title={t("openByKind")}>
          {byKind.length === 0 ? <EmptyState tone="ok" title={t("noOpenTitle")} description={t("noOpenBody")} /> : <BarList label={t("openByKind")} items={byKind} />}
          <h3 className="mb-2 mt-8 text-sm font-semibold text-fg">{t("overdueByTeam")}</h3>
          {people.query.isPending ? (
            <Loading />
          ) : people.query.isError ? (
            <ErrorState error={people.query.error} onRetry={() => people.query.refetch()} />
          ) : byTeam.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("noOverdueBody")}</p>
          ) : (
            <>
              <BarList label={t("overdueByTeam")} items={byTeam.map((x) => ({ key: x.team || "-", label: x.team || t("unassigned"), count: x.count }))} />
              {byTeam.length > 1 && <p className="mt-2 text-xs text-fg-muted">{t("overdueByTeamHint")}</p>}
            </>
          )}
        </Container>
      </div>
      <Container title={t("complianceTitle")} description={mRate === null ? undefined : t("complianceYear", { rate: fmt.pct(mRate), count: mLogs.length })}>
        {schedules.isPending ? <Loading /> : schedules.isError ? <ErrorState error={schedules.error} onRetry={() => schedules.refetch()} /> : schedules.data.length === 0 ? <p className="text-sm text-fg-muted">{t("noSchedulesTitle")}</p> : <ComplianceHeat schedules={schedules.data} />}
      </Container>
    </div>
  );
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

function downloadCsv(tasks: Task[], t: PT, nameOf: (e: string) => string, todayDay: string) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const head = [t("fieldTitle"), t("fieldKind"), t("fieldStatus"), t("fieldPriority"), t("fieldAssignees"), t("fieldStart"), t("fieldDue"), t("fieldStations"), t("fieldEstimate"), t("loggedHours"), t("completedOn")];
  const rows = tasks.map((x) => [x.title, t(`kind_${x.kind}`), t(`status_${x.status}`), t(`priority_${x.priority}`), x.assignees.map(nameOf).join("; "), x.start ?? "", x.due ?? "", x.stations.join(" "), x.estimate_hours, x.logged_hours, x.completed_at ?? ""]);
  const csv = [head, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `planner-tasks-${todayDay}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
