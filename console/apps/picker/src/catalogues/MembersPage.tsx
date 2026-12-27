/** Who may work in a catalogue: a table to search and sort, one change at a time. */
import { useState } from "react";
import { Pencil, Trash2, User, Users } from "lucide-react";
import { dayEnd, formatDateTime, useInputZone, useT } from "@openkaldera/app-sdk";
import { WhoHasAccess } from "@openkaldera/registry";
import { useIamGroups, usePlatformPermissions } from "@openkaldera/sdk";
import { Badge, Button, ConfirmDialog, DataTable, Dialog, EmptyState, ErrorState, Field, IconButton, Input, SegmentedControl, Select, type Column } from "@openkaldera/ui";
import { catalogueResource, keepsOwner, MEMBER_ROLES, useSetCatalogueMembers, type Catalogue, type CatalogueMember, type MemberRole } from "../api";
import { pickerMessages } from "../messages";
import { CatalogueRoute } from "./CatalogueFrame";
import { catalogueName } from "./CatalogueSwitcher";

const ROLE_CAN: Record<MemberRole, ("read" | "pick" | "review" | "manage")[]> = {
  viewer: ["read"],
  analyst: ["read", "pick"],
  reviewer: ["read", "pick", "review"],
  owner: ["read", "pick", "review", "manage"],
};
const keyOf = (m: Pick<CatalogueMember, "kind" | "id">) => `${m.kind}:${m.id}`;

export function MembersPage() {
  const t = useT(pickerMessages);
  return (
    <CatalogueRoute section="members">
      {(c, rights) => (
        <div className="flex flex-col gap-[var(--d-gap)]">
          <Members c={c} canEdit={rights.manage} />
          <WhoHasAccess resource={catalogueResource(c)} label={catalogueName(t, c)} />
        </div>
      )}
    </CatalogueRoute>
  );
}

