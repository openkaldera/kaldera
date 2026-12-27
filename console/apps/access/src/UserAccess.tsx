import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { UsersRound } from "lucide-react";
import { dayEnd, formatDateTime, useInputZone, useT } from "@openkaldera/app-sdk";
import { useIamGroups, usePlatformPermissions, useUpdateIamUser, type IamUser } from "@openkaldera/sdk";
import { Button, Container, ErrorState, Field, Input, Loading } from "@openkaldera/ui";
import { accessMessages } from "./messages";
import { dateValue } from "./model";

/** The day a person's account ends; after it they can no longer sign in. */
export function AccountExpiry({ user }: { user: IamUser }) {
  const t = useT(accessMessages);
  const update = useUpdateIamUser(user.email);
  const perms = usePlatformPermissions(["iam.users.update"]);
  const zone = useInputZone();
  const [ends, setEnds] = useState(dateValue(user.expires_at, zone.zone));
  const save = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ expires_at: dayEnd(ends, zone.zone) });
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <Field label={zone.label(t("accountEnds"))} hint={t("accountEndsHint")}>
        <Input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" loading={update.isPending} disabledReason={perms.reason("iam.users.update")}>
          {t("saveAccount")}
        </Button>
        <span role="status" className={`text-sm ${update.error ? "text-bad" : "text-fg-muted"}`}>
          {update.error ? t("saveFailed", { reason: update.error.message }) : update.isSuccess ? t("saved") : ""}
        </span>
      </div>
    </form>
  );
}

/** The groups the person is in, with when each membership ends. */
export function UserGroups({ email }: { email: string }) {
  const t = useT(accessMessages);
  const groups = useIamGroups();
  const mine = (groups.data ?? []).flatMap((g) => g.members.filter((m) => m.user === email).map((m) => ({ g, m })));
  return (
    <Container title={t("userGroupsTitle")}>
      {groups.isPending ? (
        <Loading label={t("loadingGroups")} />
      ) : groups.isError ? (
        <ErrorState error={groups.error} onRetry={() => groups.refetch()} />
      ) : mine.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("userNoGroups")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {mine.map(({ g, m }) => (
            <li key={g.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <UsersRound aria-hidden className="size-4 text-fg-muted" />
              <Link to={`/access/groups/${encodeURIComponent(g.id)}`} className="font-medium text-link hover:underline">
                {g.display_name || g.id}
              </Link>
              <span className="ms-auto text-xs text-fg-muted">{m.expires_at ? t("untilDate", { date: formatDateTime(m.expires_at, { dateStyle: "medium" }) }) : t("endsNever")}</span>
            </li>
          ))}
        </ul>
      )}
    </Container>
  );
}
