import { useId, useState } from "react";
import { clsx } from "clsx";
import { useT } from "@openkaldera/app-sdk";
import { useIamGroups, useIamUsers, usePlatformPermissions } from "@openkaldera/sdk";
import { Field, Input, Select } from "@openkaldera/ui";
import { accessMessages } from "./messages";
import { buildResource, pickResource, PICKABLE_TYPES, resourceFields, type PickedResource, type ResourceResult } from "./model";

type Key = keyof (typeof accessMessages)["en"];

export function useTypeLabel() {
  const t = useT(accessMessages);
  return (type: string) => (`rtype_${type}` in accessMessages.en ? t(`rtype_${type}` as Key) : type);
}

/** Picks a resource by its type and ids, or by its full name: each fills in the other. */
export function ResourcePicker({ value, onChange, error }: { value: PickedResource; onChange: (v: PickedResource) => void; error?: string | null }) {
  const t = useT(accessMessages);
  const typeLabel = useTypeLabel();
  const [typed, setTyped] = useState<string | null>(null);
  const fields = resourceFields(value.type);
  const result: ResourceResult = buildResource(value);
  const name = "name" in result ? result.name : "";
  const type = (text: string) => {
    setTyped(text);
    // A name that is not one leaves nothing picked, so that no role is given on the resource picked before it.
    onChange(pickResource(text) ?? { type: "", ids: {} });
  };
  const pick = (v: PickedResource) => {
    setTyped(null);
    onChange(v);
  };
  const wrongName = !!typed && !pickResource(typed);
  const problem = "error" in result ? (error ?? (result.error === "missing" ? t("resourceMissing", { field: typeLabel(result.field ?? "") }) : t("resourceInvalid"))) : null;
  return (
    <fieldset className="flex min-w-0 flex-wrap items-start gap-3">
      <legend className="sr-only">{t("resource")}</legend>
      <div className="w-44 max-sm:w-full">
        <Field label={t("resourceType")}>
          <Select value={value.type} placeholder={t("resourceChoose")} onChange={(e) => pick({ type: e.target.value, ids: {} })} options={PICKABLE_TYPES.map((x) => ({ value: x, label: typeLabel(x) }))} />
        </Field>
      </div>
      {fields.map((f) => (
        <div key={f} className="min-w-32 flex-1">
          <Field label={typeLabel(f)}>
            <Input value={value.ids[f] ?? ""} onChange={(e) => pick({ ...value, ids: { ...value.ids, [f]: e.target.value } })} autoComplete="off" />
          </Field>
        </div>
      ))}
      <div className="min-w-64 flex-[3]">
        <Field label={t("resourceName")} error={wrongName ? t("resourceInvalid") : null}>
          <Input value={typed ?? name} onChange={(e) => type(e.target.value)} placeholder={t("resourcePastePlaceholder")} autoComplete="off" spellCheck={false} invalid={wrongName} className="font-mono text-xs" />
        </Field>
        <p className={clsx("mt-1 text-xs", error ? "text-bad" : "text-fg-muted")} aria-live="polite">
          {!wrongName && problem}
        </p>
      </div>
    </fieldset>
  );
}

/** A principal typed or picked from people and groups (listed for those who may list them). */
export function PrincipalField({ label, hint, value, onChange, error, placeholder }: { label: string; hint?: string; value: string; onChange: (v: string) => void; error?: string | null; placeholder?: string }) {
  const id = useId();
  const perms = usePlatformPermissions(["iam.users.list", "iam.groups.list"]);
  const users = useIamUsers(perms.can("iam.users.list"));
  const groups = useIamGroups(perms.can("iam.groups.list"));
  const options = [...(users.data ?? []).map((u) => ({ value: `user:${u.email}`, label: u.display_name })), ...(groups.data ?? []).map((g) => ({ value: `group:${g.id}`, label: g.display_name }))];
  return (
    <>
      <Field label={label} hint={hint} error={error}>
        <Input value={value} onChange={(e) => onChange(e.target.value)} list={options.length ? `${id}-list` : undefined} autoComplete="off" placeholder={placeholder} invalid={!!error} />
      </Field>
      {options.length > 0 && (
        <datalist id={`${id}-list`}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </datalist>
      )}
    </>
  );
}
