import { useId, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { clsx } from "clsx";
import { Ban, CheckCircle2, Copy, Download, FileCode2, Moon, MoreHorizontal, Pencil, RotateCcw, Send, Trash2, XCircle } from "lucide-react";
import { useNotify, zoneName } from "@openkaldera/app-sdk";
import { Button, buttonClass, ConfirmDialog, Container, ErrorState, errorSummary, Flashbar, Loading, Menu, PageHeader, tabId, Tabs, type MenuItem } from "@openkaldera/ui";
import { useBroadcast, useBroadcastAction, useChannels, useDeleteBroadcast, useGroups, useOrganisations, useRecipients, useSettings } from "../api/hooks";
import type { Broadcast, Recipient } from "../api/schemas";
import { capXml, reportCsv } from "../model/cap";
import { needsApproval } from "../model/checks";
import { download } from "../model/csv";
import { PreviewPanel } from "../previews/PreviewPanel";
import { DecideDialog } from "../templates/TemplatePage";
import { usePerms } from "../shared/perms";
import { BroadcastStatusBadge, ChannelIcons, GroupChip, PriorityBadge } from "../shared/ui";
import { fmt, useBT } from "../text";
import { ByChannel, DeliveryOverTime, FailureReasons, KeyFigures } from "./Analytics";
import { RecipientsTable } from "./Recipients";

type Tab = "delivery" | "recipients" | "message";

export function BroadcastPage() {
  const t = useBT();
  const { id = "" } = useParams();
  const b = useBroadcast(id);
  if (b.isPending) return <Loading />;
  if (b.isError)
    return (
      <>
        <PageHeader title={t("broadcastsTitle")} />
        <ErrorState error={b.error} onRetry={() => b.refetch()} />
      </>
    );
  return <Detail b={b.data} />;
}

function Detail({ b }: { b: Broadcast }) {
  const t = useBT();
  const perms = usePerms();
  const notify = useNotify();
  const navigate = useNavigate();
  const panel = useId();
  const launched = !["draft", "pending_approval", "approved"].includes(b.status);
  const recipients = useRecipients(b.id, b.status === "sending" || b.status === "scheduled");
  const action = useBroadcastAction();
  const del = useDeleteBroadcast();
  const settings = useSettings();
  const channels = useChannels();
  const [confirm, setConfirm] = useState<null | "cancel" | "retry" | "send" | "delete">(null);
  const [deciding, setDeciding] = useState<null | "approve" | "reject">(null);
  const list: Recipient[] = recipients.data?.recipients ?? [];
  const retryable = list.filter((r) => r.status === "failed" && r.retryable).length;
  const run = (a: "cancel" | "retry" | "send" | "approve" | "reject", done: string, comment?: string) =>
    action.mutate(
      { id: b.id, action: a, comment },
      {
        onSuccess: () => {
          notify({ type: "success", header: done });
          setConfirm(null);
          setDeciding(null);
        },
        onError: (e) => notify({ type: "error", header: errorSummary(e) }),
      },
    );
  const start = Date.parse(b.held_until ?? b.scheduled_at ?? b.sent_at ?? b.updated_at);
  const tabs: { id: Tab; label: string }[] = [
    ...(launched ? [{ id: "delivery" as const, label: t("tabDelivery") }, { id: "recipients" as const, label: t("tabRecipients", { count: b.recipient_count }) }] : []),
    { id: "message", label: t("tabMessageDetails") },
  ];
  const [params, setParams] = useSearchParams();
  const tab: Tab = tabs.find((x) => x.id === params.get("tab"))?.id ?? (launched && b.totals.total > 0 ? "delivery" : "message");
  const setTab = (x: Tab) => setParams({ tab: x }, { replace: true });
  const canSend = perms.can("broadcast.messages.send");
  const approvalNeeded = settings.data ? needsApproval(b.priority, settings.data) : true;
  const emailSender = channels.data?.find((c) => c.id === "email")?.config.from_address ?? "";
  const canWrite = perms.can("broadcast.messages.create");
  const more: MenuItem[] = [
    ...(launched && list.length > 0 ? [{ key: "report", label: t("exportReport"), icon: Download, onSelect: () => download(`broadcast-${b.id}-report.csv`, reportCsv(list)) }] : []),
    ...(b.cap
      ? [{ key: "cap", label: t("exportCap"), icon: FileCode2, onSelect: () => download(`broadcast-${b.id}.cap.xml`, capXml(b, emailSender || "observatory@example.org", channels.data?.find((c) => c.id === "email")?.config.from_name ?? ""), "application/xml") }]
      : []),
    ...(canWrite ? [{ key: "copy", label: t("duplicate"), icon: Copy, onSelect: () => navigate(`/broadcast/compose?copy=${b.id}`) }] : []),
    ...(!launched && canWrite ? [{ key: "delete", label: t("delete"), icon: Trash2, danger: true, onSelect: () => setConfirm("delete") }] : []),
  ];

  return (
    <>
      <PageHeader
        title={b.title}
        meta={
          <>
            <PriorityBadge priority={b.priority} size="md" />
            <BroadcastStatusBadge status={b.status} />
            <ChannelIcons channels={b.channels} />
            {b.review?.decision === "approved" && b.status !== "pending_approval" && <span>{t("approvedBanner", { who: b.review.by, when: fmt.dateTime(b.review.at) })}</span>}
            {b.request_ack && <span>{t("ackRequested")}</span>}
            {b.fallback_sms && <span>{t("fallbackOn")}</span>}
          </>
        }
        description={t("createdBy", { who: b.created_by || t("unknownPerson"), when: fmt.dateTime(b.created_at) })}
        actions={
          <>
            {["draft", "pending_approval", "approved"].includes(b.status) && canWrite && (
              <Link to={`/broadcast/compose/${b.id}`} className={buttonClass("secondary")}>
                <Pencil aria-hidden className="size-4" />
                {t("edit")}
              </Link>
            )}
            {(b.status === "approved" || (b.status === "draft" && !approvalNeeded)) && canSend && (
              <Button variant="primary" onClick={() => setConfirm("send")}>
                <Send aria-hidden className="size-4" />
                {b.scheduled_at ? t("scheduleButton") : t("sendNow")}
              </Button>
            )}
            {(b.status === "scheduled" || b.status === "sending") && canSend && (
              <Button variant="danger" onClick={() => setConfirm("cancel")}>
                <Ban aria-hidden className="size-4" />
                {t(b.status === "scheduled" ? "cancelSchedule" : "stopSending")}
              </Button>
            )}
            {retryable > 0 && canSend && !["scheduled"].includes(b.status) && (
              <Button onClick={() => setConfirm("retry")}>
                <RotateCcw aria-hidden className="size-4" />
                {t("retryFailed", { count: retryable })}
              </Button>
            )}
            {more.length > 0 && (
              <Menu label={t("moreActions")} className={buttonClass("ghost", "md", true)} items={more}>
                <MoreHorizontal aria-hidden className="size-4" />
              </Menu>
            )}
          </>
        }
      />
      <Banners b={b} onDecide={setDeciding} />
      {launched && b.totals.total > 0 && (
        <div className="mb-[var(--d-gap)]">
          <KeyFigures b={b} />
        </div>
      )}
      {tabs.length > 1 && <Tabs label={t("broadcastSections")} tabs={tabs} value={tab} onChange={setTab} panelId={panel} />}
      <div {...(tabs.length > 1 ? { role: "tabpanel", id: panel, "aria-labelledby": tabId(panel, tab), className: "pt-5" } : {})}>
        {tab === "delivery" ? (
          recipients.isPending ? (
            <Loading />
          ) : recipients.isError ? (
            <ErrorState error={recipients.error} onRetry={() => recipients.refetch()} />
          ) : (
            <div className="flex flex-col gap-[var(--d-gap)]">
              <ByChannel b={b} />
              <div className={clsx("grid gap-[var(--d-gap)]", list.some((r) => r.status === "failed") && "xl:grid-cols-2")}>
                <FailureReasons id={b.id} recipients={list} />
                <DeliveryOverTime recipients={list} start={start} />
              </div>
              {b.status === "scheduled" && <p className="text-sm text-fg-muted">{t("scheduledNothingYet", { when: fmt.dateTime(start) })}</p>}
            </div>
          )
        ) : tab === "recipients" ? (
          recipients.isPending ? <Loading /> : recipients.isError ? <ErrorState error={recipients.error} onRetry={() => recipients.refetch()} /> : <RecipientsTable recipients={list} excluded={recipients.data.excluded} />
        ) : (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            <Container title={t("previewTitle")}>
              <PreviewPanel variants={b.content} channels={b.channels} values={b.variables} languageMode={b.language_mode} />
            </Container>
            <Details b={b} />
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirm === "cancel"}
        title={b.status === "scheduled" ? t("cancelScheduleTitle") : t("stopSendingTitle")}
        description={b.status === "scheduled" ? t("cancelScheduleBody") : t("stopSendingBody")}
        confirmLabel={b.status === "scheduled" ? t("cancelSchedule") : t("stopSending")}
        busy={action.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run("cancel", t("broadcastCancelled"))}
      />
      <ConfirmDialog
        open={confirm === "retry"}
        tone="primary"
        title={t("retryTitle", { count: retryable })}
        description={t("retryBody")}
        confirmLabel={t("retryFailed", { count: retryable })}
        busy={action.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run("retry", t("retrying", { count: retryable }))}
      />
      <ConfirmDialog
        open={confirm === "send"}
        tone={b.priority === "emergency" ? "destructive" : "primary"}
        title={b.scheduled_at ? t("confirmScheduleTitle", { when: fmt.dateTime(b.scheduled_at) }) : t("confirmSendNowTitle")}
        description={t("confirmSendNowBody")}
        confirmLabel={b.scheduled_at ? t("scheduleButton") : t("sendNow")}
        busy={action.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run("send", b.scheduled_at ? t("broadcastScheduled") : t("broadcastSending"))}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        title={t("deleteBroadcastTitle", { name: b.title })}
        description={t("deleteBroadcastBody")}
        confirmLabel={t("delete")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => setConfirm(null)}
        onConfirm={() => del.mutate(b.id, { onSuccess: () => (notify({ type: "success", header: t("broadcastDeleted") }), navigate("/broadcast/broadcasts")) })}
      />
      <DecideDialog
        mode={deciding}
        busy={action.isPending}
        subject={deciding === "approve" ? t("approveBroadcastBody", { count: b.recipient_count }) : t("rejectBroadcastBody")}
        onClose={() => setDeciding(null)}
        onConfirm={(comment) => run(deciding!, deciding === "approve" ? t("broadcastApproved") : t("broadcastReturned"), comment)}
      />
    </>
  );
}

function Banners({ b, onDecide }: { b: Broadcast; onDecide: (m: "approve" | "reject") => void }) {
  const t = useBT();
  const perms = usePerms();
  const out = [];
  if (b.status === "pending_approval")
    out.push(
      <Flashbar key="a" tone="warn" title={t("pendingBanner", { who: b.submitted_by })}>
        <span className="block">{t("pendingBannerBody", { when: fmt.dateTime(b.submitted_at ?? b.updated_at) })}</span>
        {perms.can("broadcast.messages.approve") && (
          <span className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="primary" onClick={() => onDecide("approve")}>
              <CheckCircle2 aria-hidden className="size-4" />
              {t("approve")}
            </Button>
            <Button size="sm" variant="danger" onClick={() => onDecide("reject")}>
              <XCircle aria-hidden className="size-4" />
              {t("reject")}
            </Button>
          </span>
        )}
      </Flashbar>,
    );
  if (b.review?.decision === "rejected" && b.status !== "pending_approval")
    out.push(
      <Flashbar key="r" tone="bad" title={t("returnedBanner", { who: b.review.by, when: fmt.dateTime(b.review.at) })}>
        {b.review.comment || undefined}
      </Flashbar>,
    );
  if (b.held_until && b.status === "scheduled")
    out.push(
      <Flashbar key="q" tone="info" title={t("heldBanner", { when: fmt.dateTime(b.held_until) })}>
        <span className="inline-flex items-center gap-1.5">
          <Moon aria-hidden className="size-4" />
          {t("heldBannerBody")}
        </span>
      </Flashbar>,
    );
  if (b.status === "scheduled" && !b.held_until && b.scheduled_at) out.push(<Flashbar key="s" tone="info" title={t("scheduledBanner", { when: fmt.dateTime(b.scheduled_at, b.timezone), tz: zoneName(b.timezone) })} />);
  if (b.cancelled_at) out.push(<Flashbar key="c" tone="warn" title={t("cancelledBanner", { who: b.cancelled_by, when: fmt.dateTime(b.cancelled_at) })} />);
  return out.length ? <div className="mb-5 flex flex-col gap-3">{out}</div> : null;
}

function Details({ b }: { b: Broadcast }) {
  const t = useBT();
  const groups = useGroups();
  const orgs = useOrganisations();
  const row = (k: string, v: React.ReactNode) => v && (
    <div className="grid gap-1 py-1.5 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <dt className="text-xs font-medium text-fg-muted">{k}</dt>
      <dd className="min-w-0 break-words text-sm text-fg">{v}</dd>
    </div>
  );
  type Entry = { at: string; text: string; note?: string };
  const entries: (Entry | "" | null)[] = [
    { at: b.created_at, text: t("evCreated", { who: b.created_by }) },
    b.submitted_at && { at: b.submitted_at, text: t("evSubmitted", { who: b.submitted_by }) },
    b.review && { at: b.review.at, text: t(b.review.decision === "approved" ? "evApproved" : "evReturned", { who: b.review.by }), note: b.review.comment },
    b.sent_at && { at: b.sent_at, text: t(b.scheduled_at ? "evScheduled" : "evSent", { who: b.sent_by }) },
    b.cancelled_at && { at: b.cancelled_at, text: t("evCancelled", { who: b.cancelled_by }) },
  ];
  const timeline = entries.filter((x): x is Entry => !!x);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Container title={t("audienceTitle")}>
        <dl className="divide-y divide-line">
          {row(
            t("audGroups"),
            b.audience.groups.length ? (
              <span className="flex flex-wrap gap-1">
                {b.audience.groups.map((g) => {
                  const grp = groups.data?.find((x) => x.id === g);
                  return grp ? <GroupChip key={g} name={grp.display_name} colour={grp.colour} dynamic={grp.kind === "dynamic"} /> : <span key={g}>{g}</span>;
                })}
              </span>
            ) : null,
          )}
          {row(t("audOrgs"), b.audience.organisations.map((o) => orgs.data?.find((x) => x.id === o)?.display_name ?? o).join(", "))}
          {row(t("audPeople"), b.audience.contacts.length ? t("contactsCount", { count: b.audience.contacts.length }) : null)}
          {row(t("leftOutByHand"), b.audience.exclude.length ? t("contactsCount", { count: b.audience.exclude.length }) : null)}
          {row(t("fLanguageMode"), b.language_mode === "auto" ? t("lang_auto") : t(`lang_${b.language_mode}`))}
          {row(t("fTemplate"), b.template_id ? <Link to={`/broadcast/templates/${b.template_id}`} className="text-link hover:underline">{t("versionN", { n: b.template_version ?? 0 })}</Link> : t("noTemplate"))}
        </dl>
      </Container>
      {b.cap && (
        <Container title={t("capTitle")}>
          <dl className="divide-y divide-line">
            {row(t("capEvent"), b.cap.event)}
            {row(t("capArea"), b.cap.area)}
            {row(t("capSeverity"), t(`sev_${b.cap.severity}`))}
            {row(t("capUrgency"), t(`urg_${b.cap.urgency}`))}
            {row(t("capCertainty"), t(`cer_${b.cap.certainty}`))}
            {row(t("capExpiresDate"), b.cap.expires ? fmt.dateTime(b.cap.expires) : "—")}
            {b.cap.instruction && row(t("capInstruction"), b.cap.instruction)}
          </dl>
        </Container>
      )}
      <Container title={t("historyTitle")}>
        <ol className="flex flex-col gap-3">
          {timeline
            .sort((x, y) => Date.parse(x.at) - Date.parse(y.at))
            .map((e, i) => (
              <li key={i} className="text-sm">
                <span className="text-fg">{e.text}</span>
                {e.note && <p className="text-fg-muted">{e.note}</p>}
                <time dateTime={e.at} className="block text-xs text-fg-muted">
                  {fmt.dateTime(e.at)}
                </time>
              </li>
            ))}
        </ol>
      </Container>
    </div>
  );
}
