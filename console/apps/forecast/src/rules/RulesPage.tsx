import { useMemo, useState } from "react";
import clsx from "clsx";
import { History as HistoryIcon, Plus, Save, Trash2, Undo2 } from "lucide-react";
import { useNotify } from "@openkaldera/app-sdk";
import { ApiError } from "@openkaldera/sdk";
import { Badge, Button, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, ListFilter, Loading, Textarea, textMatches } from "@openkaldera/ui";
import { useCriteria, useCriteriaInputs, useCriteriaState, usePutCriteria } from "../api/client";
import type { CriteriaEntry, CriteriaInputs, Criterion, Place, RuleState } from "../api/schemas";
import { FcPage, type FT, Panel, RULES_READ, RULES_WRITE, shortInZone, useFcPermissions, useFT, useRulesVolcano } from "../shared/frame";
import { cleanRule, newRule, ruleProblems, type Problem } from "../shared/rules";
import { Conditions, needText, ruleState, STATE_DOT } from "../visual/Conditions";
import { Backtest } from "./Backtest";
import { History } from "./History";
import { RuleEditor } from "./RuleEditor";

export function RulesPage() {
  const t = useFT();
  const { volcano } = useRulesVolcano();
  const perms = useFcPermissions();
  if (volcano && perms.can(RULES_READ)) return <Rules key={volcano.id} volcano={volcano} canWrite={perms.can(RULES_WRITE)} />;
  return (
    <FcPage rules title={t("rulesTitle")}>
      {null}
    </FcPage>
  );
}

function Rules({ volcano, canWrite }: { volcano: Place; canWrite: boolean }) {
  const t = useFT();
  const doc = useCriteria(volcano.id);
  const inputs = useCriteriaInputs(volcano.id);
  if (doc.data && inputs.data) return <Workbench volcano={volcano} entry={doc.data} inputs={inputs.data} canWrite={canWrite} reload={() => void doc.refetch()} />;
  const error = doc.error ?? inputs.error;
  return (
    <FcPage rules title={t("rulesTitle")}>
      {error ? <ErrorState error={error} onRetry={() => void (doc.error ? doc : inputs).refetch()} /> : <Loading label={t("loading")} />}
    </FcPage>
  );
}

function problemText(t: FT, p: Problem, rule: string): string {
  const what = "n" in p ? t("problemInCondition", { n: p.n, problem: t(`problem_${p.key}`, { n: p.n }) }) : t(`problem_${p.key}`, { n: 0 });
  return `${rule}: ${what}`;
}

