import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useDisplayZone, useNotify, useShell } from "@openkaldera/app-sdk";
import { Alert, Badge, Button, Checkbox, ConfirmDialog, EmptyState, ErrorNote, ErrorState, Loading, Panel } from "@openkaldera/ui";
import { unfinished, useApproveScenario, useArchiveScenario, useRivers, useRunScenario, useScenarios, type Scenario, type Volcano } from "../api";
import { useTT } from "../messages";
import { outdated } from "../model";
import { startText, validationText, volumesText, when } from "../texts";
import { Result } from "./Result";
import { ScenarioDialog } from "./ScenarioDialog";

const TONE = { draft: "warn", approved: "ok", archived: "neutral" } as const;
const ORDER = { approved: 0, draft: 1, archived: 2 } as const;
type Rights = { edit: boolean; approve: boolean; rivers: boolean };
type Open = { do: "edit"; scenario: Scenario | null } | { do: "approve" | "archive"; scenario: Scenario };

export function Flows({ v, chosen, onChoose, onMaps, rights }: { v: Volcano; chosen: string | null; onChoose: (id: string) => void; onMaps: () => void; rights: Rights }) {
  const t = useTT();
  const zone = useDisplayZone();
  const notify = useNotify();
  const q = useScenarios(v.id);
  const rivers = useRivers(v.id, rights.rivers);
  const names = useMemo(() => new Map((rivers.data?.rivers ?? []).map((r) => [r.id, r.display_name])), [rivers.data]);
  const approve = useApproveScenario();
  const archive = useArchiveScenario();
  const [open, setOpen] = useState<Open | null>(null);
  const [archived, setArchived] = useState(false);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  const all = [...q.data.scenarios].sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.title.localeCompare(b.title));
  const shown = all.filter((s) => archived || s.state !== "archived" || s.id === chosen);
  const now = shown.find((s) => s.id === chosen) ?? shown[0];
  const add = rights.edit && <Button size={now ? "sm" : "md"} variant="primary" onClick={() => setOpen({ do: "edit", scenario: null })}><Plus aria-hidden className="size-4" />{t("newScenario")}</Button>;
  const ask = (next: Open) => {
    approve.reset();
    archive.reset();
    setOpen(next);
  };
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <Alert type={v.validation.validated ? "info" : "warning"} header={t("guidance")}>{`${validationText(t, v, zone)} ${t("guidanceBody")}`}</Alert>
      {!now ? (
        <EmptyState title={t("noScenarios")} description={t("noScenariosBody")} headingLevel={2} action={add} />
      ) : (
        <div className="grid items-start gap-[var(--d-gap)] lg:grid-cols-[minmax(16rem,1fr)_minmax(0,3fr)]">
          <Panel title={t("scenarios")} actions={add}>
            <ul className="flex flex-col gap-1 px-2 pb-2 pt-1">
              {shown.map((s) => (
                <li key={s.id}>
                  <button type="button" aria-pressed={s.id === now.id} onClick={() => onChoose(s.id)} className={`flex w-full flex-col gap-0.5 rounded-md px-2 py-2 text-left text-sm ${s.id === now.id ? "bg-accent-soft" : "hover:bg-surface-2"}`}>
                    <span className="flex items-start justify-between gap-2"><span className="font-medium text-fg">{s.title}</span><Badge tone={TONE[s.state]}>{t(`state_${s.state}`)}</Badge></span>
                    <span className="text-xs text-fg-muted">{`${t(`kind_${s.flow.kind}`)} · ${volumesText(t, s.flow.volume_m3)}`}</span>
                  </button>
                </li>
              ))}
            </ul>
            {all.some((s) => s.state === "archived") && <div className="px-4 pb-4"><Checkbox checked={archived} onChange={setArchived}>{t("showArchived")}</Checkbox></div>}
          </Panel>
          <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
            <About key={now.id} s={now} v={v} names={names} rights={rights} onAsk={ask} />
            <Result key={now.run?.id ?? now.id} run={now.run} s={now} v={v} names={names} onMaps={onMaps} />
          </div>
        </div>
      )}
      {open?.do === "edit" && (
        <ScenarioDialog v={v} was={open.scenario} rivers={rivers.data?.rivers ?? []} onClose={() => setOpen(null)} onSaved={(id) => { setOpen(null); onChoose(id); }} />
      )}
      {open?.do === "approve" && (
        <ConfirmDialog
          open tone="primary" title={t("approveTitle", { title: open.scenario.title })} description={t("approveBody")} confirmLabel={t("approve")} busy={approve.isPending} error={approve.error}
          onCancel={() => setOpen(null)}
          onConfirm={() => approve.mutate(open.scenario, { onSuccess: () => { notify({ type: "success", header: t("approvedDone") }); setOpen(null); } })}
        />
      )}
      {open?.do === "archive" && (
        <ConfirmDialog
          open title={t("archiveTitle", { title: open.scenario.title })} description={t("archiveBody")} confirmLabel={t("archive")} busy={archive.isPending} error={archive.error}
          onCancel={() => setOpen(null)}
          onConfirm={() => archive.mutate(open.scenario, { onSuccess: () => { notify({ type: "success", header: t("archivedDone") }); setOpen(null); } })}
        />
      )}
    </div>
  );
}

