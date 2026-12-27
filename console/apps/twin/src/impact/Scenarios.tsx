import { useEffect, useId, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { formatNumber, useNotify } from "@openkaldera/app-sdk";
import { Button, Card, CardHeader, Checkbox, ConfirmDialog, Dialog, ErrorState, Field, IconButton, Input, Loading, Pager, shortList, Table, Td, Textarea, Th, usePaged, When } from "@openkaldera/ui";
import { useCreateScenario, useDeleteScenario, usePatchScenario, useScenarios } from "../api/client";
import type { ImpactSummary, Scenario } from "../api/schemas";
import { useTT } from "../shared/condition";

/** Name and describe a scenario; with an id it renames one already saved. */
export function ScenarioDialog({ open, scenario, failed, onClose, onSaved }: { open: boolean; scenario: Scenario | null; failed: string[]; onClose: () => void; onSaved?: (s: Scenario) => void }) {
  const t = useTT();
  const notify = useNotify();
  const create = useCreateScenario();
  const patch = usePatchScenario();
  const formId = useId();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  useEffect(() => {
    if (!open) return;
    setTitle(scenario?.title ?? "");
    setDescription(scenario?.description ?? "");
    create.reset();
    patch.reset();
  }, [open, scenario?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;
  const busy = create.isPending || patch.isPending;
  const error = create.error ?? patch.error;
  const empty = !title.trim();
  const save = () => {
    if (empty) return;
    const done = (s: Scenario) => {
      notify({ type: "success", header: scenario ? t("scenarioRenamed") : t("scenarioSaved"), content: s.title });
      onSaved?.(s);
      onClose();
    };
    if (scenario) patch.mutate({ id: scenario.id, title: title.trim(), description: description.trim() }, { onSuccess: done });
    else create.mutate({ title: title.trim(), description: description.trim(), failed }, { onSuccess: done });
  };
  return (
    <Dialog
      open
      title={scenario ? t("scenarioEditTitle") : t("scenarioSaveTitle")}
      description={t("scenarioSaveDescription")}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" type="submit" form={formId} loading={busy} disabled={empty} disabledReason={empty ? t("scenarioTitleRequired") : undefined}>{t("save")}</Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label={t("scenarioTitle")}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </Field>
        <Field label={t("scenarioDescription")}>
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
        </Field>
        {error && <ErrorState error={error} />}
      </form>
    </Dialog>
  );
}

const METRICS: { key: keyof ImpactSummary; label: "cmpStations" | "cmpChannels" | "cmpArea" | "cmpEvents"; worse: "up" | "down" }[] = [
  { key: "stations_lost", label: "cmpStations", worse: "up" },
  { key: "channels_lost", label: "cmpChannels", worse: "up" },
  { key: "locatable_km2_after", label: "cmpArea", worse: "down" },
  { key: "events_unlocatable", label: "cmpEvents", worse: "up" },
];

/** Saved scenarios: load one, rename it, delete it, or tick several to compare them side by side. */
export function Scenarios({ nameOf, canEdit, editReason, onLoad }: { nameOf: (id: string) => string; canEdit: boolean; editReason?: string; onLoad: (s: Scenario) => void }) {
  const t = useTT();
  const notify = useNotify();
  const list = useScenarios();
  const del = useDeleteScenario();
  const [editing, setEditing] = useState<Scenario | null>(null);
  const [deleting, setDeleting] = useState<Scenario | null>(null);
  const [compare, setCompare] = useState<string[]>([]);
  const items = list.data ?? [];
  const { rows, pager } = usePaged(items, "");
  const picked = items.filter((s) => compare.includes(s.id));
  return (
    <Card className="min-w-0">
      <CardHeader title={t("scenariosTitle")} description={items.length >= 2 && picked.length < 2 ? t("compareHint") : undefined} />
      {list.isPending ? (
        <Loading label={t("loading")} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : items.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-fg-muted">{t("scenariosNoneHint")}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <Table label={t("scenariosTitle")}>
              <thead>
                <tr>
                  <Th><span className="sr-only">{t("compare")}</span></Th>
                  <Th>{t("scenarioTitle")}</Th>
                  <Th>{t("scenarioFails")}</Th>
                  <Th align="right">{t("cmpStations")}</Th>
                  <Th align="right">{t("cmpArea")}</Th>
                  <Th>{t("scenarioUpdated")}</Th>
                  <Th><span className="sr-only">{t("actions")}</span></Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <Td>
                      <Checkbox checked={compare.includes(s.id)} onChange={(v) => setCompare((c) => (v ? [...c, s.id].slice(-4) : c.filter((x) => x !== s.id)))}>
                        <span className="sr-only">{t("compareThis", { title: s.title })}</span>
                      </Checkbox>
                    </Td>
                    <Td>
                      <button type="button" aria-label={t("scenarioLoad", { title: s.title })} onClick={() => onLoad(s)} className="text-start font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-accent">{s.title}</button>
                      {s.description && <div className="max-w-xs truncate text-xs text-fg-muted">{s.description}</div>}
                    </Td>
                    <Td><span title={s.failed.map(nameOf).join(", ")}>{shortList(s.failed.map(nameOf))}</span></Td>
                    <Td align="right"><span className="tabular-nums">{t("ofTotal", { n: s.summary.stations_lost, total: s.summary.stations_total })}</span></Td>
                    <Td align="right"><span className="tabular-nums">{formatNumber(s.summary.locatable_km2_after, { maximumFractionDigits: 0 })}</span></Td>
                    <Td><When at={s.updated_at} /></Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <IconButton icon={Pencil} label={t("scenarioEdit", { title: s.title })} disabled={!canEdit} disabledReason={editReason} onClick={() => setEditing(s)} />
                        <IconButton icon={Trash2} label={t("scenarioDelete", { title: s.title })} disabled={!canEdit} disabledReason={editReason} onClick={() => setDeleting(s)} />
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          {items.length > 25 && <Pager {...pager} noun={t("scenariosNoun")} />}
          {picked.length >= 2 && (
            <div className="border-t border-line p-4">
              <h3 className="type-subheading mb-3 text-fg">{t("compareTitle", { count: picked.length })}</h3>
              <div className="grid gap-4 md:grid-cols-2">
                {METRICS.map((m) => {
                  const max = Math.max(1, ...picked.map((s) => s.summary[m.key]));
                  return (
                    <figure key={m.key} className="min-w-0">
                      <figcaption className="mb-1.5 text-xs font-medium text-fg-muted">{t(m.label)}</figcaption>
                      <ul className="flex flex-col gap-1">
                        {picked.map((s) => (
                          <li key={s.id} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3.5rem] items-center gap-2 text-xs">
                            <span className="truncate text-fg">{s.title}</span>
                            <span aria-hidden className="h-3 rounded-sm bg-surface-2">
                              <span className="block h-3 rounded-sm" style={{ width: `${(s.summary[m.key] / max) * 100}%`, background: m.worse === "up" ? "var(--c-bad)" : "var(--c-accent)" }} />
                            </span>
                            <span className="text-end tabular-nums text-fg">{formatNumber(s.summary[m.key], { maximumFractionDigits: 0 })}</span>
                          </li>
                        ))}
                      </ul>
                    </figure>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
      <ScenarioDialog open={!!editing} scenario={editing} failed={editing?.failed ?? []} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!deleting}
        title={t("scenarioDeleteTitle")}
        description={t("scenarioDeleteBody", { title: deleting?.title ?? "" })}
        confirmLabel={t("delete")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          del.mutate(deleting.id, {
            onSuccess: () => {
              notify({ type: "success", header: t("scenarioDeleted"), content: deleting.title });
              setCompare((c) => c.filter((x) => x !== deleting.id));
              setDeleting(null);
            },
          })
        }
      />
    </Card>
  );
}
