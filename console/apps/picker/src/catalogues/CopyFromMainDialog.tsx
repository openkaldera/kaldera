/** Starts a catalogue from real cases: a period of main, copied with its picks. */
import { useState } from "react";
import { useDisplayZone, useLocale, useNotify, useT, zoneLabel } from "@openkaldera/app-sdk";
import { Button, Checkbox, Dialog, ErrorState, Field, Input, MultiSelect, Select } from "@openkaldera/ui";
import { MAIN, STATUSES, typeInfo, useCopyToCatalogue, useEventTypes, useVolcanoes, type Catalogue } from "../api";
import { pickerMessages } from "../messages";
import { zonedDate, zonedMidnight } from "../shared/range/range";
import { volcanoesOf } from "./current";

export function CopyFromMainDialog({ open, onClose, c }: { open: boolean; onClose: () => void; c: Catalogue }) {
  const t = useT(pickerMessages);
  const locale = useLocale();
  const notify = useNotify();
  const types = useEventTypes();
  const volcanoes = useVolcanoes();
  const covered = volcanoesOf(volcanoes.data, c);
  const copy = useCopyToCatalogue();
  const [volcano, setVolcano] = useState("");
  const v = covered.find((x) => x.id === volcano) ?? covered[0];
  const tz = useDisplayZone(v?.timezone);
  const today = zonedDate(Date.now(), tz);
  const [from, setFrom] = useState(() => zonedDate(Date.now() - 7 * 86_400_000, tz));
  const [to, setTo] = useState(today);
  const [picked, setPicked] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>(["confirmed", "reviewed", "final"]);
  const close = () => {
    copy.reset();
    onClose();
  };
  const ok = !!v && from <= to;
  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("copyFromMainTitle")}
      description={t("copyFromMainBody")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>{t("cancel")}</Button>
          <Button
            variant="primary"
            loading={copy.isPending}
            disabled={!ok}
            onClick={() =>
              copy.mutate(
                {
                  target: c.id,
                  request: {
                    from_catalogue: MAIN,
                    filter: { volcano: v!.id, types: picked, statuses, start: new Date(zonedMidnight(from, tz)).toISOString(), end: new Date(zonedMidnight(to, tz) + 86_400_000).toISOString() },
                  },
                },
                {
                  onSuccess: (ids) => {
                    notify({ type: "success", header: t("copiedCount", { count: ids.length }), content: c.display_name || c.id });
                    close();
                  },
                },
              )
            }
          >
            {t("copyRun")}
          </Button>
        </>
      }
    >
      <div className="grid gap-[var(--d-gap)] sm:grid-cols-2">
        {covered.length > 1 && (
          <div className="sm:col-span-2">
            <Field label={t("copyVolcano")}>
              <Select value={v?.id ?? ""} onChange={(e) => setVolcano(e.target.value)} options={covered.map((x) => ({ value: x.id, label: x.display_name }))} />
            </Field>
          </div>
        )}
        <Field label={`${t("copyFrom")} (${zoneLabel(tz)})`}>
          <Input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={`${t("copyTo")} (${zoneLabel(tz)})`}>
          <Input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("copyTypes")}>
            <MultiSelect
              label={t("copyTypes")}
              options={(types.data ?? []).filter((x) => x.active).map((x) => ({ value: x.code, label: `${x.code} · ${typeInfo(types.data, x.code, locale).name}`, color: x.color }))}
              value={picked}
              onChange={setPicked}
              empty={t("copyAllTypes")}
            />
          </Field>
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-xs font-medium text-fg">{t("copyStatuses")}</legend>
          <div className="flex flex-wrap gap-x-[var(--d-gap)] gap-y-1">
            {STATUSES.map((s) => (
              <Checkbox key={s} checked={statuses.includes(s)} onChange={(on) => setStatuses((l) => (on ? [...l, s] : l.filter((x) => x !== s)))}>{t(`status.${s}` as "status.final")}</Checkbox>
            ))}
          </div>
        </fieldset>
        {copy.isError && <div className="sm:col-span-2"><ErrorState error={copy.error} /></div>}
      </div>
    </Dialog>
  );
}
