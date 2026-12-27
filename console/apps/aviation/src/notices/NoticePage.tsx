import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowRight, Download, FilePen, Printer, RotateCcw, ShieldCheck, Undo2 } from "lucide-react";
import { useNotify, useShell } from "@openkaldera/app-sdk";
import { Button, buttonClass, Container, CopyButton, DataTable, Dialog, EmptyState, ErrorState, errorSummary, Flashbar, FormField, Loading, PageHeader, Textarea, type Column } from "@openkaldera/ui";
import { useDeliveries, useNotice, useNoticeAction, useObservations, useRetryDeliveries } from "../api/hooks";
import type { Delivery, Notice } from "../api/schemas";
import { CodeChip } from "../shared/codes";
import { ap } from "../shared/paths";
import { usePerms } from "../shared/perms";
import { fmt, useAT } from "../text";
import { DeliveryBadge, StatusBadge, useReasonText } from "./StatusBadge";

export function NoticePage() {
  const t = useAT();
  const { id = "" } = useParams();
  const q = useNotice(id);
  if (q.isPending) return <Loading label={t("loading")} />;
  if (q.isError)
    return (
      <>
        <PageHeader title={t("noticeTitleFallback")} />
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      </>
    );
  return <NoticeView n={q.data} />;
}

export function downloadText(n: Notice) {
  const blob = new Blob([n.text ?? ""], { type: "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${(n.subject ?? "vona").replace(/[^A-Z0-9]+/gi, "-")}.txt`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function NoticeView({ n }: { n: Notice }) {
  const t = useAT();
  const nav = useNavigate();
  const notify = useNotify();
  const { user } = useShell();
  const perms = usePerms();
  const action = useNoticeAction();
  const [returning, setReturning] = useState(false);
  const [approving, setApproving] = useState(false);
  const [comment, setComment] = useState("");
  const own = !!user && n.submitted_by === user.subject;
  const canReview = perms.can("aviation.notices.approve");

  const run = async (a: "approve" | "return" | "correct") => {
    try {
      const out = await action.mutateAsync({ id: n.id, action: a, comment });
      setReturning(false);
      setApproving(false);
      setComment("");
      if (a === "correct") nav(ap(`compose/${out.id}`));
      else if (a === "return") nav(ap(`compose/${out.id}`));
      notify({ type: "success", header: a === "approve" ? t("sent", { number: out.number ?? "" }) : a === "return" ? t("returnedDone") : t("correctionStarted") });
    } catch (e) {
      notify({ type: "error", header: t("actionFailed"), content: errorSummary(e) });
    }
  };

  const title = n.number ? t("noticeTitle", { number: n.number, volcano: n.volcano_name || n.volcano }) : t("noticeTitleDraft", { volcano: n.volcano_name || n.volcano });
  return (
    <>
      <PageHeader
        title={title}
        meta={<StatusBadge notice={n} />}
        actions={
          <>
            {n.status === "pending_approval" && canReview && (
              <>
                <Button variant="primary" onClick={() => setApproving(true)} disabled={own || action.isPending} disabledReason={own ? t("ownNotice") : undefined}>
                  <ShieldCheck aria-hidden className="size-4" />
                  {t("approveSend")}
                </Button>
                <Button onClick={() => setReturning(true)} disabled={own || action.isPending} disabledReason={own ? t("ownNotice") : undefined}>
                  <Undo2 aria-hidden className="size-4" />
                  {t("returnToDrafter")}
                </Button>
              </>
            )}
            {n.status === "draft" && perms.can("aviation.notices.create") && (
              <Link to={ap(`compose/${n.id}`)} className={buttonClass("primary")}>
                <FilePen aria-hidden className="size-4" />
                {t("editDraft")}
              </Link>
            )}
            {n.status === "sent" && !n.corrected_by && perms.can("aviation.notices.create") && (
              <Button onClick={() => run("correct")} loading={action.isPending}>
                <RotateCcw aria-hidden className="size-4" />
                {t("correct")}
              </Button>
            )}
            {n.text && (
              <Link to={ap(`notices/${n.id}/print`)} className={buttonClass("secondary")}>
                <Printer aria-hidden className="size-4" />
                {t("printView")}
              </Link>
            )}
          </>
        }
      />
      <div className="mb-[var(--d-gap)] flex flex-col gap-3 empty:hidden">
        {n.status_indicator && <Flashbar tone="warn" title={t("indicatorBanner", { indicator: n.status_indicator })} />}
        {n.corrected_by && (
          <Flashbar tone="warn" title={t("correctedBanner")}>
            <Link to={ap(`notices/${n.corrected_by}`)} className="font-medium text-link hover:underline">
              {t("openCorrection")}
            </Link>
          </Flashbar>
        )}
        {n.corrects && (
          <Flashbar tone="info" title={t("correctsBanner")}>
            <Link to={ap(`notices/${n.corrects}`)} className="font-medium text-link hover:underline">
              {t("openCorrected")}
            </Link>
          </Flashbar>
        )}
        {n.status === "pending_approval" && <Flashbar tone="info" title={t("pendingBanner", { by: n.submitted_by })}>{own ? t("pendingOwn") : canReview ? t("pendingReview") : t("pendingWait")}</Flashbar>}
      </div>

      <div className="flex flex-col gap-[var(--d-gap)]">
        <div className="grid grid-cols-1 items-start gap-[var(--d-gap)] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Container
            title={n.status === "sent" ? t("textAsSent") : t("textAwaiting")}
            description={n.subject ?? undefined}
            actions={
              n.text && (
                <>
                  <CopyButton text={n.text} label={t("copyText")} />
                  <Button size="sm" onClick={() => downloadText(n)}>
                    <Download aria-hidden className="size-4" />
                    {t("downloadTxt")}
                  </Button>
                </>
              )
            }
            flush
          >
            {n.text ? <pre tabIndex={0} aria-label={t("textAsSent")} className="overflow-auto whitespace-pre-wrap break-words px-5 py-4 font-mono text-sm leading-6 text-fg">{n.text}</pre> : <p className="px-5 py-4 text-sm text-fg-muted">{t("noTextYet")}</p>}
          </Container>
          <Facts n={n} />
        </div>
        {n.status === "sent" && <Deliveries n={n} />}
      </div>

      <Dialog
        open={approving}
        title={t("approveTitle")}
        description={t("approveBody")}
        onClose={() => setApproving(false)}
        footer={
          <>
            <Button onClick={() => setApproving(false)}>{t("cancel")}</Button>
            <Button variant="primary" loading={action.isPending} onClick={() => run("approve")}>
              {t("approveSend")}
            </Button>
          </>
        }
      >
        <pre tabIndex={0} aria-label={t("textAwaiting")} className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-surface-2 p-3 font-mono text-xs leading-5 text-fg">{n.text}</pre>
      </Dialog>
      <Dialog
        open={returning}
        title={t("returnTitle")}
        description={t("returnBody")}
        onClose={() => setReturning(false)}
        footer={
          <>
            <Button onClick={() => setReturning(false)}>{t("cancel")}</Button>
            <Button variant="primary" loading={action.isPending} disabled={!comment.trim()} disabledReason={!comment.trim() ? t("commentRequired") : undefined} onClick={() => run("return")}>
              {t("returnToDrafter")}
            </Button>
          </>
        }
      >
        <FormField label={t("returnComment")} stretch>
          <Textarea rows={4} value={comment} onChange={(e) => setComment(e.target.value)} />
        </FormField>
      </Dialog>
    </>
  );
}

/** What the notice says in short, who handled it and when, and the observations behind it. */
function Facts({ n }: { n: Notice }) {
  const t = useAT();
  const changed = !!n.previous_code && n.previous_code !== n.current_code;
  const row = (label: string, value: ReactNode) => (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 py-1 text-sm">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-fg">{value}</dd>
    </div>
  );
  return (
    <Container title={t("factsTitle")}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {changed && <CodeChip code={n.previous_code!} />}
        {changed && <ArrowRight aria-label={t("changedTo")} className="size-4 text-fg-muted" />}
        <CodeChip code={n.current_code} size="md" />
      </div>
      <dl>
        {row(t("fIssued"), n.issued_at ? `${fmt.utc(n.issued_at)} UTC` : t("notIssued"))}
        {row(t("fActivity"), t(`act_${n.activity}`))}
        {row(t("fCloudKind"), n.cloud_kind === "height" && n.cloud_height_m !== null ? t("obsHeight", { m: fmt.num(n.cloud_height_m), ref: t(`ref_${n.cloud_ref}`) }) : t(`cloud_${n.cloud_kind}`))}
      </dl>
      <Evidence n={n} />
      <h3 className="mb-2 mt-5 text-sm font-semibold text-fg">{t("historyTitle")}</h3>
      <ol className="flex flex-col gap-2">
        {[...n.history].reverse().map((h, i) => (
          <li key={i} className="text-sm">
            <p className="break-words text-fg">{t(`hist_${h.action}`, { by: h.by })}</p>
            <p className="text-xs text-fg-muted">{fmt.dateTime(h.at)}</p>
            {h.comment && <p className="mt-1 rounded-md bg-surface-2 px-2 py-1 text-fg">{h.comment}</p>}
          </li>
        ))}
      </ol>
    </Container>
  );
}

function Evidence({ n }: { n: Notice }) {
  const t = useAT();
  const obs = useObservations({ volcano: n.volcano });
  if (n.observation_ids.length === 0) return null;
  const list = (obs.data ?? []).filter((o) => n.observation_ids.includes(o.id));
  return (
    <>
      <div className="mb-2 mt-5 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-fg">{t("secEvidence")}</h3>
        <Link to={ap(`observations?volcano=${encodeURIComponent(n.volcano)}`)} aria-label={t("openObservations")} className="text-sm text-link hover:underline">
          {t("seeAll")}
        </Link>
      </div>
      <ul className="flex flex-col gap-2 text-sm">
        {list.map((o) => (
          <li key={o.id}>
            <p className="text-fg">{o.height_m !== null ? t("obsHeight", { m: fmt.num(o.height_m), ref: t(`ref_${o.height_ref}`) }) : t("obsNoHeight")}</p>
            <p className="text-xs text-fg-muted">
              {t(`src_${o.source}`)} · {fmt.dateTime(o.observed_at)}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}

const DELIVERY_ORDER = { bad: 0, wait: 1, ok: 2 } as const;
const outcome = (d: Delivery): keyof typeof DELIVERY_ORDER => (["delivered", "read"].includes(d.status) || (d.channel === "aftn" && d.status === "sent") ? "ok" : d.status === "failed" || d.status === "excluded" ? "bad" : "wait");
const isStub = (d: Delivery) => d.reason === "gateway_stub";

/** One row per recipient, failures first. */
function Deliveries({ n }: { n: Notice }) {
  const t = useAT();
  const perms = usePerms();
  const notify = useNotify();
  const reason = useReasonText();
  const q = useDeliveries(n.id, true);
  const retry = useRetryDeliveries();
  const rows = q.data ?? [];
  const count = (o: keyof typeof DELIVERY_ORDER) => rows.filter((d) => outcome(d) === o).length;
  const retryable = rows.some((d) => d.retryable || d.reason === "no_contact");
  const columns = useMemo<Column<Delivery>[]>(
    () => [
      { id: "state", header: t("colStatus"), sortValue: (d) => DELIVERY_ORDER[outcome(d)], cell: (d) => <DeliveryBadge d={d} /> },
      { id: "name", header: t("colRecipient"), sortValue: (d) => d.recipient_name, cell: (d) => <span className="font-medium">{d.recipient_name}</span> },
      { id: "kind", header: t("colKind"), sortValue: (d) => d.kind, cell: (d) => t(`kind_${d.kind as "vaac"}`) },
      {
        id: "address",
        header: t("colAddress"),
        cell: (d) => (
          <span className="break-all text-fg-muted">
            {t(`channel_${d.channel}`)} · {d.address}
          </span>
        ),
      },
      { id: "reason", header: t("colReason"), cell: (d) => (isStub(d) ? null : reason(d.reason)) },
      { id: "updated", header: t("colUpdated"), sortValue: (d) => (d.updated_at ? Date.parse(d.updated_at) : 0), cell: (d) => <span className="whitespace-nowrap text-fg-muted">{d.updated_at ? fmt.ago(d.updated_at) : "—"}</span> },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  );
  if (q.isPending) return <Loading />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <DataTable
      label={t("deliveriesTitle")}
      title={t("deliveriesTitle")}
      description={
        rows.length > 0 && (
          <>
            {t("deliverySummary", { delivered: count("ok"), waiting: count("wait"), failed: count("bad") })}
            {rows.some(isStub) && <span className="block">{reason("gateway_stub")}</span>}
          </>
        )
      }
      items={rows}
      columns={columns}
      trackBy={(d) => d.recipient_id}
      filterPlaceholder={t("searchRecipients")}
      filterValue={(d) => `${d.recipient_name} ${d.address}`}
      defaultSort={{ columnId: "state", descending: false }}
      actions={
        perms.can("aviation.notices.send") &&
        retryable && (
          <Button
            size="sm"
            loading={retry.isPending}
            onClick={() =>
              retry.mutate(n.id, {
                onSuccess: (r) => notify({ type: "success", header: t("retried", { count: r.retried }) }),
                onError: (e) => notify({ type: "error", header: t("actionFailed"), content: errorSummary(e) }),
              })
            }
          >
            <RotateCcw aria-hidden className="size-4" />
            {t("retryFailed")}
          </Button>
        )
      }
      empty={<EmptyState title={t("noDeliveries")} description={t("noDeliveriesBody")} />}
    />
  );
}
