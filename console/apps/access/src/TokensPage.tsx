import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Plus } from "lucide-react";
import { formatDateTime, useT } from "@openkaldera/app-sdk";
import { ApiError, useIssueServiceToken, usePlatformPermissions, useRevokeServiceToken, useServiceTokens, type ServiceToken } from "@openkaldera/sdk";
import { ageSeconds, Button, ConfirmDialog, Container, Dialog, ErrorState, Field, formatRelative, Input, ListFilter, Loading, OneTimeSecret, PageHeader, Pager, Select, shortDuration, StatusBadge, Table, Td, textMatches, Th, usePaged } from "@openkaldera/ui";
import { accessMessages } from "./messages";
import { LIFETIMES, tokenState, validTokenSubject } from "./model";
import { Requires, type T } from "./shared";

export function TokensPage() {
  const t = useT(accessMessages);
  const perms = usePlatformPermissions(["iam.serviceTokens.create"]);
  const [issuing, setIssuing] = useState(false);
  const [issued, setIssued] = useState<Issued[]>([]);
  return (
    <>
      <PageHeader
        title={t("serviceTokens")}
        description={t("tokensDescription")}
        actions={
          <Button variant="primary" onClick={() => setIssuing(true)} disabledReason={perms.reason("iam.serviceTokens.create")}>
            <Plus aria-hidden className="size-4" />
            {t("issueTitle")}
          </Button>
        }
      />
      <Requires permission="iam.serviceTokens.list">
        <div className="flex flex-col gap-[var(--d-gap-l)]">
          {issued.map((x) => (
            <IssuedNote key={x.token} issued={x} onHide={() => setIssued((was) => was.filter((y) => y !== x))} />
          ))}
          <IssuedTokens />
        </div>
        {issuing && <IssueToken onClose={() => setIssuing(false)} onIssued={(x) => setIssued((was) => [x, ...was])} />}
      </Requires>
    </>
  );
}

/** The expiry a lifetime gives from now, or that "never" is for device tokens. */
function lifetimeHint(t: T, life: string, kind: Kind): string {
  const l = LIFETIMES.find((x) => x.key === life)!;
  if (l.hours === null) return t("neverHint");
  const until = t("expiresOn", { date: formatDateTime(new Date(Date.now() + l.hours * 3_600_000).toISOString(), { dateStyle: "medium" }) });
  return kind === "device" ? until : `${until} ${t("neverDevicesOnly")}`;
}

type Kind = "service" | "device";
type Issued = { principal: string; token: string; expires_at: string; never_expires: boolean };

