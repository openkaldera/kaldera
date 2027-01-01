import { useState } from "react";
import { EllipsisVertical, Upload } from "lucide-react";
import { formatBytes, useDisplayZone, useInputZone, useNotify } from "@openkaldera/app-sdk";
import { typedNumber } from "@openkaldera/registry";
import { Badge, Button, buttonClass, ConfirmDialog, Dialog, EmptyState, ErrorNote, ErrorState, FormField, Input, Loading, Menu, Panel, Select, Textarea, type MenuItem } from "@openkaldera/ui";
import { METHODS, useDeleteSurvey, useSurveys, useUpdateSurvey, useUploadSurvey, type Survey, type SurveyMeta, type Volcano } from "./api";
import { useTT } from "./messages";
import { day, one } from "./texts";

type Open = { do: "upload" } | { do: "edit" | "exclude" | "delete"; survey: Survey };

export function Surveys({ v, canEdit, canDelete }: { v: Volcano; canEdit: boolean; canDelete: boolean }) {
  const t = useTT();
  const notify = useNotify();
  const q = useSurveys(v.id);
  const update = useUpdateSurvey();
  const remove = useDeleteSurvey();
  const [open, setOpen] = useState<Open | null>(null);
  const [why, setWhy] = useState("");
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Loading label={t("loading")} />;
  const add = canEdit && <Button variant="primary" onClick={() => setOpen({ do: "upload" })}><Upload aria-hidden className="size-4" />{t("uploadMap")}</Button>;
  const ask = (next: Open) => {
    update.reset();
    remove.reset();
    setWhy("");
    setOpen(next);
  };
  const close = () => setOpen(null);
  const items = (s: Survey): MenuItem[] => [
    ...(canEdit ? [
      { key: "edit", label: t("edit"), onSelect: () => ask({ do: "edit", survey: s }) },
      s.excluded ? { key: "use", label: t("useAgain"), onSelect: () => update.mutate({ id: s.id, excluded: "" }, { onSuccess: () => notify({ type: "success", header: t("inUseAgain") }) }) } : { key: "out", label: t("takeOut"), onSelect: () => ask({ do: "exclude", survey: s }) },
    ] : []),
    ...(canDelete ? [{ key: "delete", label: t("delete"), danger: true, onSelect: () => ask({ do: "delete", survey: s }) }] : []),
  ];
  const all = [...q.data.surveys].reverse();
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-measure text-sm text-fg-muted">{t("mapsHint")}</p>
        {all.length > 0 && add}
      </div>
      <ErrorNote error={open ? null : update.error} />
      {all.length === 0 && <EmptyState title={t("noMaps")} description={t("noMapsBody")} headingLevel={2} action={add} />}
      {(["ground", "dome"] as const).map((kind) => {
        const list = all.filter((s) => s.kind === kind);
        if (all.length === 0) return null;
        return (
          <Panel key={kind} title={t(`maps_${kind}`)}>
            <p className="type-measure px-4 pb-2 text-sm text-fg-muted">{t(kind === "ground" ? (list.length ? "groundHint" : "groundNone") : "domeHint")}</p>
            {list.length > 0 && <Table label={t(`maps_${kind}`)} list={list} v={v} items={items} />}
          </Panel>
        );
      })}
      {open?.do === "upload" && <SurveyDialog v={v} was={null} onClose={close} />}
      {open?.do === "edit" && <SurveyDialog v={v} was={open.survey} onClose={close} />}
      {open?.do === "exclude" && (
        <ConfirmDialog
          open tone="primary" title={t("takeOutTitle", { title: open.survey.title })} description={t("takeOutBody")} confirmLabel={t("takeOut")} confirmDisabledReason={why.trim() ? undefined : t("errRequired")} busy={update.isPending} error={update.error}
          onCancel={close} onConfirm={() => update.mutate({ id: open.survey.id, excluded: why.trim() }, { onSuccess: () => { notify({ type: "success", header: t("takenOut") }); close(); } })}
        >
          <FormField label={t("why")} constraintText={t("whyHint")} stretch><Input value={why} maxLength={500} onChange={(e) => setWhy(e.target.value)} /></FormField>
        </ConfirmDialog>
      )}
      {open?.do === "delete" && (
        <ConfirmDialog
          open title={t("deleteTitle", { title: open.survey.title })} description={t("deleteBody")} confirmLabel={t("delete")} busy={remove.isPending} error={remove.error}
          onCancel={close} onConfirm={() => remove.mutate(open.survey.id, { onSuccess: () => { notify({ type: "success", header: t("deleted") }); close(); } })}
        />
      )}
    </div>
  );
}

