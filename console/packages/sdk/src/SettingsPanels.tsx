import { createContext, Fragment, useContext, useState, type ChangeEvent, type ReactNode } from "react";
import { Download, History, Save, Upload } from "lucide-react";
import { useT } from "@openkaldera/i18n";
import { Badge, Button, Dialog, ErrorState, Field, Flashbar, Input, Loading } from "@openkaldera/ui";
import { formatDateTime } from "./format";
import { sdkMessages } from "./messages";
import { downloadSettings, importSettings, useImportSettingsDoc, useRollbackSettingsDoc, useOwnVersion, useSettingsDocHistory, type SettingsDiff, type SettingsEntry } from "./settingsDocs";
import { useHasUnsaved, useUnsaved } from "./unsaved";

export type SettingsNotice = { type: "success" | "error"; header: string; content?: string };

const show = (v: unknown) => (v === undefined || v === null ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Export and Import (with a dry-run diff before anything is written) for one service's settings. */
export function SettingsTransfer({
  base,
  filename,
  canImport,
  importReason,
  onNotice,
}: {
  base: string;
  filename: string;
  canImport: boolean;
  importReason?: string;
  onNotice: (n: SettingsNotice) => void;
}) {
  const t = useT(sdkMessages);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => downloadSettings(base, filename).catch((e: Error) => onNotice({ type: "error", header: t("settingsExportFailed"), content: e.message }))}>
        <Download aria-hidden className="size-4" />
        {t("settingsExport")}
      </Button>
      <Button onClick={() => setOpen(true)} disabled={!canImport} disabledReason={canImport ? undefined : importReason}>
        <Upload aria-hidden className="size-4" />
        {t("settingsImport")}
      </Button>
      {open && <ImportDialog base={base} onClose={() => setOpen(false)} onNotice={onNotice} />}
    </>
  );
}