function About({ s, v, names, rights, onAsk }: { s: Scenario; v: Volcano; names: ReadonlyMap<string, string>; rights: Rights; onAsk: (o: Open) => void }) {
  const t = useTT();
  const zone = useDisplayZone();
  const notify = useNotify();
  const me = useShell().user?.subject;
  const again = useRunScenario();
  const waiting = unfinished(s.run);
  const old = s.run?.summary && outdated(v, s.run.summary);
  const blocked = s.updated_by === me ? t("notYourOwn") : s.run?.status !== "done" ? t("needsResult") : undefined;
  const compute = <Button size="sm" variant={old ? "secondary" : "ghost"} loading={again.isPending} disabledReason={waiting ? t("running") : undefined} onClick={() => again.mutate(s, { onSuccess: () => notify({ type: "success", header: t("runStarted") }) })}>{t("computeAgain")}</Button>;
  return (
    <Panel title={s.title} actions={<Badge tone={TONE[s.state]}>{t(`state_${s.state}`)}</Badge>}>
      <div className="flex flex-col gap-3 px-4 pb-4 pt-2 text-sm">
        <p className="text-fg">{`${t(`kind_${s.flow.kind}`)}, ${volumesText(t, s.flow.volume_m3)}, ${startText(t, s.flow, names)}.`}</p>
        <p className="type-measure whitespace-pre-line break-words text-fg-muted">{s.reason}</p>
        {old && s.state !== "archived" && !waiting && <Alert type="warning" header={t("outdatedTitle")} action={rights.edit && compute}>{t(s.state === "approved" ? "outdatedApproved" : "outdatedBody")}</Alert>}
        {s.state !== "archived" && (
          <div className="flex flex-wrap items-center gap-2 empty:hidden">
            {rights.approve && s.state === "draft" && <Button size="sm" variant="primary" disabledReason={blocked} onClick={() => onAsk({ do: "approve", scenario: s })}>{t("approve")}</Button>}
            {rights.edit && <Button size="sm" onClick={() => onAsk({ do: "edit", scenario: s })}>{t("edit")}</Button>}
            {rights.edit && !old && s.state === "draft" && compute}
            {rights.edit && <Button size="sm" variant="ghost" onClick={() => onAsk({ do: "archive", scenario: s })}>{t("archive")}</Button>}
          </div>
        )}
        <ErrorNote error={again.error} />
        <p className="text-xs text-fg-muted">
          {t("changedBy", { who: s.updated_by, when: when(s.updated_at, zone) })}
          {s.approved_at && ` ${t("approvedBy", { who: s.approved_by, when: when(s.approved_at, zone) })}`}
        </p>
      </div>
    </Panel>
  );
}