function Table({ label, list, v, items }: { label: string; list: Survey[]; v: Volcano; items: (s: Survey) => MenuItem[] }) {
  const t = useTT();
  const zone = useDisplayZone();
  const head = "whitespace-nowrap px-2 py-1.5 font-medium first:ps-4 last:pe-4";
  const cell = "px-2 py-2 tabular-nums first:ps-4 last:pe-4";
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto pb-2">
      <table className="w-full text-sm">
        <caption className="sr-only">{label}</caption>
        <thead className="text-xs text-fg-muted">
          <tr>
            <th scope="col" className={`${head} text-left`}>{t("titleField")}</th>
            <th scope="col" className={`${head} text-left`}>{t("surveyedAt")}</th>
            <th scope="col" className={`${head} text-left`}>{t("method")}</th>
            <th scope="col" className={`${head} text-right`}>{t("cellSize")}</th>
            <th scope="col" className={`${head} text-right`}>{t("accuracy")}</th>
            <th scope="col" className={`${head} text-right`}>{t("file")}</th>
            <th scope="col" className={`${head} text-left`}>{t("state")}</th>
            <td />
          </tr>
        </thead>
        <tbody>
          {list.map((s) => {
            const menu = items(s);
            return (
              <tr key={s.id} className="border-t border-line align-top">
                <th scope="row" className={`${cell} min-w-40 text-left font-medium`}>{s.title}{s.note && <span className="block text-xs font-normal text-fg-muted">{s.note}</span>}</th>
                <td className={`${cell} whitespace-nowrap`}>{day(s.surveyed_at, zone)}</td>
                <td className={cell}>{t(`method_${s.method}`)}</td>
                <td className={`${cell} whitespace-nowrap text-right`}>{`${one(s.step_m)} m`}</td>
                <td className={`${cell} whitespace-nowrap text-right`}>{`± ${s.accuracy_m} m`}</td>
                <td className={`${cell} whitespace-nowrap text-right`}>{formatBytes(s.file_bytes)}</td>
                <td className={cell}>
                  {s.excluded ? <><Badge tone="neutral">{t("out")}</Badge><span className="mt-0.5 block text-xs text-fg-muted">{s.excluded}</span></> : s.kind === "dome" || v.ground_map === s.id ? <Badge tone="ok">{t("inUse")}</Badge> : <Badge tone="neutral">{t("older")}</Badge>}
                </td>
                <td className={`${cell} text-right`}>{menu.length > 0 && <Menu label={t("actionsFor", { title: s.title })} items={menu} className={buttonClass("ghost", "sm", true)}><EllipsisVertical aria-hidden className="size-4" /></Menu>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SurveyDialog({ v, was, onClose }: { v: Volcano; was: Survey | null; onClose: () => void }) {
  const t = useTT();
  const notify = useNotify();
  const zone = useInputZone();
  const upload = useUploadSurvey(v.id);
  const update = useUpdateSurvey();
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<Survey["kind"]>(was?.kind ?? "dome");
  const [title, setTitle] = useState(was?.title ?? "");
  const [at, setAt] = useState(was ? zone.show(Date.parse(was.surveyed_at)) : "");
  const [method, setMethod] = useState<Survey["method"]>(was?.method ?? "drone");
  const [accuracy, setAccuracy] = useState(was ? String(was.accuracy_m) : "");
  const [note, setNote] = useState(was?.note ?? "");
  const [tried, setTried] = useState(false);
  const time = zone.iso(at);
  const metres = typedNumber(accuracy);
  const good = metres !== null && metres >= 0.01 && metres <= 100;
  const submit = () => {
    setTried(true);
    if ((!was && !file) || !title.trim() || !time || !good) return;
    const meta: SurveyMeta = { kind, title: title.trim(), surveyed_at: time, method, accuracy_m: metres, note: note.trim() };
    const done = (header: string) => ({ onSuccess: () => { notify({ type: "success", header }); onClose(); } });
    if (was) update.mutate({ id: was.id, title: meta.title, surveyed_at: time, method, accuracy_m: metres, note: meta.note }, done(t("mapSaved")));
    else upload.mutate({ file: file!, meta }, done(t("mapUploaded")));
  };
  return (
    <Dialog
      open title={was ? t("editTitle", { title: was.title }) : t("uploadMap")} description={was ? undefined : t("uploadBody")} onClose={onClose}
      footer={<><Button onClick={onClose}>{t("cancel")}</Button><Button variant="primary" loading={upload.isPending || update.isPending} onClick={submit}>{t(was ? "saveMap" : "upload")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        {!was && (
          <>
            <FormField label={t("fileField")} constraintText={t("fileHint")} errorText={tried && !file ? t("errRequired") : null}>
              <Input type="file" accept=".tif,.tiff,image/tiff" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title) setTitle(f.name.replace(/\.tiff?$/i, "").slice(0, 120)); }} />
            </FormField>
            <FormField label={t("useFor")}>
              <Select value={kind} onChange={(e) => setKind(e.target.value as Survey["kind"])} options={[{ value: "dome", label: t("useFor_dome") }, { value: "ground", label: t("useFor_ground") }]} />
            </FormField>
          </>
        )}
        <FormField label={t("titleField")} errorText={tried && !title.trim() ? t("errRequired") : null}><Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={zone.label(t("surveyedAt"))} errorText={tried && !time ? t("errTime") : null}><Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></FormField>
          <FormField label={t("method")}><Select value={method} onChange={(e) => setMethod(e.target.value as Survey["method"])} options={METHODS.map((m) => ({ value: m, label: t(`method_${m}`) }))} /></FormField>
          <FormField label={t("accuracyField")} constraintText={t("accuracyHint")} errorText={tried && !good ? t("errRange", { low: "0.01", high: "100" }) : null}><Input inputMode="decimal" value={accuracy} onChange={(e) => setAccuracy(e.target.value)} /></FormField>
        </div>
        <FormField label={t("note")}><Textarea rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></FormField>
        <ErrorNote error={upload.error ?? update.error} />
      </div>
    </Dialog>
  );
}
