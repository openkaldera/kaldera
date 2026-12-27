import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { CalendarClock, Pencil, Plus, Trash2, Users } from "lucide-react";
import { dayEnd, formatDateTime, formatNumber, inputZone, useDisplayZone, useT } from "@openkaldera/app-sdk";
import {
  ApiError,
  useCreateGroup,
  useDeleteGroup,
  useIamGroup,
  useIamGroups,
  useIamUsers,
  usePermissions,
  usePlatformPermissions,
  resourceName,
  useSetGroupMembers,
  useUpdateGroup,
  type Group,
  type GroupMember,
} from "@openkaldera/sdk";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Container,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  ListFilter,
  Loading,
  PageHeader,
  Pager,
  shortDuration,
  Table,
  Td,
  Textarea,
  textMatches,
  Th,
  usePaged,
} from "@openkaldera/ui";
import { WhoHasAccess } from "@openkaldera/registry";
import { PrincipalBindings } from "./bindings";
import { accessMessages } from "./messages";
import { dateValue, expiringMembers, groupIdFrom } from "./model";
import { Requires, type T } from "./shared";

export function GroupsPage() {
  const t = useT(accessMessages);
  const [creating, setCreating] = useState(false);
  const perms = usePlatformPermissions(["iam.groups.create"]);
  return (
    <>
      <PageHeader
        title={t("groupsTitle")}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)} disabledReason={perms.reason("iam.groups.create")}>
            <Plus aria-hidden className="size-4" />
            {t("newGroup")}
          </Button>
        }
      />
      <Requires permission="iam.groups.list">
        <GroupsList onCreate={() => setCreating(true)} />
        <CreateGroupDialog open={creating} onClose={() => setCreating(false)} />
      </Requires>
    </>
  );
}