function ImportDialog({ base, onClose, onNotice }: { base: string; onClose: () => void; onNotice: (n: SettingsNotice) => void }) {
  const t = useT(sdkMessages);
  const [body, setBody] = useState<string | null>(null);
  const [diff, setDiff] = useState<SettingsDiff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const apply = useImportSettingsDoc(base);
  const changed = diff?.scopes.filter((s) => s.status !== "unchanged") ?? [];
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    setDiff(null);
    setError(null);
    setBody(f ? await f.text() : null);
  };
  const check = async () => {
    if (!body) return;
    setChecking(true);
    setError(null);
    try {
      setDiff(await importSettings(base, body, true));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  };
  return (
    <Dialog
      open
      size="xl"
      title={t("settingsImportTitle")}
      description={t("settingsImportHint")}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("settingsCancel")}
          </Button>
          {diff ? (
            <Button
              variant="primary"
              loading={apply.isPending}
              disabled={changed.length === 0}
              disabledReason={changed.length === 0 ? t("settingsNothing") : undefined}
              onClick={() =>
                body &&
                apply.mutate(body, {
                  onSuccess: () => (onNotice({ type: "success", header: t("settingsApplied", { count: changed.length }) }), onClose()),
                  onError: (e) => setError(e.message),
                })
              }
            >
              {t("settingsApply", { count: changed.length })}
            </Button>
          ) : (
            <Button variant="primary" loading={checking} disabled={!body} disabledReason={body ? undefined : t("settingsChooseFile")} onClick={() => void check()}>
              {t("settingsCheck")}
            </Button>
          )}
        </div>
      }
    >
      <Field label={t("settingsFile")}>
        <Input type="file" accept=".json,application/json" onChange={(e) => void onFile(e)} />
      </Field>
      {error && (
        <div className="mt-4">
          <Flashbar tone="bad" title={t("settingsImportFailed")}>
            {error}
          </Flashbar>
        </div>
      )}
      {diff && (
        <ul className="mt-4 flex flex-col gap-3">
          {diff.scopes.map((s) => (
            <li key={s.scope}>
              <div className="flex items-center gap-2 text-sm font-semibold">
                <span className="font-mono">{s.scope}</span>
                <Badge tone={s.status === "unchanged" ? "neutral" : s.status === "added" ? "ok" : "warn"}>{t(`settingsStatus_${s.status}`)}</Badge>
              </div>
              {s.changes.length > 0 && (
                <ul className="mt-1 flex flex-col gap-0.5 font-mono text-xs">
                  {s.changes.slice(0, 40).map((c) => (
                    <li key={c.path} className="break-all">
                      <span className="text-fg-muted">{c.path}</span> {show(c.old)} → <span className="text-fg">{show(c.new)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

/** A History button that opens a scope's versions with Restore. */
export function SettingsHistoryButton({
  base,
  scope,
  label,
  current,
  canRollback,
  onNotice,
}: {
  base: string;
  scope: string;
  label?: string;
  current: number;
  canRollback: boolean;
  onNotice: (n: SettingsNotice) => void;
}) {
  const t = useT(sdkMessages);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <History aria-hidden className="size-4" />
        {t("settingsHistory")}
      </Button>
      {open && <HistoryDialog base={base} scope={scope} label={label ?? scope} current={current} canRollback={canRollback} onNotice={onNotice} onClose={() => setOpen(false)} />}
    </>
  );
}

function HistoryDialog({
  base,
  scope,
  label,
  current,
  canRollback,
  onNotice,
  onClose,
}: {
  base: string;
  scope: string;
  label: string;
  current: number;
  canRollback: boolean;
  onNotice: (n: SettingsNotice) => void;
  onClose: () => void;
}) {
  const t = useT(sdkMessages);
  const q = useSettingsDocHistory(base, scope);
  const rollback = useRollbackSettingsDoc(base);
  return (
    <Dialog open title={t("settingsHistoryTitle", { scope: label })} description={t("settingsHistoryHint")} onClose={onClose}>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <ol className="flex flex-col divide-y divide-line">
          {q.data.versions.map((v) => (
            <li key={v.version} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <div className="font-medium">
                  {t("settingsVersion", { version: v.version })}
                  {v.doc === null && <span className="ml-2 text-fg-muted">{t("settingsRemovedVersion")}</span>}
                </div>
                <div className="text-fg-muted">{t("settingsVersionWho", { who: v.updated_by, when: formatDateTime(v.updated_at), note: v.note ? ` · ${v.note}` : "" })}</div>
              </div>
              {v.version === current ? (
                <Badge tone="ok">{t("settingsCurrent")}</Badge>
              ) : (
                canRollback &&
                v.doc !== null && (
                  <Button
                    size="sm"
                    loading={rollback.isPending && rollback.variables?.to === v.version}
                    onClick={() =>
                      rollback.mutate(
                        { scope, to: v.version, version: current },
                        {
                          onSuccess: () => (onNotice({ type: "success", header: t("settingsRestored", { version: v.version }) }), onClose()),
                          onError: (e) => onNotice({ type: "error", header: t("settingsRestoreFailed"), content: e.message }),
                        },
                      )
                    }
                  >
                    {t("settingsRestore")}
                  </Button>
                )
              )}
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}

/** A version someone else saved (or the removal, when `entry` is null) while an editor had unsaved changes: take it, or keep the changes on top of it. */
export type NewerSettings = { entry: Pick<SettingsEntry, "version" | "updated_by"> | null; take: () => void; keep: () => void };
const NewerContext = createContext<NewerSettings | null>(null);

/**
 * Holds the entry an editor started from. When someone else saves a newer version, an editor without changes starts
 * again from it; one with unsaved changes stays, and its save bar asks which to go on with. The same goes for a
 * scope someone removed: kept changes are saved as a new document.
 */
export function SettingsDraft<E extends SettingsEntry | undefined>({ base, entry, children }: { base: string; entry: E; children: (entry: E) => ReactNode }) {
  const dirty = useHasUnsaved("view");
  const [held, setHeld] = useState({ entry, key: 0, own: 0 });
  const own = useOwnVersion(base, entry?.scope ?? held.entry?.scope);
  const from = held.entry?.version ?? 0;
  const sameScope = !held.entry || !entry || held.entry.scope === entry.scope;
  const moved = !sameScope || from !== (entry?.version ?? 0);
  const kept = moved && sameScope && dirty && own <= Math.max(from, held.own);
  const take = () => setHeld({ entry, key: held.key + 1, own });
  if (moved && !kept) take();
  const keep = () => setHeld({ entry: entry?.version ? entry : { ...held.entry!, version: 0 }, key: held.key, own });
  const newer = kept ? { entry: entry?.version ? entry : null, take, keep } : null;
  return (
    <NewerContext.Provider value={newer}>
      <Fragment key={held.key}>{children(held.entry)}</Fragment>
    </NewerContext.Provider>
  );
}

/** The bar under an edited document: how many changes, why, Save and Discard. */
export function SettingsSaveBar({
  changes,
  saving,
  can,
  reason,
  onSave,
  onReset,
  reach,
  newer: given,
}: {
  changes: number;
  saving: boolean;
  can: boolean;
  reason?: string;
  onSave: (note: string) => void;
  onReset: () => void;
  /** "page" when the draft outlives a change of view, such as picking another volcano. */
  reach?: "view" | "page";
  /** For a draft kept outside SettingsDraft, which otherwise says this itself. */
  newer?: NewerSettings | null;
}) {
  const t = useT(sdkMessages);
  const [note, setNote] = useState("");
  const dirty = changes > 0;
  useUnsaved(dirty, reach);
  const outer = useContext(NewerContext);
  const newer = reach === "page" ? (given ?? null) : outer;
  const blocked = !can ? reason : newer ? t("settingsNewerFirst") : dirty ? undefined : t("settingsNothingToSave");
  return (
    <div className="sticky bottom-0 z-10 -mx-1 mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface px-4 py-3 shadow-float">
      {newer && (
        <div role="alert" className="flex w-full flex-wrap items-center gap-3 border-b border-line pb-3 text-sm">
          <p className="min-w-48 flex-1">
            <strong className="font-medium text-warn">{newer.entry ? t("settingsNewer", { who: newer.entry.updated_by, version: newer.entry.version }) : t("settingsGone")}</strong>{" "}
            {newer.entry ? t("settingsNewerBody") : t("settingsGoneBody")}
          </p>
          <Button size="sm" onClick={newer.take}>{newer.entry ? t("settingsNewerTake", { version: newer.entry.version }) : t("settingsReset")}</Button>
          <Button size="sm" onClick={newer.keep}>{t("settingsNewerKeep")}</Button>
        </div>
      )}
      {dirty ? (
        <>
          <span className="text-sm font-medium text-warn">{t("settingsUnsaved", { count: changes })}</span>
          <div className="min-w-48 flex-1">
            <Field label={t("settingsNote")}>
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
          </div>
          <Button variant="ghost" onClick={onReset}>
            {t("settingsReset")}
          </Button>
        </>
      ) : (
        <span className="me-auto self-center text-sm text-fg-muted">{t("settingsAllSaved")}</span>
      )}
      <Button variant="primary" loading={saving} disabled={!can || !dirty || !!newer} disabledReason={blocked} onClick={() => (onSave(note), setNote(""))}>
        <Save aria-hidden className="size-4" />
        {t("settingsSave")}
      </Button>
    </div>
  );
}
