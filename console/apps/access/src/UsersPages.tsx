import { useMemo, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { CalendarClock, Plus } from "lucide-react";
import { formatDateTime, useT } from "@openkaldera/app-sdk";
import { ApiError, Avatar, useApplyPreset, useAudit, useCreateIamUser, useIamGroups, useIamUsers, usePlatformPermissions, usePresets } from "@openkaldera/sdk";
import { Alert, Badge, Button, Container, Dialog, EmptyState, ErrorState, Field, Input, inputClass, Loading, PageHeader, Pager, Select, shortList, Table, Td, Th, usePaged } from "@openkaldera/ui";
import { PrincipalBindings } from "./bindings";
import { accessMessages } from "./messages";
import { eventsFor, groupsOf, type AuditEvent } from "./model";
import { AuditTable } from "./AuditTable";
import { Requires } from "./shared";
import { AccountExpiry, UserGroups } from "./UserAccess";
import { AccountBadge, AccountStatus, TemporaryPasswordNote, UserPassword } from "./UserAccount";
import { MfaMark, UserMfa } from "./UserMfa";
import { UserSessions } from "./UserSessions";

type Issued = { email: string; password: string; expires_at: string };

export function UsersPage() {
  const t = useT(accessMessages);
  const perms = usePlatformPermissions(["iam.users.create"]);
  const [adding, setAdding] = useState(false);
  const [issued, setIssued] = useState<Issued[]>([]);
  const [presetError, setPresetError] = useState<string | null>(null);
  return (
    <>
      <PageHeader
        title={t("users")}
        actions={
          <Button variant="primary" onClick={() => setAdding(true)} disabledReason={perms.reason("iam.users.create")}>
            <Plus aria-hidden className="size-4" />
            {t("createUserTitle")}
          </Button>
        }
      />
      <Requires permission="iam.users.list">
        <div className="flex flex-col gap-[var(--d-gap-l)]">
          {presetError && <Alert type="error" header={presetError} />}
          {issued.map((p) => (
            <TemporaryPasswordNote key={p.email} title={t("userCreated", { email: p.email })} issued={p} onHide={() => setIssued((was) => was.filter((x) => x !== p))} />
          ))}
          <UsersList />
        </div>
        {adding && <CreateUser onClose={() => setAdding(false)} onIssued={(p) => setIssued((was) => [p, ...was])} onPresetError={setPresetError} />}
      </Requires>
    </>
  );
}

function UsersList() {
  const t = useT(accessMessages);
  const users = useIamUsers();
  const groups = useIamGroups();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const twoStep = params.get("twostep") === "off" ? "off" : "";
  const list = users.data ?? [];
  const now = Date.now();
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter(
      (u) =>
        (q === "" || `${u.email} ${u.display_name}`.toLowerCase().includes(q)) &&
        (group === "" || groupsOf(u.email, groups.data ?? []).some((g) => g.id === group)) &&
        (twoStep === "" || (!u.mfa_enrolled && !u.disabled)),
    );
  }, [list, query, group, twoStep, groups.data]);
  const paged = usePaged(rows, `${query}|${group}|${twoStep}`);
  if (users.isPending) return <Loading label={t("loadingUsers")} />;
  if (users.isError) return <ErrorState error={users.error} onRetry={() => users.refetch()} />;
  return (
    <Container flush>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <input type="search" aria-label={t("searchUsers")} className={`${inputClass} min-w-0 flex-1 sm:max-w-xs`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("searchUsersPlaceholder")} />
        <Select
          width="auto"
          aria-label={t("groupFilter")}
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          options={[{ value: "", label: t("groupAll") }, ...(groups.data ?? []).map((g) => ({ value: g.id, label: g.display_name || g.id }))]}
        />
        <Select
          width="auto"
          aria-label={t("colMfa")}
          value={twoStep}
          onChange={(e) => setParams(e.target.value ? { twostep: e.target.value } : {}, { replace: true })}
          options={[
            { value: "", label: t("twoStepAny") },
            { value: "off", label: t("twoStepOff") },
          ]}
        />
      </div>
      {groups.isError && <ErrorState error={groups.error} onRetry={() => groups.refetch()} />}
      {rows.length === 0 ? (
        <EmptyState title={t("noUsersMatch")} description={t("noUsersMatchBody")} />
      ) : (
        <>
          <Table label={t("users")}>
            <thead>
              <tr>
                <Th>{t("colMember")}</Th>
                <Th>{t("colMfa")}</Th>
                <Th>{t("colAccountEnds")}</Th>
                <Th>{t("colGroups")}</Th>
                <Th>{t("created")}</Th>
              </tr>
            </thead>
            <tbody>
              {paged.rows.map((u) => {
                const mine = groupsOf(u.email, groups.data ?? [], now).map((g) => g.display_name || g.id);
                const soon = !!u.expires_at && Date.parse(u.expires_at) - now <= 7 * 86_400_000;
                return (
                  <tr key={u.email}>
                    <Td>
                      <span className="flex items-center gap-2.5">
                        <Avatar email={u.email} version={u.avatar_version} size={28} />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2">
                            <Link to={`/access/users/${encodeURIComponent(u.email)}`} className="font-medium text-link hover:underline">
                              {u.display_name || u.email}
                            </Link>
                            {u.disabled && <Badge tone="bad">{t("disabled")}</Badge>}
                          </span>
                          {u.display_name && <span className="block text-xs text-fg-muted">{u.email}</span>}
                        </span>
                      </span>
                    </Td>
                    <Td>
                      <MfaMark on={u.mfa_enrolled} />
                    </Td>
                    <Td className="whitespace-nowrap">
                      {u.expires_at ? (
                        <span className={soon ? "inline-flex items-center gap-1 font-medium text-warn" : undefined} title={formatDateTime(u.expires_at)}>
                          {soon && <CalendarClock aria-hidden className="size-3.5" />}
                          {formatDateTime(u.expires_at, { dateStyle: "medium" })}
                        </span>
                      ) : (
                        <span className="text-fg-muted">{t("endsNever")}</span>
                      )}
                    </Td>
                    <Td className="text-fg-muted">
                      <span title={mine.join(", ") || undefined}>{groups.data ? shortList(mine, 3) || "—" : "…"}</span>
                    </Td>
                    <Td className="whitespace-nowrap text-fg-muted">
                      <span title={formatDateTime(u.created_at)}>{formatDateTime(u.created_at, { dateStyle: "medium" })}</span>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          <Pager {...paged.pager} noun={t("usersNoun")} />
        </>
      )}
    </Container>
  );
}

/** Adds a person. The temporary password is shown on the page behind, so that closing the form cannot lose it. */
function CreateUser({ onClose, onIssued, onPresetError }: { onClose: () => void; onIssued: (p: Issued) => void; onPresetError: (message: string | null) => void }) {
  const t = useT(accessMessages);
  const create = useCreateIamUser();
  const apply = useApplyPreset();
  const presets = usePresets();
  const perms = usePlatformPermissions(["iam.users.create"]);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [preset, setPreset] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const listed = presets.data?.find((p) => p.id === preset)?.bindings.some((b) => b.param);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    onPresetError(null);
    let created;
    try {
      created = await create.mutateAsync({ email: email.trim(), display_name: displayName.trim() });
    } catch (err) {
      return setFormError(err instanceof ApiError ? err.message : t("createUserFailed"));
    }
    onIssued({ email: created.email, password: created.password, expires_at: created.password_expires_at });
    if (preset) {
      try {
        await apply.mutateAsync({ preset, principal: `user:${created.email}` });
      } catch (err) {
        onPresetError(t("presetAfterCreateFailed", { reason: err instanceof Error ? err.message : String(err) }));
      }
    }
    onClose();
  };
  return (
    <Dialog open onClose={onClose} title={t("createUserTitle")} description={t("createUserDescription")}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("email")}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label={t("displayName")}>
          <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        </Field>
        <Field label={t("startingAccess")} hint={listed ? t("presetListedLater") : t("startingAccessHint")}>
          <Select value={preset} onChange={(e) => setPreset(e.target.value)} options={[{ value: "", label: t("presetNone") }, ...(presets.data ?? []).map((p) => ({ value: p.id, label: p.display_name || p.id }))]} />
        </Field>
        {presets.isError && <ErrorState error={presets.error} onRetry={() => presets.refetch()} />}
        {formError && (
          <p role="alert" className="text-sm text-bad">
            {formError}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="primary" loading={create.isPending || apply.isPending} disabledReason={perms.reason("iam.users.create")}>
            {t("createUser")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function UserPage() {
  const { id = "" } = useParams();
  return (
    <Requires permission="iam.users.list">
      <UserDetail email={id} />
    </Requires>
  );
}

function UserDetail({ email }: { email: string }) {
  const t = useT(accessMessages);
  const users = useIamUsers();
  const perms = usePlatformPermissions(["iam.audit.read"]);
  const audit = useAudit(perms.can("iam.audit.read"));
  if (users.isPending) return <Loading label={t("loadingUsers")} />;
  if (users.isError) return <ErrorState error={users.error} onRetry={() => users.refetch()} />;
  const u = users.data.find((x) => x.email === email);
  if (!u) {
    return (
      <EmptyState
        headingLevel={1}
        title={t("userNotFound")}
        description={t("userNotFoundBody", { id: email })}
        action={
          <Link to="/access/users" className="text-sm font-medium text-link hover:underline">
            {t("backToUsers")}
          </Link>
        }
      />
    );
  }
  const events = eventsFor(audit.data ?? [], u.email);
  const principal = u.principal || `user:${u.email}`;
  return (
    <>
      <PageHeader
        title={u.display_name || u.email}
        meta={
          <>
            {u.display_name && <span>{u.email}</span>}
            <AccountBadge user={u} />
            <span className="inline-flex items-center gap-1.5">
              {t("mfaTitle")}: <MfaMark on={u.mfa_enrolled} />
            </span>
            {u.expires_at && <span title={formatDateTime(u.expires_at)}>{t("accountEndsOn", { date: formatDateTime(u.expires_at, { dateStyle: "medium" }) })}</span>}
            <span title={formatDateTime(u.created_at)}>{t("createdOn", { date: formatDateTime(u.created_at, { dateStyle: "medium" }) })}</span>
          </>
        }
      />
      <div className="grid items-start gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-[var(--d-gap-l)]">
          <PrincipalBindings principal={principal} title={t("userBindingsTitle")} />
          <UserSessions key={u.email} email={u.email} />
        </div>
        <div className="flex min-w-0 flex-col gap-[var(--d-gap-l)]">
          <UserGroups email={u.email} />
          <Container title={t("accountTitle")}>
            <div className="flex flex-col gap-4">
              <AccountExpiry key={u.email} user={u} />
              <UserMfa user={u} />
              <UserPassword key={`${u.email} password`} user={u} />
              <AccountStatus key={`${u.email} status`} user={u} />
            </div>
          </Container>
        </div>
      </div>
      {perms.can("iam.audit.read") && (
        <div className="mt-[var(--d-gap-l)]">
          <Container title={t("userHistory")} flush>
            {audit.isPending ? (
              <Loading label={t("loadingAuditLog")} />
            ) : audit.isError ? (
              <ErrorState error={audit.error} onRetry={() => audit.refetch()} />
            ) : events.length === 0 ? (
              <p className="px-[var(--d-pad)] pb-[var(--d-pad)] text-sm text-fg-muted">{t("noUserHistory")}</p>
            ) : (
              <History events={events} />
            )}
          </Container>
        </div>
      )}
    </>
  );
}

function History({ events }: { events: AuditEvent[] }) {
  const t = useT(accessMessages);
  const paged = usePaged(events, "");
  return (
    <>
      <AuditTable events={paged.rows} />
      {events.length > 25 && <Pager {...paged.pager} noun={t("eventsNoun")} />}
    </>
  );
}