function GroupsList({ onCreate }: { onCreate: () => void }) {
  const t = useT(accessMessages);
  const groups = useIamGroups();
  const [query, setQuery] = useState("");
  const sorted = [...(groups.data ?? [])].sort((a, b) => (a.display_name || a.id).localeCompare(b.display_name || b.id));
  const rows = query.trim() ? sorted.filter((g) => textMatches(query.trim(), `${g.display_name} ${g.id} ${g.description}`)) : sorted;
  const paged = usePaged(rows, query);
  if (groups.isPending) return <Loading label={t("loadingGroups")} />;
  if (groups.isError) return <ErrorState error={groups.error} onRetry={() => groups.refetch()} />;
  if (groups.data.length === 0)
    return (
      <Card>
        <EmptyState icon={Users} title={t("noGroups")} description={t("noGroupsBody")} action={<Button onClick={onCreate}>{t("newGroup")}</Button>} />
      </Card>
    );
  const now = Date.now();
  return (
    <Container flush>
      {(sorted.length > 12 || query) && (
        <div className="p-4">
          <ListFilter count={sorted.length} value={query} onChange={setQuery} />
        </div>
      )}
      <Table label={t("groupsTitle")}>
        <thead>
          <tr>
            <Th>{t("groupDetails")}</Th>
            <Th align="right">{t("membersTitle")}</Th>
            <Th>{t("colMembershipsEnding")}</Th>
          </tr>
        </thead>
        <tbody>
          {paged.rows.map((g) => {
            const soon = expiringMembers(g, now);
            return (
              <tr key={g.id}>
                <Td>
                  <Link to={`/access/groups/${encodeURIComponent(g.id)}`} className="font-medium text-link hover:underline">
                    {g.display_name || g.id}
                  </Link>
                  {g.description && <span className="line-clamp-2 max-w-2xl text-xs text-fg-muted">{g.description}</span>}
                </Td>
                <Td align="right">{formatNumber(g.members.length)}</Td>
                <Td>
                  {soon > 0 ? (
                    <Badge tone="warn">
                      <CalendarClock aria-hidden className="size-3.5" />
                      {t("expiringMarker", { count: soon })}
                    </Badge>
                  ) : (
                    <span className="text-fg-muted">—</span>
                  )}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      {sorted.length > 25 && <Pager {...paged.pager} noun={t("groupsNoun")} />}
    </Container>
  );
}

function CreateGroupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT(accessMessages);
  const create = useCreateGroup();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [id, setId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const groupId = id ?? groupIdFrom(name);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    create.mutate(
      { id: groupId, display_name: name.trim(), description: description.trim() },
      {
        onSuccess: (g) => {
          onClose();
          navigate(`/access/groups/${encodeURIComponent(g.id)}`);
        },
        onError: (err) => setError(err instanceof ApiError ? err.message : t("createGroupFailed")),
      },
    );
  };
  return (
    <Dialog open={open} onClose={onClose} title={t("createGroupTitle")} description={t("createGroupDescription")}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("groupName")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label={t("groupId")} hint={t("groupIdHint")}>
          <Input value={groupId} onChange={(e) => setId(e.target.value.toLowerCase())} pattern="[a-z0-9][a-z0-9-]{1,40}" required />
        </Field>
        <Field label={t("groupDescription")}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="primary" loading={create.isPending}>
            {t("createGroup")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function GroupPage() {
  const { id = "" } = useParams();
  return <GroupDetail id={id} />;
}

function GroupDetail({ id }: { id: string }) {
  const t = useT(accessMessages);
  const name = resourceName("group", id);
  const perms = usePermissions(name, ["iam.groups.get", "iam.groups.update", "iam.groups.delete"]);
  const group = useIamGroup(id, perms.can("iam.groups.get"));
  const remove = useDeleteGroup();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  if (perms.pending) return <Loading label={t("checkingPermission")} />;
  if (!perms.can("iam.groups.get")) return <EmptyState headingLevel={1} title={t("notPermitted")} description={perms.reason("iam.groups.get") ?? ""} />;
  if (group.isPending) return <Loading label={t("loadingGroups")} />;
  if (group.isError) {
    if (group.error instanceof ApiError && group.error.status === 404)
      return (
        <EmptyState
          headingLevel={1}
          title={t("groupNotFound")}
          description={t("groupNotFoundBody", { id })}
          action={
            <Link to="/access/groups" className="text-sm font-medium text-link hover:underline">
              {t("backToGroups")}
            </Link>
          }
        />
      );
    return <ErrorState error={group.error} onRetry={() => group.refetch()} />;
  }
  const g = group.data;
  return (
    <>
      <PageHeader
        title={g.display_name || g.id}
        description={g.description || undefined}
        meta={<code className="font-mono text-xs">{`group:${g.id}`}</code>}
        actions={
          <>
            <Button onClick={() => setEditing(true)} disabledReason={perms.reason("iam.groups.update")}>
              <Pencil aria-hidden className="size-4" />
              {t("editGroup")}
            </Button>
            <Button variant="danger" onClick={() => setConfirm(true)} disabledReason={perms.reason("iam.groups.delete")}>
              <Trash2 aria-hidden className="size-4" />
              {t("deleteGroup")}
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <Members key={g.id} group={g} canEdit={perms.can("iam.groups.update")} reason={perms.reason("iam.groups.update")} />
        <PrincipalBindings principal={`group:${g.id}`} title={t("groupBindingsTitle")} description={t("groupBindingsDescription")} />
        <WhoHasAccess resource={name} label={g.display_name || g.id} />
      </div>
      {editing && <EditGroupDialog group={g} reason={perms.reason("iam.groups.update")} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={confirm}
        title={t("deleteGroupTitle", { name: g.display_name || g.id })}
        description={t("deleteGroupBody")}
        confirmLabel={t("deleteGroup")}
        busy={remove.isPending}
        error={remove.error}
        onCancel={() => setConfirm(false)}
        onConfirm={() => remove.mutate(g.id, { onSuccess: () => navigate("/access/groups") })}
      />
    </>
  );
}

function EditGroupDialog({ group, reason, onClose }: { group: Group; reason: string | undefined; onClose: () => void }) {
  const t = useT(accessMessages);
  const update = useUpdateGroup(group.id);
  const [name, setName] = useState(group.display_name);
  const [description, setDescription] = useState(group.description);
  const save = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ display_name: name.trim(), description: description.trim() }, { onSuccess: onClose });
  };
  return (
    <Dialog open onClose={onClose} title={t("editGroup")}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Field label={t("groupName")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label={t("groupDescription")}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {update.error && (
          <p role="alert" className="text-sm text-bad">
            {t("saveFailed", { reason: update.error.message })}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="primary" loading={update.isPending} disabledReason={reason}>
            {t("saveGroup")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ends(t: T, iso: string | null, now: number) {
  if (!iso) return { text: t("endsNever"), soon: false };
  const left = (Date.parse(iso) - now) / 1000;
  return left > 0 ? { text: t("endsIn", { time: shortDuration(left) }), soon: left <= 7 * 86400 } : { text: t("endedAgo", { time: shortDuration(-left) }), soon: true };
}

function Members({ group, canEdit, reason }: { group: Group; canEdit: boolean; reason: string | undefined }) {
  const t = useT(accessMessages);
  const platform = usePlatformPermissions(["iam.users.list"]);
  const users = useIamUsers(canEdit && platform.can("iam.users.list"));
  const setMembers = useSetGroupMembers(group.id);
  const [members, setMembersList] = useState<GroupMember[]>(group.members);
  const [dirty, setDirty] = useState(false);
  const [query, setQuery] = useState("");
  const [who, setWho] = useState("");
  const zone = inputZone(useDisplayZone());
  const [until, setUntil] = useState("");
  const now = Date.now();
  const candidates = (users.data ?? []).filter((u) => !members.some((m) => m.user === u.email));
  const setList = (list: GroupMember[]) => {
    setMembersList(list);
    setDirty(true);
    if (setMembers.isSuccess) setMembers.reset();
  };
  const shown = query.trim() ? members.filter((m) => textMatches(query.trim(), m.user)) : members;
  const add = () => {
    const user = who.trim();
    if (!user || members.some((m) => m.user === user)) return;
    setList([...members, { user, expires_at: dayEnd(until) }]);
    setWho("");
    setUntil("");
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    setMembers.mutate(members, { onSuccess: () => setDirty(false) });
  };
  return (
    <Container title={t("membersTitle")} description={t("membersDescription")} actions={<ListFilter count={members.length} value={query} onChange={setQuery} />} flush>
      <form onSubmit={save}>
        {members.length === 0 ? (
          <p className="px-[var(--d-pad)] pb-[var(--d-pad)] text-sm text-fg-muted">{t("noMembers")}</p>
        ) : (
          <Table label={t("membersTitle")}>
            <thead>
              <tr>
                <Th>{t("colMember")}</Th>
                <Th>{zone.label(t("colEnds"))}</Th>
                <Th>
                  <span className="sr-only">{t("colActions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => {
                const e = ends(t, m.expires_at, now);
                return (
                  <tr key={m.user}>
                    <Td>
                      <Link to={`/access/users/${encodeURIComponent(m.user)}`} className="font-medium text-link hover:underline">
                        {m.user}
                      </Link>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          type="date"
                          aria-label={t("memberEndsLabel", { user: m.user })}
                          className="w-40"
                          value={dateValue(m.expires_at)}
                          onChange={(ev) => setList(members.map((x) => (x.user === m.user ? { ...x, expires_at: dayEnd(ev.target.value) } : x)))}
                        />
                        <span className={`text-xs ${e.soon ? "font-medium text-warn" : "text-fg-muted"}`} title={m.expires_at ? formatDateTime(m.expires_at) : undefined}>
                          {e.text}
                        </span>
                      </div>
                    </Td>
                    <Td align="right">
                      <IconButton variant="ghost" icon={Trash2} label={t("removeMember", { user: m.user })} onClick={() => setList(members.filter((x) => x.user !== m.user))} />
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <div className="flex flex-wrap items-end gap-3 p-4">
          <h3 className="sr-only">{t("addMember")}</h3>
          <div className="min-w-56 max-w-md flex-1">
            <Field label={t("memberEmail")}>
              <Input type="email" list="group-member-candidates" value={who} onChange={(e) => setWho(e.target.value)} />
            </Field>
            <datalist id="group-member-candidates">
              {candidates.map((u) => (
                <option key={u.email} value={u.email}>
                  {u.display_name}
                </option>
              ))}
            </datalist>
          </div>
          <Field label={zone.label(t("memberEnds"))}>
            <Input type="date" className="w-40" value={until} onChange={(e) => setUntil(e.target.value)} />
          </Field>
          <Button type="button" onClick={add} disabled={!who.trim()}>
            <Plus aria-hidden className="size-4" />
            {t("addMemberButton")}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-3 px-4 pb-4">
          <Button type="submit" variant="primary" loading={setMembers.isPending} disabledReason={reason}>
            {t("saveMembers")}
          </Button>
          <span role="status" className={`text-sm ${setMembers.error ? "text-bad" : dirty ? "text-warn" : "text-fg-muted"}`}>
            {setMembers.error ? t("saveFailed", { reason: setMembers.error.message }) : dirty ? t("membersUnsaved") : setMembers.isSuccess ? t("saved") : ""}
          </span>
        </div>
      </form>
    </Container>
  );
}
