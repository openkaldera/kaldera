import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { clsx } from "clsx";
import { Clock, Layers, UsersRound } from "lucide-react";
import { dayEnd, formatDateTime, useInputZone, useT } from "@openkaldera/app-sdk";
import { shareableRoles, useAccessLabels } from "@openkaldera/registry";
import { ApiError, PLATFORM_NAME, useApplyPreset, useChangeBindings, usePermissions, usePlatformPermissions, usePresets, usePrincipalBindings, type Preset } from "@openkaldera/sdk";
import { Badge, Button, Container, Dialog, EmptyState, ErrorState, Field, Input, ListFilter, Loading, Pager, Select, Table, Td, textMatches, Textarea, Th, usePaged } from "@openkaldera/ui";
import { accessMessages } from "./messages";
import { bindingsByResource, buildResource, presetParams, type PickedResource } from "./model";
import { ResourcePicker } from "./pickers";
import { RoleChip } from "./shared";

const WIDE_ROLES = new Set(["admin", "owner", "reviewer", "analyst", "operator"]);

/**
 * A principal's bindings, one row per role, the platform's first. Roles held through a group say so; the ones given to
 * the principal itself can be withdrawn by an owner of the resource.
 */
export function PrincipalBindings({ principal, title, description, grant = true }: { principal: string; title?: string; description?: string; grant?: boolean }) {
  const t = useT(accessMessages);
  const l = useAccessLabels();
  const bindings = usePrincipalBindings(principal);
  const groups = useMemo(() => bindingsByResource(bindings.data ?? []), [bindings.data]);
  const perms = usePermissions(
    groups.map((g) => g.resource),
    ["iam.bindings.set"],
  );
  const change = useChangeBindings();
  const [granting, setGranting] = useState(false);
  const [presetting, setPresetting] = useState(false);
  const [query, setQuery] = useState("");
  const platform = usePlatformPermissions(["iam.bindings.set"]);
  const all = groups.flatMap((g) => g.grants.map((b) => ({ ...b, resource: g.resource })));
  const rows = query.trim() ? all.filter((b) => textMatches(query.trim(), `${l.resource(b.resource)} ${b.resource} ${l.role(b.role)} ${b.principal}`)) : all;
  const paged = usePaged(rows, query);
  const heading = title ?? t("bindingsOf", { principal });
  let body;
  if (bindings.isPending) body = <Loading label={t("loadingBindings")} />;
  else if (bindings.isError) body = <ErrorState error={bindings.error} onRetry={() => bindings.refetch()} />;
  else if (all.length === 0) body = <EmptyState icon={Layers} title={t("noBindings")} description={t("noBindingsBody")} />;
  else
    body = (
      <>
        <Table label={heading}>
          <thead>
            <tr>
              <Th>{t("resource")}</Th>
              <Th>{t("role")}</Th>
              <Th>{t("colRoleEnds")}</Th>
              <Th>
                <span className="sr-only">{t("colActions")}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {paged.rows.map((b) => {
              const viaGroup = b.principal !== principal && b.principal.startsWith("group:");
              const soon = !!b.valid_until && Date.parse(b.valid_until) - Date.now() <= 7 * 86_400_000;
              return (
                <tr key={`${b.resource} ${b.principal} ${b.role}`}>
                  <Td>
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {l.resource(b.resource)}
                      {b.resource === PLATFORM_NAME && WIDE_ROLES.has(b.role) && <Badge tone="warn">{t("wideRole")}</Badge>}
                    </span>
                    <code className="block max-w-md break-all font-mono text-xs text-fg-muted">{b.resource}</code>
                  </Td>
                  <Td>
                    <RoleChip>{l.role(b.role)}</RoleChip>
                    {viaGroup && (
                      <Link to={`/access/groups/${encodeURIComponent(b.principal.slice(6))}`} className="mt-1 flex items-center gap-1 text-xs text-link hover:underline">
                        <UsersRound aria-hidden className="size-3" />
                        {t("viaGroup", { group: b.principal.slice(6) })}
                      </Link>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {b.valid_until ? (
                      <span className={clsx("inline-flex items-center gap-1", soon && "font-medium text-warn")} title={formatDateTime(b.valid_until)}>
                        {soon && <Clock aria-hidden className="size-3.5" />}
                        {formatDateTime(b.valid_until, { dateStyle: "medium" })}
                      </span>
                    ) : (
                      <span className="text-fg-muted">{t("endsNever")}</span>
                    )}
                  </Td>
                  <Td align="right">
                    {!viaGroup && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabledReason={perms.reason("iam.bindings.set", b.resource)}
                        disabled={change.isPending}
                        aria-label={t("withdrawLabel", { role: l.role(b.role), resource: l.resource(b.resource) })}
                        onClick={() => change.mutate({ withdraw: [{ resource: b.resource, role: b.role, principal }] })}
                      >
                        {t("withdraw")}
                      </Button>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        {all.length > 25 && <Pager {...paged.pager} noun={t("rolesNoun")} />}
      </>
    );
  return (
    <Container
      flush
      title={heading}
      description={description}
      actions={
        <>
          <ListFilter count={all.length} value={query} onChange={setQuery} label={t("searchRoles")} />
          {grant && (
            <>
              <Button size="sm" onClick={() => setPresetting(true)} disabledReason={platform.reason("iam.bindings.set")}>
                {t("applyPreset")}
              </Button>
              <Button size="sm" variant="primary" onClick={() => setGranting(true)}>
                {t("grantRole")}
              </Button>
            </>
          )}
        </>
      }
    >
      {body}
      {change.isError && (
        <p role="alert" className="px-[var(--d-pad)] py-3 text-sm text-bad">
          {t("saveFailed", { reason: change.error.message })}
        </p>
      )}
      {granting && <GrantDialog principal={principal} onClose={() => setGranting(false)} />}
      {presetting && <ApplyPresetDialog principal={principal} onClose={() => setPresetting(false)} />}
    </Container>
  );
}

/** Gives a principal a role on any resource: the resource picker, its roles and an optional end. */
function GrantDialog({ principal, onClose }: { principal: string; onClose: () => void }) {
  const t = useT(accessMessages);
  const l = useAccessLabels();
  const [picked, setPicked] = useState<PickedResource>({ type: "platform", ids: {} });
  const result = buildResource(picked);
  const name = "name" in result ? result.name : undefined;
  const roles = name ? shareableRoles(name) : [];
  const [role, setRole] = useState("viewer");
  const zone = useInputZone();
  const [until, setUntil] = useState("");
  const perms = usePermissions(name, ["iam.bindings.set"]);
  const change = useChangeBindings();
  const chosen = roles.includes(role) ? role : (roles[0] ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name || !chosen) return;
    change.mutate({ grant: [{ resource: name, role: chosen, principal, valid_until: dayEnd(until, zone.zone) }] }, { onSuccess: onClose });
  };
  return (
    <Dialog open onClose={onClose} title={t("grantTitle", { principal })} description={t("grantDescription")}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <ResourcePicker value={picked} onChange={setPicked} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("role")} hint={l.roleHint(chosen) || undefined}>
            <Select value={chosen} onChange={(e) => setRole(e.target.value)} options={roles.map((r) => ({ value: r, label: l.role(r) }))} disabled={roles.length === 0} />
          </Field>
          <Field label={zone.label(t("until"))} hint={t("untilHint")}>
            <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </Field>
        </div>
        {change.isError && (
          <p role="alert" className="text-sm text-bad">
            {t("saveFailed", { reason: change.error.message })}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="primary" loading={change.isPending} disabledReason={!name ? t("resourceInvalid") : perms.reason("iam.bindings.set")}>
            {t("grantRole")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Grants a preset's bindings to a principal in one request, with the lists it takes and an optional end. */
export function ApplyPresetDialog({ principal, preset: initial, onClose }: { principal?: string; preset?: string; onClose: () => void }) {
  const t = useT(accessMessages);
  const presets = usePresets();
  const apply = useApplyPreset();
  const [who, setWho] = useState(principal ?? "");
  const [id, setId] = useState(initial ?? "");
  const [params, setParams] = useState<Record<string, string>>({});
  const zone = useInputZone();
  const [until, setUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  const preset = presets.data?.find((p) => p.id === id);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!preset) return setError(t("presetRequired"));
    if (!who.trim()) return setError(t("principalRequired"));
    const { resources, wrong } = presetParams(preset, params);
    if (wrong.length) return setError(t("presetWrongNames", { names: wrong.join(", ") }));
    apply.mutate(
      { preset: preset.id, principal: who.trim(), resources: Object.keys(resources).length ? resources : undefined, valid_until: dayEnd(until, zone.zone) },
      { onSuccess: onClose, onError: (err) => setError(err instanceof ApiError ? err.message : t("applyFailed")) },
    );
  };
  return (
    <Dialog open onClose={onClose} title={t("applyPresetTitle")} description={t("applyPresetDescription")}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {principal === undefined && (
          <Field label={t("principal")} hint={t("principalHint")}>
            <Input value={who} onChange={(e) => setWho(e.target.value)} autoComplete="off" />
          </Field>
        )}
        <Field label={t("preset")}>
          <Select value={id} onChange={(e) => setId(e.target.value)} placeholder={t("presetChoose")} options={(presets.data ?? []).map((p) => ({ value: p.id, label: p.display_name || p.id }))} />
        </Field>
        {preset && <PresetBindings preset={preset} />}
        {preset?.bindings
          .filter((b) => b.param)
          .map((b) => (
            <Field key={b.param} label={t("presetParam", { param: b.param })} hint={t("presetParamHint", { type: b.type })}>
              <Textarea value={params[b.param] ?? ""} onChange={(e) => setParams({ ...params, [b.param]: e.target.value })} />
            </Field>
          ))}
        <Field label={zone.label(t("until"))} hint={t("untilHint")}>
          <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="primary" loading={apply.isPending}>
            {t("applyPreset")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** What a preset grants: each role on its resource, or on the resources listed when it is applied. */
export function PresetBindings({ preset }: { preset: Preset }) {
  const t = useT(accessMessages);
  const l = useAccessLabels();
  return (
    <ul className="flex flex-col gap-1 text-xs">
      {preset.bindings.map((b, i) => (
        <li key={i} className="flex flex-wrap items-center gap-2">
          <RoleChip>{l.role(b.role)}</RoleChip>
          <span className="text-fg-muted">{b.param ? t("presetOnListed", { param: b.param }) : t("presetOn", { resource: l.resource(b.resource) })}</span>
        </li>
      ))}
    </ul>
  );
}