/** Issues a token. It is shown once, on the page behind, so that closing the form cannot lose it. */
function IssueToken({ onClose, onIssued }: { onClose: () => void; onIssued: (x: Issued) => void }) {
  const t = useT(accessMessages);
  const issue = useIssueServiceToken();
  const perms = usePlatformPermissions(["iam.serviceTokens.create"]);
  const [kind, setKind] = useState<Kind>("device");
  const [subject, setSubject] = useState("");
  const [life, setLife] = useState<string>("life1y");
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const chosen = LIFETIMES.find((l) => l.key === life)!;
    if (!validTokenSubject(kind, subject)) return setError(kind === "service" ? t("badServiceName") : t("badDeviceId"));
    if (chosen.hours === null && kind !== "device") return setError(t("neverOnlyDevices"));
    try {
      const r = await issue.mutateAsync(
        chosen.hours === null ? { kind, subject: subject.trim(), never_expires: true } : { kind, subject: subject.trim(), ttl_hours: chosen.hours },
      );
      onIssued({ principal: r.principal || `${kind}:${r.subject}`, token: r.token, expires_at: r.expires_at, never_expires: r.never_expires });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("issueTokenFailed"));
    }
  };
  return (
    <Dialog open onClose={onClose} title={t("issueTitle")} description={t("issueDescription")}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("tokenKind")}>
          <Select
            value={kind}
            onChange={(e) => {
              const k = e.target.value as Kind;
              setKind(k);
              if (k === "service" && life === "lifeNever") setLife("life1y");
            }}
            options={[
              { value: "device", label: t("kindDevice") },
              { value: "service", label: t("kindService") },
            ]}
          />
        </Field>
        <Field label={t("subject")} hint={kind === "device" ? t("subjectDeviceHint") : t("subjectServiceHint")}>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} required />
        </Field>
        <Field label={t("validFor")} hint={lifetimeHint(t, life, kind)}>
          <Select value={life} onChange={(e) => setLife(e.target.value)} options={LIFETIMES.map((l) => ({ value: l.key, label: t(l.key), disabled: l.hours === null && kind !== "device" }))} />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="primary" loading={issue.isPending} disabledReason={perms.reason("iam.serviceTokens.create")}>
            {t("issueToken")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function IssuedNote({ issued, onHide }: { issued: Issued; onHide: () => void }) {
  const t = useT(accessMessages);
  const { principal } = issued;
  return (
    <OneTimeSecret
      title={issued.never_expires ? t("tokenIssuedNever", { subject: principal }) : t("tokenIssued", { subject: principal, expires: formatDateTime(issued.expires_at) })}
      secret={issued.token}
    >
      <p className="mt-2 text-sm text-fg-muted">
        {t("tokenGrantHint")}{" "}
        <Link to={`/access/bindings?principal=${encodeURIComponent(principal)}`} className="font-medium text-link hover:underline">
          {t("tokenGrantLink", { principal })}
        </Link>
      </p>
      <Button size="sm" className="mt-3" onClick={onHide}>
        {t("tokenHide")}
      </Button>
    </OneTimeSecret>
  );
}

function IssuedTokens() {
  const t = useT(accessMessages);
  const tokens = useServiceTokens();
  const revoke = useRevokeServiceToken();
  const perms = usePlatformPermissions(["iam.serviceTokens.revoke"]);
  const [confirm, setConfirm] = useState<ServiceToken | null>(null);
  const now = Date.now();
  const [query, setQuery] = useState("");
  const all = tokens.data ?? [];
  // Those that still work first, the soonest to end leading; then the ended ones, newest first.
  const works = (r: ServiceToken) => !r.revoked_at && (r.never_expires || Date.parse(r.expires_at) > now);
  const ends = (r: ServiceToken) => (r.never_expires ? Infinity : Date.parse(r.expires_at));
  const sorted = [
    ...all.filter(works).sort((a, b) => (ends(a) === ends(b) ? 0 : ends(a) - ends(b))),
    ...all.filter((r) => !works(r)).sort((a, b) => Date.parse(b.issued_at) - Date.parse(a.issued_at)),
  ];
  const rows = query.trim() ? sorted.filter((r) => textMatches(query.trim(), `${r.principal} ${r.subject} ${r.issued_by}`)) : sorted;
  const paged = usePaged(rows, query);
  if (tokens.isPending) return <Loading label={t("issuedTitle")} />;
  if (tokens.isError) return <ErrorState error={tokens.error} onRetry={() => tokens.refetch()} />;
  return (
    <Container title={t("issuedTitle")} actions={<ListFilter count={all.length} value={query} onChange={setQuery} />} flush>
      {all.length === 0 ? (
        <p className="px-[var(--d-pad)] pb-[var(--d-pad)] text-sm text-fg-muted">{t("noIssued")}</p>
      ) : (
        <>
          <Table label={t("issuedTitle")}>
            <thead>
              <tr>
                <Th>{t("colPrincipal")}</Th>
                <Th>{t("colExpiry")}</Th>
                <Th>{t("colIssued")}</Th>
                <Th>
                  <span className="sr-only">{t("colActions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {paged.rows.map((r) => {
                const { state, revoked } = tokenState(r, now);
                const left = (Date.parse(r.expires_at) - now) / 1000;
                return (
                  <tr key={r.id}>
                    <Td>
                      <Link to={`/access/bindings?principal=${encodeURIComponent(r.principal || `${r.kind}:${r.subject}`)}`} className="font-mono text-xs font-medium text-link hover:underline">
                        {r.principal || r.subject}
                      </Link>
                      <span className="block text-xs text-fg-muted">{r.kind === "device" ? t("kindDevice") : r.kind === "service" ? t("kindService") : r.kind || "—"}</span>
                    </Td>
                    <Td>
                      <StatusBadge status={state}>
                        {revoked
                          ? t("revokedAgo", { time: shortDuration(ageSeconds(r.revoked_at, now) ?? 0) })
                          : r.never_expires
                            ? t("neverExpires")
                            : left > 0
                            ? t("expiresIn", { time: shortDuration(left) })
                            : t("expiredAgo", { time: shortDuration(-left) })}
                      </StatusBadge>
                      {revoked && r.revoked_by && <span className="block text-xs text-fg-muted">{t("revokedBy", { who: r.revoked_by })}</span>}
                    </Td>
                    <Td>
                      <span title={formatRelative(r.issued_at, now)}>{formatDateTime(r.issued_at)}</span>
                      <span className="block text-xs text-fg-muted">{t("revokedBy", { who: r.issued_by })}</span>
                    </Td>
                    <Td align="right">
                      {!revoked && (left > 0 || r.never_expires) && (
                        <Button size="sm" variant="ghost" onClick={() => setConfirm(r)} disabledReason={perms.reason("iam.serviceTokens.revoke")} aria-label={t("revokeLabel", { subject: r.subject })}>
                          {t("revoke")}
                        </Button>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          <Pager {...paged.pager} noun={t("tokensNoun")} />
        </>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onCancel={() => {
          setConfirm(null);
          revoke.reset();
        }}
        title={t("revokeTitle", { subject: confirm?.subject ?? "" })}
        description={t("revokeBody", { subject: confirm?.principal || confirm?.subject || "" })}
        cancelLabel={t("cancel")}
        confirmLabel={t("revokeConfirm")}
        busy={revoke.isPending}
        error={revoke.error}
        onConfirm={() => confirm && revoke.mutate(confirm.id, { onSuccess: () => setConfirm(null) })}
      />
    </Container>
  );
}
