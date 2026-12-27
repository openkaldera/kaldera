import { useState } from "react";
import { Link } from "react-router";
import { AlertTriangle, CheckCircle2, Plus } from "lucide-react";
import { formatDateTime } from "@openkaldera/app-sdk";
import { Button, EmptyState, ErrorState, Field, Input, Loading, Pager, SegmentedControl, type SegmentedOption, Select, tabId, Tabs, Textarea, useNow, usePaged } from "@openkaldera/ui";
import { useAlarms, useDrills, useRaise, useSummary } from "../api/client";
import { SEVERITIES, type Alarm, type Severity, type Summary } from "../api/schemas";
import { AlarmCard } from "../shared/AlarmCard";
import { FormDialog } from "../shared/FormDialog";
import { AlarmsFrame, useAlarmPermissions, useAT, useMe } from "../shared/frame";
import { DrillBadge, hhmm, Person, SEV, usePeople } from "../shared/ui";
import { StatusPicture } from "./StatusPicture";

const LIMIT = 500;

type View = "active" | "mine" | "shelved" | "closed";

export function BoardPage() {
  const t = useAT();
  const perms = useAlarmPermissions();
  const [raising, setRaising] = useState(false);
  return (
    <AlarmsFrame
      title={t("boardTitle")}
      actions={perms.can("alarms.alarms.raise") ? <Button variant="primary" onClick={() => setRaising(true)}><Plus aria-hidden className="size-4" />{t("raise")}</Button> : undefined}
    >
      <Board />
      {raising && <RaiseDialog onClose={() => setRaising(false)} />}
    </AlarmsFrame>
  );
}

function Board() {
  const t = useAT();
  const now = useNow(1000);
  const summary = useSummary();
  const active = useAlarms({ state: "active", limit: LIMIT });
  const drilling = useDrills().data?.drills.some((d) => d.result === "running");
  if (summary.error) return <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />;
  if (!summary.data || !active.data) return <Loading label={t("loading")} />;
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {drilling && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          <DrillBadge />
          {t("drillRunningBoard")}
          <Link to="/alarms/drills" className="text-link hover:underline">{t("openDrills")}</Link>
        </p>
      )}
      <div className="grid min-w-0 items-start gap-[var(--d-gap)] xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <AlarmList s={summary.data} now={now} />
        <div className="grid min-w-0 items-start gap-[var(--d-gap)] md:max-xl:grid-cols-2">
          <OnDuty s={summary.data} />
          <StatusPicture alarms={active.data} />
        </div>
      </div>
    </div>
  );
}

/** The alarms to work on: those nobody has taken first, with the counts per priority as the filter. */
function AlarmList({ s, now }: { s: Summary; now: number }) {
  const t = useAT();
  const [view, setView] = useState<View>("active");
  const [severity, setSeverity] = useState<Severity | "">("");
  const q = useAlarms({ state: view === "mine" ? "active" : view, mine: view === "mine", severity, limit: LIMIT });
  const open = view === "active" || view === "mine";
  const total = SEVERITIES.reduce((n, k) => n + (s.active[k] ?? 0), 0);
  const data = q.data ?? [];
  const raised = open ? data.filter((a) => a.state === "raised") : [];
  const handled = open ? data.filter((a) => a.state !== "raised") : [];
  const { rows, pager } = usePaged(open ? [...raised, ...handled] : data, `${view}|${severity}`);
  const waiting = view === "active" && !severity ? s.unacknowledged : raised.length;
  const cards = (list: Alarm[]) => (
    <ul className="divide-y divide-line">
      {list.map((a) => <AlarmCard key={a.id} alarm={a} now={now} showState={view === "closed"} />)}
    </ul>
  );
  const rowsRaised = open ? rows.filter((a) => a.state === "raised") : [];
  const rowsHandled = open ? rows.filter((a) => a.state !== "raised") : [];
  const tabs: { id: View; label: string }[] = [
    { id: "active", label: `${t("tabActive")} (${total})` },
    { id: "mine", label: `${t("tabMine")} (${s.mine})` },
    { id: "shelved", label: `${t("tabShelved")} (${s.shelved})` },
    { id: "closed", label: t("tabClosed") },
  ];
  const priorities: SegmentedOption<Severity | "">[] = [
    { value: "", label: t("anySeverity") },
    ...SEVERITIES.map((k) => ({ value: k, label: `${SEV[k].short} ${t(SEV[k].key)}`, icon: SEV[k].icon, count: view === "active" ? (s.active[k] ?? 0) : undefined })),
  ];
  const lasting = view === "active" ? [s.standing > 0 && t("standingN", { n: s.standing }), s.unrouted > 0 && t("unroutedN", { n: s.unrouted })].filter(Boolean).join(" · ") : "";
  return (
    <section aria-labelledby="al-list" className="min-w-0 rounded-xl bg-surface pt-2">
      <h2 id="al-list" className="sr-only">{t("listTitle")}</h2>
      <div className="px-[var(--d-pad)]">
        <Tabs label={t("listTitle")} tabs={tabs} value={view} onChange={setView} panelId="al-list-panel" />
      </div>
      <div id="al-list-panel" role="tabpanel" aria-labelledby={tabId("al-list-panel", view)}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-[var(--d-pad)] py-3">
          <SegmentedControl label={t("filterSeverity")} value={severity} options={priorities} onChange={setSeverity} />
          {lasting && (
            <p className="inline-flex items-center gap-1.5 text-sm text-warn">
              <AlertTriangle aria-hidden className="size-4 shrink-0" />
              {lasting}
            </p>
          )}
        </div>
        {q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Loading label={t("loading")} />
        ) : data.length === 0 ? (
          <Nothing view={view} filtered={severity !== ""} />
        ) : open ? (
          <div className="flex flex-col gap-3 pb-2">
            {rowsRaised.length > 0 && (
              <div>
                <div role="status" className="mx-[var(--d-pad)] flex flex-wrap items-baseline gap-x-3 rounded-lg bg-bad-soft px-3 py-2">
                  <h3 className="type-subheading text-bad">{t("needsAck", { n: waiting })}</h3>
                  <p className="text-sm text-fg-muted">{t("needsAckBody")}</p>
                </div>
                {cards(rowsRaised)}
              </div>
            )}
            {rowsHandled.length > 0 && (
              <div>
                <h3 className="type-subheading px-[var(--d-pad)] py-2 text-fg">{t("beingHandled", { n: handled.length })}</h3>
                {cards(rowsHandled)}
              </div>
            )}
          </div>
        ) : (
          cards(rows)
        )}
        {data.length > 25 && <Pager {...pager} noun={t("alarmsNoun")} />}
      </div>
    </section>
  );
}

