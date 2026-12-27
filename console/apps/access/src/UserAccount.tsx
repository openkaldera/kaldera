import { useState, type ReactNode } from "react";
import { formatDateTime, useT } from "@openkaldera/app-sdk";
import { useMe, usePlatformPermissions, useResetUserPassword, useUpdateIamUser, type IamUser, type TemporaryPassword } from "@openkaldera/sdk";
import { Badge, Button, ConfirmDialog, OneTimeSecret } from "@openkaldera/ui";
import { accessMessages } from "./messages";

/** One subject of a person's account: a small heading and its action. */
export function AccountPart({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-4">
      <h3 className="type-subheading mb-1 text-fg">{title}</h3>
      {children}
    </section>
  );
}

/** Whether the person can sign in, in one badge. */
export function AccountBadge({ user }: { user: IamUser }) {
  const t = useT(accessMessages);
  const ended = user.expires_at !== null && Date.parse(user.expires_at) <= Date.now();
  return <Badge tone={user.disabled ? "bad" : ended ? "warn" : "ok"}>{user.disabled ? t("disabled") : ended ? t("statusEnded") : t("statusActive")}</Badge>;
}

/** Shuts a person out at once, and lets them back in. */
export function AccountStatus({ user }: { user: IamUser }) {
  const t = useT(accessMessages);
  const me = useMe();
  const perms = usePlatformPermissions(["iam.users.update"]);
  const update = useUpdateIamUser(user.email);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState("");
  const own = me.data?.kind === "user" && me.data.subject === user.email;
  const off = user.disabled;
  return (
    <AccountPart title={t("statusTitle")}>
      <div className="flex flex-col gap-2 text-sm">
        <p className="text-fg-muted">{off ? t("statusOffBody") : t("statusOnBody")}</p>
        <Button
          variant={off ? "secondary" : "danger"}
          size="sm"
          className="self-start"
          disabledReason={perms.reason("iam.users.update") || (own && !off ? t("disableOwn") : undefined)}
          onClick={() => setOpen(true)}
        >
          {off ? t("enableAccount") : t("disableAccount")}
        </Button>
        <p role="status" className="text-ok">
          {done}
        </p>
      </div>
      <ConfirmDialog
        open={open}
        tone={off ? "primary" : "destructive"}
        title={off ? t("enableTitle", { user: user.email }) : t("disableTitle", { user: user.email })}
        description={off ? t("enableBody") : t("disableBody")}
        confirmLabel={off ? t("enableAccount") : t("disableAccount")}
        busy={update.isPending}
        error={update.error ?? undefined}
        onConfirm={() =>
          update.mutate(
            { disabled: !off },
            {
              onSuccess: () => {
                setOpen(false);
                setDone(off ? t("enabledDone") : t("disabledDone"));
              },
            },
          )
        }
        onCancel={() => {
          update.reset();
          setOpen(false);
        }}
      />
    </AccountPart>
  );
}

/** A temporary password to pass on, shown until the administrator says it is. */
export function TemporaryPasswordNote({ title, issued, onHide }: { title: string; issued: TemporaryPassword; onHide: () => void }) {
  const t = useT(accessMessages);
  return (
    <OneTimeSecret title={title} secret={issued.password}>
      <p className="mt-2 text-xs text-fg-muted">{t("passwordHandOver", { time: formatDateTime(issued.expires_at) })}</p>
      <Button size="sm" className="mt-3" onClick={onHide}>
        {t("passwordHide")}
      </Button>
    </OneTimeSecret>
  );
}

/** A temporary password for a person who lost theirs, or whose password someone else may know. */
export function UserPassword({ user }: { user: IamUser }) {
  const t = useT(accessMessages);
  const me = useMe();
  const perms = usePlatformPermissions(["iam.users.passwordReset"]);
  const reset = useResetUserPassword(user.email);
  const [open, setOpen] = useState(false);
  const [issued, setIssued] = useState<TemporaryPassword | null>(null);
  const own = me.data?.kind === "user" && me.data.subject === user.email;
  const until = user.password_temporary_until;
  const state = !until ? t("passwordOwn") : Date.parse(until) > Date.now() ? t("passwordTemporary", { time: formatDateTime(until) }) : t("passwordExpired", { time: formatDateTime(until) });
  return (
    <AccountPart title={t("passwordTitle")}>
      <div className="flex flex-col gap-2 text-sm">
        {issued ? (
          <TemporaryPasswordNote title={t("passwordOnce")} issued={issued} onHide={() => setIssued(null)} />
        ) : (
          <>
            <p className="text-fg">{state}</p>
            <p className="text-fg-muted">{t("passwordResetHint")}</p>
          </>
        )}
        <Button
          size="sm"
          className="self-start"
          disabledReason={perms.reason("iam.users.passwordReset") || (own ? t("passwordOwnReset") : undefined)}
          onClick={() => setOpen(true)}
        >
          {t("passwordReset")}
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        title={t("passwordResetTitle", { user: user.email })}
        description={t("passwordResetBody")}
        confirmLabel={t("passwordReset")}
        busy={reset.isPending}
        error={reset.error ?? undefined}
        onConfirm={() =>
          reset.mutate(undefined, {
            onSuccess: (r) => {
              setIssued(r);
              setOpen(false);
              reset.reset();
            },
          })
        }
        onCancel={() => {
          reset.reset();
          setOpen(false);
        }}
      />
    </AccountPart>
  );
}
