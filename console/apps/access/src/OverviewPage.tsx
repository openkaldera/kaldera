import { Link, useNavigate } from "react-router";
import { KeyRound, UserRound, UsersRound } from "lucide-react";
import { formatDateTime, formatNumber, useT } from "@openkaldera/app-sdk";
import { accessByPrincipal } from "@openkaldera/registry";
import { PLATFORM_NAME, useIamGroups, useIamUsers, useMe, usePlatformPermissions, useResourceAccess, useServiceTokens, useSession } from "@openkaldera/sdk";
import { Badge, Button, Container, ErrorState, FigureStrip, Loading, PageHeader, shortDuration, shortList, StatusBadge, type Figure } from "@openkaldera/ui";
import { accessMessages } from "./messages";
import { useConsoleApps } from "./AppPicker";
import { PrincipalBindings } from "./bindings";
import { expiringSoon, expiryState, tokenState } from "./model";

const WEEK = 7 * 86_400;

export function AccessOverview() {
  const t = useT(accessMessages);
  const me = useMe();
  const perms = usePlatformPermissions(["iam.users.list"]);
  if (me.isPending || perms.pending) return <Loading label={t("loadingYourIdentity")} />;
  if (me.isError) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  const roles = me.data.principal ? <PrincipalBindings principal={me.data.principal} title={t("yourBindings")} grant={false} /> : null;
  const admin = perms.can("iam.users.list");
  return (
    <>
      <PageHeader title={t("access")} />
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        {admin && <AdminFigures />}
        <div className="grid items-start gap-[var(--d-gap-l)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          {admin ? <ExpiringSoon /> : roles}
          <SignedIn />
        </div>
        {admin && roles}
      </div>
    </>
  );
}

function SignedIn() {
  const t = useT(accessMessages);
  const me = useMe();
  const apps = useConsoleApps();
  const { signOut } = useSession();
  const navigate = useNavigate();
  if (!me.data) return null;
  const now = Date.now();
  const expiry = expiryState(me.data.expires_at, now);
  const left = me.data.expires_at ? (Date.parse(me.data.expires_at) - now) / 1000 : Infinity;
  const names = new Map(apps.map((a) => [a.id, a.name]));
  const mine = me.data.apps.map((id) => names.get(id) ?? id);
  return (
    <Container
      title={t("signedInAs")}
      actions={
        <Button
          size="sm"
          onClick={() => {
            signOut();
            navigate("/sign-in");
          }}
        >
          {t("signOut")}
        </Button>
      }
    >
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        <dt className="text-fg-muted">{t("user")}</dt>
        <dd className="break-all font-medium text-fg">{me.data.subject}</dd>
        <dt className="text-fg-muted">{t("principal")}</dt>
        <dd className="break-all font-mono text-xs text-fg">{me.data.principal || "—"}</dd>
        <dt className="text-fg-muted">{t("tokenType")}</dt>
        <dd className="text-fg">{me.data.kind === "user" ? t("personalSignIn") : me.data.kind === "exchange" ? t("appToken") : t("serviceToken")}</dd>
        <dt className="text-fg-muted">{t("expires")}</dt>
        <dd className="text-fg" title={me.data.expires_at ? formatDateTime(me.data.expires_at) : undefined}>
          <StatusBadge status={expiry}>{left === Infinity ? t("neverExpires") : left > 0 ? t("expiresIn", { time: shortDuration(left) }) : t("expiredAgo", { time: shortDuration(-left) })}</StatusBadge>
        </dd>
        {me.data.account_expires_at && (
          <>
            <dt className="text-fg-muted">{t("accountEnds")}</dt>
            <dd className="text-fg">{formatDateTime(me.data.account_expires_at, { dateStyle: "medium" })}</dd>
          </>
        )}
        <dt className="text-fg-muted">{t("yourGroups")}</dt>
        <dd className="text-fg">{me.data.groups.join(", ") || "—"}</dd>
        <dt className="text-fg-muted">{t("yourApps")}</dt>
        <dd className="text-fg" title={mine.join(", ") || undefined}>
          {me.data.apps.includes("*") ? t("everyApp") : mine.length === 0 ? t("noAppsGranted") : shortList(mine, 12)}
        </dd>
      </dl>
    </Container>
  );
}