function Workbench({ volcano, entry, inputs, canWrite, reload }: { volcano: Place; entry: CriteriaEntry; inputs: CriteriaInputs; canWrite: boolean; reload: () => void }) {
  const t = useFT();
  const notify = useNotify();
  const saved = useMemo(() => entry.doc?.rules ?? [], [entry]);
  const savedItems = useMemo(() => saved.map((rule) => ({ rule, fresh: false })), [saved]);
  const [draft, setDraft] = useState<{ rule: Criterion; fresh: boolean }[] | null>(null);
  const items = draft ?? savedItems;
  const rules = items.map((x) => x.rule);
  const [sel, setSel] = useState(0);
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(false);
  const [history, setHistory] = useState(false);
  const [query, setQuery] = useState("");
  const state = useCriteriaState(volcano.id);
  const put = usePutCriteria();
  const unitOf = (kind: string) => inputs.kinds.find((k) => k.kind === kind)?.unit ?? "";
  const rule = rules[Math.min(sel, rules.length - 1)];
  const idx = Math.min(sel, rules.length - 1);
  const problemsOf = (r: Criterion, i: number) => ruleProblems(r, inputs.kinds, rules.filter((_, j) => j !== i).map((x) => x.id));
  const allProblems = rules.flatMap((r, i) => problemsOf(r, i).map((p) => problemText(t, p, r.display_name || r.id)));
  const ruleProblemsNow = rule ? problemsOf(rule, idx) : [];
  const liveOf = (id: string) => (draft ? undefined : state.data?.rules.find((s) => s.rule.id === id));
  const live = rule && liveOf(rule.id);
  const now = rule && ruleState(rule, live);
  const edit = (r: Criterion) => setDraft(items.map((x, i) => (i === idx ? { ...x, rule: r } : x)));
  const add = () => {
    const next = [...items, { rule: newRule(inputs.kinds, rules.map((r) => r.id), t("newRuleName", { n: rules.length + 1 })), fresh: true }];
    setDraft(next);
    setSel(next.length - 1);
  };
  const conflict = put.error instanceof ApiError && put.error.status === 409;
  const saveReason = !canWrite ? t("saveNoRight") : !draft ? t("saveNothing") : allProblems.length ? t("saveInvalid", { n: allProblems.length }) : undefined;
  return (
    <FcPage
      rules
      title={t("rulesTitle")}
      meta={
        <>
          <span>{entry.version ? t("versionLine", { v: entry.version, who: entry.updated_by, when: shortInZone(entry.updated_at) }) : t("versionNone")}</span>
          {draft && <Badge tone="warn">{t("unsaved")}</Badge>}
        </>
      }
      actions={
        <>
          {draft && (
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              <Undo2 aria-hidden className="size-4" />
              {t("discard")}
            </Button>
          )}
          <Button size="sm" onClick={() => setHistory(true)}>
            <HistoryIcon aria-hidden className="size-4" />
            {t("historyTitle")}
          </Button>
          <Button size="sm" variant="primary" onClick={() => setSaving(true)} disabled={!!saveReason} disabledReason={saveReason}>
            <Save aria-hidden className="size-4" />
            {t("saveRules")}
          </Button>
        </>
      }
    >
      {draft && allProblems.length > 0 && (
        <ul className="mb-[var(--d-gap)] rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad" aria-label={t("problemsLabel")}>
          {allProblems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-[18rem_minmax(0,1fr)]">
        <Panel id="fc-rule-list" className="xl:sticky xl:top-[var(--d-gap)]" title={t("rulesListTitle", { n: rules.length })} actions={<Button size="sm" onClick={add} disabled={rules.length >= 50} disabledReason={rules.length >= 50 ? t("maxRules") : undefined}><Plus aria-hidden className="size-4" />{t("newRule")}</Button>}>
          <ListFilter count={rules.length} value={query} onChange={setQuery} className="mb-2 w-full" />
          {rules.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("noRulesBody")}</p>
          ) : (
            <ul className="-mx-2 flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto p-0.5" aria-label={t("rulesListLabel", { n: rules.length })}>
              {rules.map((r, i) => textMatches(query, `${r.display_name} ${r.id}`) && <RuleItem key={`${i}-${r.id}`} rule={r} live={liveOf(r.id)} selected={i === idx} onSelect={() => setSel(i)} />)}
            </ul>
          )}
        </Panel>
        {rule && now ? (
          <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
            <Panel id="fc-rule-now" title={rule.display_name || rule.id} actions={<span className={clsx("text-sm font-medium", now === "firing" ? "text-bad" : "text-fg-muted")}>{t(`state_${now}`)}</span>}>
              <Conditions rule={rule} states={live?.conditions} unitOf={unitOf} />
              <p className="mt-3 text-sm text-fg-muted">
                {t("raises", { need: needText(t, rule), severity: t(`sev_${rule.severity}`) })}
                {!rule.enabled && ` ${t("ruleDisabledNote")}`}
              </p>
            </Panel>
            <Panel id="fc-rule-editor" title={t("editorTitle")} actions={<Button size="sm" variant="ghost" onClick={() => setDel(true)}><Trash2 aria-hidden className="size-4" />{t("deleteRule")}</Button>}>
              <RuleEditor rule={rule} onChange={edit} inputs={inputs} pairs={inputs.pairs} idEditable={!!items[idx]?.fresh} problems={ruleProblemsNow} />
            </Panel>
            <Panel id="fc-backtest" title={t("backtestTitle")}>
              <Backtest
                volcano={volcano.id}
                rule={cleanRule(rule, inputs.kinds)}
                unitOf={unitOf}
                blocked={ruleProblemsNow.length ? t("btBlocked", { n: ruleProblemsNow.length }) : undefined}
              />
            </Panel>
          </div>
        ) : (
          <EmptyState title={t("noRulesTitle")} description={t("noRulesBuild")} headingLevel={2} action={<Button variant="primary" onClick={add}><Plus aria-hidden className="size-4" />{t("newRule")}</Button>} />
        )}
      </div>
      <History open={history} onClose={() => setHistory(false)} volcano={volcano.id} current={entry.version} canWrite={canWrite} dirty={!!draft} />
      <Dialog
        open={saving}
        title={t("saveTitle", { volcano: volcano.display_name })}
        description={t("saveBody", { n: rules.length, v: entry.version + 1 })}
        onClose={() => {
          setSaving(false);
          put.reset();
        }}
        footer={
          <>
            <Button onClick={() => setSaving(false)}>{t("cancel")}</Button>
            {conflict ? (
              <Button
                variant="primary"
                onClick={() => {
                  setSaving(false);
                  setDraft(null);
                  put.reset();
                  reload();
                }}
              >
                {t("reloadDiscard")}
              </Button>
            ) : (
              <Button form="fc-save-rules" type="submit" variant="primary" loading={put.isPending}>
                {t("saveRules")}
              </Button>
            )}
          </>
        }
      >
        <SaveForm
          onSave={(note) =>
            put.mutate(
              { volcano: volcano.id, version: entry.version, doc: { rules: rules.map((r) => cleanRule(r, inputs.kinds)) }, note },
              {
                onSuccess: (e) => {
                  notify({ type: "success", header: t("rulesSaved", { v: e.version }) });
                  setDraft(null);
                  setSaving(false);
                },
              },
            )
          }
        />
        {put.error ? <div className="mt-3">{conflict ? <p className="text-sm text-bad" role="alert">{t("saveConflict")}</p> : <ErrorState error={put.error} />}</div> : null}
      </Dialog>
      <ConfirmDialog
        open={del}
        title={t("deleteRuleTitle", { name: rule?.display_name ?? "" })}
        description={items[idx]?.fresh ? t("deleteRuleBody") : t("deleteRuleBodySaved")}
        confirmLabel={t("deleteRule")}
        onCancel={() => setDel(false)}
        onConfirm={() => {
          setDraft(items.filter((_, i) => i !== idx));
          setSel(Math.max(0, idx - 1));
          setDel(false);
        }}
      />
    </FcPage>
  );
}

function RuleItem({ rule, live, selected, onSelect }: { rule: Criterion; live?: RuleState; selected: boolean; onSelect: () => void }) {
  const t = useFT();
  const state = ruleState(rule, live);
  return (
    <li>
      <button type="button" aria-pressed={selected} onClick={onSelect} className={clsx("flex w-full items-baseline gap-2 rounded-lg px-2 py-2 text-start", selected ? "bg-accent-soft" : "hover:bg-surface-2")}>
        <span aria-hidden className={clsx("size-2.5 shrink-0 rounded-full", STATE_DOT[state])} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-medium text-fg">{rule.display_name || rule.id}</span>
          <span className="block text-xs text-fg-muted">
            <span className={state === "firing" ? "font-medium text-bad" : undefined}>{t(`state_${state}`)}</span> · {t(`sev_${rule.severity}`)}
          </span>
          {live && <span className="block text-xs text-fg-muted">{live.last_fired_at ? t("lastFired", { at: shortInZone(live.last_fired_at) }) : t("neverFired")}</span>}
        </span>
      </button>
    </li>
  );
}

function SaveForm({ onSave }: { onSave: (note: string) => void }) {
  const t = useFT();
  const [note, setNote] = useState("");
  return (
    <form
      id="fc-save-rules"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(note.trim());
      }}
    >
      <Field label={t("saveNote")} hint={t("saveNoteHint")}>
        <Textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </form>
  );
}