function Members({ c, canEdit }: { c: Catalogue; canEdit: boolean }) {
  const t = useT(pickerMessages);
  const platform = usePlatformPermissions(["iam.groups.list"]);
  const groups = useIamGroups(platform.can("iam.groups.list"));
  const save = useSetCatalogueMembers(c.id);
  const [editing, setEditing] = useState<CatalogueMember | "new" | null>(null);
  const [removing, setRemoving] = useState<CatalogueMember | null>(null);
  const nameOf = (m: CatalogueMember) => (m.kind === "group" && groups.data?.find((g) => g.id === m.id)?.display_name) || m.id;
  const without = (m: CatalogueMember) => c.members.filter((x) => keyOf(x) !== keyOf(m));
  const columns: Column<CatalogueMember>[] = [
    {
      id: "who",
      header: t("memberWho"),
      sortValue: nameOf,
      cell: (m) => {
        const Icon = m.kind === "group" ? Users : User;
        return (
          <span className="flex min-w-0 items-center gap-2">
            <Icon aria-hidden className="size-4 shrink-0 text-fg-muted" />
            <span className="min-w-0 break-words">
              <span className="sr-only">{t(`memberKind_${m.kind}`)}: </span>
              {nameOf(m)}
            </span>
          </span>
        );
      },
    },
    { id: "role", header: t("memberRole"), sortValue: (m) => -MEMBER_ROLES.indexOf(m.role), cell: (m) => t(`role_${m.role}`) },
    {
      id: "until",
      header: t("memberUntil"),
      sortValue: (m) => (m.expires_at ? Date.parse(m.expires_at) : Number.MAX_SAFE_INTEGER),
      cell: (m) =>
        m.expires_at ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            {formatDateTime(m.expires_at, { dateStyle: "medium" })}
            {Date.parse(m.expires_at) <= Date.now() && <Badge tone="warn">{t("memberEnded")}</Badge>}
          </span>
        ) : (
          <span className="text-fg-muted">{t("memberNoEnd")}</span>
        ),
    },
    ...(canEdit
      ? [
          {
            id: "actions",
            header: <span className="sr-only">{t("memberActions")}</span>,
            align: "right" as const,
            cell: (m: CatalogueMember) => (
              <span className="inline-flex gap-1">
                <IconButton icon={Pencil} label={t("editMember", { id: nameOf(m) })} onClick={() => setEditing(m)} />
                <IconButton
                  icon={Trash2}
                  label={t("removeMember", { id: nameOf(m) })}
                  disabled={!keepsOwner(c.id, without(m))}
                  disabledReason={keepsOwner(c.id, without(m)) ? undefined : t("needOwner")}
                  onClick={() => setRemoving(m)}
                />
              </span>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      <DataTable
        label={t("membersTitle")}
        title={t("membersTitle")}
        description={t("membersDescription")}
        items={c.members}
        columns={columns}
        trackBy={keyOf}
        defaultSort={{ columnId: "role", descending: false }}
        filterPlaceholder={t("findMember")}
        filterValue={(m) => [nameOf(m), m.id, t(`role_${m.role}`), t(`memberKind_${m.kind}`)].join(" ")}
        actions={canEdit && <Button onClick={() => setEditing("new")}>{t("addMember")}</Button>}
        empty={<EmptyState title={t("noMembers")} description={t("noMembersBody")} />}
      />
      {editing && <MemberDialog c={c} member={editing === "new" ? null : editing} name={editing === "new" ? "" : nameOf(editing)} groups={groups.data?.map((g) => ({ value: g.id, label: g.display_name || g.id })) ?? null} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!removing}
        tone="destructive"
        title={t("removeMemberTitle", { id: removing ? nameOf(removing) : "" })}
        description={t("removeMemberBody")}
        confirmLabel={t("removeMemberConfirm")}
        busy={save.isPending}
        error={save.error}
        onCancel={() => {
          save.reset();
          setRemoving(null);
        }}
        onConfirm={() => save.mutate(without(removing!), { onSuccess: () => setRemoving(null) })}
      />
    </>
  );
}

/** Adds a member, or changes the role of one and when it ends. */
function MemberDialog({ c, member, name, groups, onClose }: { c: Catalogue; member: CatalogueMember | null; name: string; groups: { value: string; label: string }[] | null; onClose: () => void }) {
  const t = useT(pickerMessages);
  const zone = useInputZone();
  const save = useSetCatalogueMembers(c.id);
  const [form, setForm] = useState({ kind: member?.kind ?? ("user" as CatalogueMember["kind"]), id: member?.id ?? "", role: member?.role ?? ("analyst" as MemberRole), until: zone.show(member?.expires_at).slice(0, 10) });
  const next: CatalogueMember = { kind: form.kind, id: form.id.trim(), role: form.role, expires_at: dayEnd(form.until, zone.zone) };
  const members = member ? c.members.map((m) => (keyOf(m) === keyOf(member) ? next : m)) : [...c.members, next];
  const known = !member && c.members.some((m) => keyOf(m) === keyOf(next));
  const owned = keepsOwner(c.id, members);
  return (
    <Dialog
      open
      onClose={onClose}
      title={member ? t("editMember", { id: name }) : t("addMember")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" type="submit" form="catalogue-member" loading={save.isPending} disabled={!next.id || known || !owned}>
            {member ? t("saveChanges") : t("addMember")}
          </Button>
        </>
      }
    >
      <form
        id="catalogue-member"
        className="grid gap-[var(--d-gap)] sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (next.id && !known && owned) save.mutate(members, { onSuccess: onClose });
        }}
      >
        {!member && (
          <>
            <div className="sm:col-span-2">
              <SegmentedControl label={t("memberKind")} value={form.kind} options={(["user", "group"] as const).map((k) => ({ value: k, label: t(`memberKind_${k}`) }))} onChange={(kind) => setForm({ ...form, kind, id: "" })} />
            </div>
            <div className="sm:col-span-2">
              <Field label={t(form.kind === "user" ? "memberIdUser" : "memberIdGroup")} error={known ? t("memberKnown") : null}>
                {form.kind === "group" && groups ? (
                  <Select value={form.id} placeholder="" onChange={(e) => setForm({ ...form, id: e.target.value })} options={groups} />
                ) : (
                  <Input type={form.kind === "user" ? "email" : "text"} value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} />
                )}
              </Field>
            </div>
          </>
        )}
        <Field label={t("memberRole")} hint={ROLE_CAN[form.role].map((k) => t(`can_${k}`)).join(" · ")}>
          <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as MemberRole })} options={MEMBER_ROLES.map((r) => ({ value: r, label: t(`role_${r}`) }))} />
        </Field>
        <Field label={zone.label(t("memberUntil"))} hint={t("memberUntilHint")}>
          <Input type="date" value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} />
        </Field>
        {!owned && <p role="alert" className="text-sm text-bad sm:col-span-2">{t("needOwner")}</p>}
        {save.isError && <div className="sm:col-span-2"><ErrorState error={save.error} /></div>}
      </form>
    </Dialog>
  );
}