function Nothing({ view, filtered }: { view: View; filtered: boolean }) {
  const t = useAT();
  if (filtered) return <EmptyState title={t("noneFiltered")} description={t("noneFilteredBody")} />;
  if (view === "active") return <EmptyState icon={CheckCircle2} tone="ok" title={t("allClear")} description={t("allClearBody")} />;
  if (view === "mine") return <EmptyState title={t("noneActive")} description={t("noneMineBody")} />;
  return <EmptyState title={t(view === "closed" ? "noneClosed" : "noneShelved")} description={t(view === "closed" ? "noneClosedBody" : "noneShelvedBody")} />;
}

/** Each team's person on duty, who backs them up, and when the shift hands over. */
function OnDuty({ s }: { s: Summary }) {
  const t = useAT();
  const name = usePeople();
  const me = useMe();
  if (s.duty.length === 0) return null;
  return (
    <section aria-labelledby="al-duty" className="min-w-0 rounded-xl bg-surface p-[var(--d-pad)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="al-duty" className="type-heading text-fg">{t("onDutyNow")}</h2>
        <Link to="/alarms/rota" className="text-sm text-link hover:underline">{t("openRota")}</Link>
      </div>
      <ul className="mt-1 divide-y divide-line">
        {s.duty.map(({ team_id, display_name, on_duty: d }) => {
          const backup = [d.secondary && `${t("targetSecondary")}: ${name(d.secondary)}`, d.head && `${t("targetHead")}: ${name(d.head)}`].filter(Boolean).join(" · ");
          return (
            <li key={team_id} className="flex min-w-0 items-start gap-3 py-3 last:pb-0">
              {d.primary && <Person email={d.primary} name={name(d.primary)} faceOnly label={t("targetPrimary")} />}
              <div className="min-w-0 flex-1">
                {d.primary ? (
                  <p className="text-sm font-semibold text-fg">{name(d.primary)}{d.primary === me && ` · ${t("you")}`}{d.override_id && ` · ${t("covering")}`}</p>
                ) : (
                  <p className="text-sm font-semibold text-bad">{t("noOneOnDuty")}</p>
                )}
                <p className="text-xs text-fg-muted">{display_name} · {t("untilTime", { time: formatDateTime(d.until, hhmm) })}</p>
                {backup && <p className="mt-1 text-xs text-fg-muted">{backup}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RaiseDialog({ onClose }: { onClose: () => void }) {
  const t = useAT();
  const raise = useRaise();
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<Severity>("medium");
  const [detail, setDetail] = useState("");
  return (
    <FormDialog
      open
      title={t("raiseTitle")}
      description={t("raiseBody")}
      submitLabel={t("raise")}
      pending={raise.isPending}
      error={raise.error}
      disabled={!title.trim()}
      onClose={onClose}
      onSubmit={() => raise.mutate({ title: title.trim(), severity, detail: detail.trim() }, { onSuccess: onClose })}
    >
      <Field label={t("fieldTitle")}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
      </Field>
      <Field label={t("fieldSeverity")}>
        <Select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)} options={SEVERITIES.map((k) => ({ value: k, label: `${SEV[k].short} ${t(SEV[k].key)}` }))} />
      </Field>
      <Field label={t("fieldDetail")}>
        <Textarea value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} maxLength={2000} />
      </Field>
    </FormDialog>
  );
}
