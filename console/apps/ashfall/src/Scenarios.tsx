import { useState } from "react";
import { Plus } from "lucide-react";
import { useDisplayZone, useNotify, useShell } from "@openkaldera/app-sdk";
import { Badge, Button, Checkbox, ConfirmDialog, Dialog, EmptyState, ErrorNote, ErrorState, FormField, Input, KeyValuePairs, Loading, Panel, Textarea } from "@openkaldera/ui";
import { useApproveScenario, useArchiveScenario, useSaveScenario, useScenarios, type Scenario, type Volcano } from "./api";
import { EruptionFields } from "./EruptionFields";
import { useAT } from "./messages";
import { draftOf, EMPTY, readDraft } from "./model";
import { columnText, durationText, massText, when } from "./texts";

const TONE = { draft: "warn", approved: "ok", archived: "neutral" } as const;
type Open = { do: "edit"; scenario: Scenario | null } | { do: "approve" | "archive"; scenario: Scenario };

export function Scenarios({ v, canEdit, canApprove }: { v: Volcano; canEdit: boolean; canApprove: boolean }) {
  const t = useAT();
  const notify = useNotify();
  const me = useShell().user?.subject;
  const q = useScenarios(v.id);
  const approve = useApproveScenario();
  const archive = useArchiveScenario();
  const [open, setOpen] = useState<Open | null>(null);
  const [archived, setArchived] = useState(false);
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  const all = q.data.scenarios;
  const shown = all.filter((s) => archived || s.state !== "archived");
  const add = canEdit && <Button variant="primary" disabledReason={v.elevation_m === null ? t("noSummit") : undefined} onClick={() => setOpen({ do: "edit", scenario: null })}><Plus aria-hidden className="size-4" />{t("newScenario")}</Button>;
  const ask = (next: Open) => {
    approve.reset();
    archive.reset();
    setOpen(next);
  };
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-measure text-sm text-fg-muted">{t("scenariosHint")}</p>
        <div className="flex flex-wrap items-center gap-4">
          {all.some((s) => s.state === "archived") && <Checkbox checked={archived} onChange={setArchived}>{t("showArchived")}</Checkbox>}
          {shown.length > 0 && add}
        </div>
      </div>
      {shown.length === 0 && <EmptyState title={t("noScenarios")} description={t("noScenariosBody")} headingLevel={2} action={add} />}
      <div className="grid gap-[var(--d-gap)] lg:grid-cols-2 2xl:grid-cols-3">
        {shown.map((s) => (
          <Panel key={s.id} title={s.title} actions={<Badge tone={TONE[s.state]}>{t(`state_${s.state}`)}</Badge>}>
            <div className="flex flex-col gap-3 px-4 pb-4 pt-2">
              <Values s={s} />
              <p className="whitespace-pre-line break-words text-sm text-fg">{s.reason}</p>
              <History s={s} />
              {s.state !== "archived" && (
                <div className="flex flex-wrap items-center gap-2 empty:hidden">
                  {canEdit && <Button size="sm" onClick={() => ask({ do: "edit", scenario: s })}>{t("edit")}</Button>}
                  {canApprove && s.state === "draft" && <Button size="sm" disabledReason={s.updated_by === me ? t("notYourOwn") : undefined} onClick={() => ask({ do: "approve", scenario: s })}>{t("approve")}</Button>}
                  {canEdit && <Button size="sm" variant="ghost" onClick={() => ask({ do: "archive", scenario: s })}>{t("archive")}</Button>}
                </div>
              )}
            </div>
          </Panel>
        ))}
      </div>
      {open?.do === "edit" && <ScenarioDialog v={v} was={open.scenario} onClose={() => setOpen(null)} />}
      {open?.do === "approve" && (
        <ConfirmDialog
          open tone="primary" title={t("approveTitle", { title: open.scenario.title })} description={t("approveBody")} confirmLabel={t("approve")} busy={approve.isPending} error={approve.error}
          onCancel={() => setOpen(null)}
          onConfirm={() => approve.mutate(open.scenario, { onSuccess: () => { notify({ type: "success", header: t("approvedDone") }); setOpen(null); } })}
        >
          <Values s={open.scenario} />
        </ConfirmDialog>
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

function Values({ s }: { s: Scenario }) {
  const t = useAT();
  const e = s.eruption;
  return (
    <KeyValuePairs
      columns={2}
      items={[
        { label: t("column"), value: `${columnText(e.column_m)} ${t("aboveSea")}` },
        { label: t("duration"), value: durationText(t, e.duration_h) },
        { label: t("mass"), value: e.mass_kg ? massText(t, e.mass_kg) : t("massFromHeight") },
        { label: t("grain"), value: t("grainValue", { median: e.grain.median_phi, sigma: e.grain.sigma_phi }) },
      ]}
    />
  );
}

function History({ s }: { s: Scenario }) {
  const t = useAT();
  const zone = useDisplayZone();
  return (
    <p className="text-xs text-fg-muted">
      {t("changedBy", { who: s.updated_by, when: when(s.updated_at, zone) })}
      {s.approved_at && ` ${t("approvedBy", { who: s.approved_by, when: when(s.approved_at, zone) })}`}
    </p>
  );
}

function ScenarioDialog({ v, was, onClose }: { v: Volcano; was: Scenario | null; onClose: () => void }) {
  const t = useAT();
  const notify = useNotify();
  const save = useSaveScenario(v.id, was);
  const [title, setTitle] = useState(was?.title ?? "");
  const [reason, setReason] = useState(was?.reason ?? "");
  const [draft, setDraft] = useState(was ? draftOf(was.eruption) : EMPTY);
  const [tried, setTried] = useState(false);
  const { eruption, problems } = readDraft(draft, v.elevation_m ?? 0);
  const submit = () => {
    setTried(true);
    if (!title.trim() || !reason.trim() || !eruption) return;
    save.mutate({ title: title.trim(), reason: reason.trim(), eruption }, { onSuccess: () => { notify({ type: "success", header: t("draftSaved") }); onClose(); } });
  };
  return (
    <Dialog
      open title={was ? t("editTitle", { title: was.title }) : t("newScenario")} description={t(was?.state === "approved" ? "editApproved" : "draftBody")} onClose={onClose}
      footer={<><Button onClick={onClose}>{t("cancel")}</Button><Button variant="primary" loading={save.isPending} onClick={submit}>{t("saveDraft")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <FormField label={t("titleField")} constraintText={t("titleHint")} errorText={tried && !title.trim() ? t("errRequired") : null}>
          <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </FormField>
        <EruptionFields draft={draft} onChange={setDraft} problems={tried ? problems : {}} summitM={v.elevation_m ?? 0} />
        <FormField label={t("reason")} constraintText={t("reasonHint")} errorText={tried && !reason.trim() ? t("errRequired") : null}>
          <Textarea value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
        </FormField>
        <ErrorNote error={save.error} />
      </div>
    </Dialog>
  );
}
