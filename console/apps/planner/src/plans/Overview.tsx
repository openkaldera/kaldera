import { clsx } from "clsx";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Container } from "@openkaldera/ui";
import type { Plan } from "../api/schemas";
import { Avatar } from "../shared/bits";
import { fmt, usePT } from "../shared/text";
import { usePeople, useStations } from "../shared/usePlanner";

export function Overview({ plan }: { plan: Plan }) {
  const t = usePT();
  const people = usePeople();
  const stations = useStations();
  const facts: { label: string; value: ReactNode }[] = [
    { label: t("planned"), value: t("dateRange", { from: fmt.dayYear(plan.start), to: fmt.dayYear(plan.end) }) },
    { label: t("baseline"), value: plan.baseline_start && plan.baseline_end ? t("dateRange", { from: fmt.dayYear(plan.baseline_start), to: fmt.dayYear(plan.baseline_end) }) : t("noBaseline") },
    { label: t("kpiEffort"), value: `${t("hoursShort", { hours: fmt.hours(plan.progress.logged_hours) })} ${t("ofEstimate", { hours: fmt.hours(plan.progress.estimate_hours) })}` },
    {
      label: t("targetStations"),
      value: plan.stations.length ? (
        <ul className="flex flex-col gap-1">
          {plan.stations.map((s) => (
            <li key={s}><Link to={`/stations/${encodeURIComponent(s)}`} className="text-link hover:underline">{stations.label(s)}</Link></li>
          ))}
        </ul>
      ) : (
        t("noStations")
      ),
    },
    { label: t("created"), value: t("createdBy", { who: people.nameOf(plan.created_by), when: fmt.ago(plan.created_at) }) },
  ];
  return (
    <div className="grid items-start gap-[var(--d-gap)] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
        <Container title={t("objectives")}>
          <div className="type-measure flex flex-col gap-5 text-sm">
            <p className={clsx("whitespace-pre-wrap", plan.objectives ? "text-fg" : "text-fg-muted")}>{plan.objectives || t("noObjectives")}</p>
            <section>
              <h3 className="mb-1 font-semibold text-fg">{t("logistics")}</h3>
              <p className={clsx("whitespace-pre-wrap", plan.logistics ? "text-fg" : "text-fg-muted")}>{plan.logistics || t("noLogistics")}</p>
            </section>
          </div>
        </Container>
        <Container title={t("team")}>
          <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {plan.team.map((m) => (
              <li key={m.email} className="flex min-w-0 items-center gap-3">
                <Avatar email={m.email} size="sm" decorative />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-fg">{people.nameOf(m.email)}</span>
                  <span className="block truncate text-xs text-fg-muted">{[t(`role_${m.role}`), people.byEmail.get(m.email)?.team].filter(Boolean).join(" · ")}</span>
                </span>
              </li>
            ))}
          </ul>
        </Container>
      </div>
      <Container title={t("details")}>
        <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-3 text-sm">
          {facts.map((f) => (
            <div key={f.label} className="contents">
              <dt className="text-fg-muted">{f.label}</dt>
              <dd className="min-w-0 break-words text-fg">{f.value}</dd>
            </div>
          ))}
        </dl>
      </Container>
    </div>
  );
}
