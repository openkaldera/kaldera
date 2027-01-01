import { useState } from "react";
import { useT } from "@openkaldera/app-sdk";
import { useVolcanoList } from "@openkaldera/registry";
import { Button, Checkbox, Dialog, ErrorNote, FormField, Input, MultiSelect, Select, Textarea } from "@openkaldera/ui";
import { messages } from "../messages";
import { SEVERITIES, useSaveEndpoint, type Endpoint, type EventType } from "./api";
import { eventText, GROUPS, groupPattern, toggleType, wants } from "./model";

const EXAMPLE = "https://example.org/kaldera";
const isUrl = (v: string) => {
  try {
    return /^https?:$/.test(new URL(v).protocol) && !/\s/.test(v);
  } catch {
    return false;
  }
};

export function EndpointDialog({ was, types, onClose, onSaved }: { was: Endpoint | null; types: EventType[]; onClose: () => void; onSaved: (e: Endpoint) => void }) {
  const t = useT(messages);
  const save = useSaveEndpoint(was);
  const { volcanoes = [] } = useVolcanoList();
  const [name, setName] = useState(was?.display_name ?? "");
  const [url, setUrl] = useState(was?.url ?? "");
  const [chosen, setChosen] = useState<string[]>(was?.types ?? [groupPattern("alarms")]);
  const [where, setWhere] = useState<string[]>(was?.volcanoes ?? []);
  const [severity, setSeverity] = useState<Endpoint["min_severity"]>(was?.min_severity ?? "");
  const [note, setNote] = useState(was?.note ?? "");
  const [tried, setTried] = useState(false);
  const submit = () => {
    setTried(true);
    if (!name.trim() || !isUrl(url.trim()) || chosen.length === 0) return;
    save.mutate({ display_name: name.trim(), url: url.trim(), types: chosen, volcanoes: where, min_severity: severity, note: note.trim() }, { onSuccess: onSaved });
  };
  return (
    <Dialog
      open size="xl" title={was ? t("editEndpoint", { name: was.display_name }) : t("addEndpoint")} description={was ? undefined : t("addEndpointBody")} onClose={onClose}
      footer={<><Button onClick={onClose}>{t("cancel")}</Button><Button variant="primary" loading={save.isPending} onClick={submit}>{t(was ? "save" : "addEndpoint")}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <FormField label={t("endpointName")} errorText={tried && !name.trim() ? t("errRequired") : null} stretch><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></FormField>
        <FormField label={t("endpointUrl")} constraintText={t("endpointUrlHint")} errorText={tried && !isUrl(url.trim()) ? t("errUrl") : null} stretch>
          <Input type="url" value={url} maxLength={500} placeholder={EXAMPLE} spellCheck={false} className="font-mono" onChange={(e) => setUrl(e.target.value)} />
        </FormField>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-semibold text-fg">{t("whichEvents")}</legend>
          {GROUPS.map((g) => {
            const list = types.filter((x) => x.group === g);
            const all = chosen.includes(groupPattern(g));
            return (
              <div key={g} className="rounded-lg bg-surface-2 p-3">
                <Checkbox checked={all} onChange={(on) => setChosen([...chosen.filter((p) => !list.some((x) => x.type === p) && p !== groupPattern(g)), ...(on ? [groupPattern(g)] : [])])}><span className="font-medium">{t(`allOf_${g}`)}</span></Checkbox>
                <div className="mt-2 grid gap-1.5 ps-6 sm:grid-cols-2">
                  {list.map((x) => <Checkbox key={x.type} checked={wants(chosen, x.type)} disabled={all} onChange={(on) => setChosen(toggleType(chosen, x.type, on))}>{eventText(t, x.type)}</Checkbox>)}
                </div>
              </div>
            );
          })}
          {tried && chosen.length === 0 && <p role="alert" className="text-sm text-bad">{t("errEvents")}</p>}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("onlyVolcanoes")} constraintText={t("onlyVolcanoesHint")}>
            <MultiSelect label={t("onlyVolcanoes")} empty={t("allVolcanoes")} options={volcanoes.map((v) => ({ value: v.id, label: v.name }))} value={where} onChange={setWhere} />
          </FormField>
          <FormField label={t("minSeverity")}>
            <Select value={severity} onChange={(e) => setSeverity(e.target.value as Endpoint["min_severity"])} options={[{ value: "", label: t("anySeverity") }, ...SEVERITIES.map((x) => ({ value: x, label: t(`severity_${x}`) }))]} />
          </FormField>
        </div>
        <FormField label={t("endpointNote")} constraintText={t("endpointNoteHint")} stretch><Textarea rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /></FormField>
        <ErrorNote error={save.error} />
      </div>
    </Dialog>
  );
}