/** The people and tokens that can get in, with what is risky about them; a number that is not known shows as a dash. */
function AdminFigures() {
  const t = useT(accessMessages);
  const perms = usePlatformPermissions(["iam.bindings.list", "iam.serviceTokens.list"]);
  const users = useIamUsers();
  const platform = useResourceAccess(PLATFORM_NAME, perms.can("iam.bindings.list"));
  const tokens = useServiceTokens(perms.can("iam.serviceTokens.list"));
  const now = Date.now();
  const active = (tokens.data ?? []).filter((x) => {
    const s = tokenState(x, now);
    return !s.revoked && s.state !== "stopped";
  });
  const enabled = (users.data ?? []).filter((u) => !u.disabled);
  const single = enabled.filter((u) => !u.mfa_enrolled).length;
  const wide = accessByPrincipal(platform.data?.grants ?? [], PLATFORM_NAME).filter(
    (p) => p.kind !== "group" && p.grants.some((g) => g.role === "admin" || g.role === "owner" || g.gives.includes("admin") || g.gives.includes("owner")),
  ).length;
  const never = active.filter((x) => x.never_expires).length;
  const items: Figure[] = [
    { label: t("figureNoTwoStep"), value: users.data ? formatNumber(single) : "—", hint: users.data ? t("figureNoTwoStepHint", { total: enabled.length }) : undefined, tone: single > 0 ? "warn" : undefined, href: "/access/users?twostep=off" },
    { label: t("figureWide"), value: platform.data ? formatNumber(wide) : "—", hint: t("figureWideHint"), href: "/access/bindings" },
    { label: t("tileTokens"), value: tokens.data ? formatNumber(active.length) : "—", hint: tokens.data ? t("figureTokensHint", { never }) : undefined, href: "/access/tokens" },
  ];
  return (
    <>
      {platform.isError && <ErrorState error={platform.error} onRetry={() => platform.refetch()} />}
      <FigureStrip label={t("access")} items={items} />
    </>
  );
}

/** Accounts, group memberships and service tokens that end within a week, soonest first. */
function ExpiringSoon() {
  const t = useT(accessMessages);
  const perms = usePlatformPermissions(["iam.groups.list", "iam.serviceTokens.list"]);
  const users = useIamUsers();
  const groups = useIamGroups(perms.can("iam.groups.list"));
  const tokens = useServiceTokens(perms.can("iam.serviceTokens.list"));
  const now = Date.now();
  const failed = [users, groups, tokens].find((q) => q.isError);
  // A query that is not allowed stays pending without loading.
  const loading = perms.pending || [users, groups, tokens].some((q) => q.isLoading);
  const people = expiringSoon(users.data ?? [], groups.data ?? [], now).map((e) => ({
    key: `${e.kind}:${e.user}:${e.group?.id ?? ""}`,
    icon: e.kind === "account" ? UserRound : UsersRound,
    who: e.user,
    to: `/access/users/${encodeURIComponent(e.user)}`,
    what: e.group ? t("expiringMembership", { group: e.group.name }) : t("expiringAccount"),
    whatTo: e.group && `/access/groups/${encodeURIComponent(e.group.id)}`,
    ends: e.expires_at,
  }));
  const machines = (tokens.data ?? [])
    .filter((x) => !x.revoked_at && !x.never_expires && Date.parse(x.expires_at) > now && Date.parse(x.expires_at) <= now + WEEK * 1000)
    .map((x) => ({ key: `token:${x.id}`, icon: KeyRound, who: x.principal || x.subject, to: "/access/tokens", what: t("expiringToken"), whatTo: undefined, ends: x.expires_at }));
  const list = [...people, ...machines].sort((a, b) => Date.parse(a.ends) - Date.parse(b.ends));
  return (
    <Container title={t("expiringTitle")} description={t("expiringDescription")}>
      {failed && <ErrorState error={failed.error} onRetry={() => failed.refetch()} />}
      {loading ? (
        <Loading />
      ) : list.length === 0 ? (
        !failed && <p className="text-sm text-fg-muted">{t("expiringNone")}</p>
      ) : (
        <ul className="flex max-h-96 flex-col divide-y divide-line overflow-y-auto">
          {list.map((e) => {
            const left = (Date.parse(e.ends) - now) / 1000;
            return (
              <li key={e.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                <e.icon aria-hidden className="size-4 shrink-0 text-fg-muted" />
                <Link to={e.to} className="break-all font-medium text-link hover:underline">
                  {e.who}
                </Link>
                {e.whatTo ? (
                  <Link to={e.whatTo} className="text-fg-muted hover:underline">
                    {e.what}
                  </Link>
                ) : (
                  <span className="text-fg-muted">{e.what}</span>
                )}
                <span className="ms-auto" title={formatDateTime(e.ends)}>
                  <Badge tone={left <= 86400 ? "bad" : "warn"}>{t("endsIn", { time: shortDuration(left) })}</Badge>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Container>
  );
}
