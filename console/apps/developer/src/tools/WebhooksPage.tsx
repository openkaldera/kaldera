import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { EllipsisVertical, Lock, Plus } from "lucide-react";
import { formatRelative, useNotify, useT } from "@openkaldera/app-sdk";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Badge, Button, buttonClass, ConfirmDialog, Dialog, EmptyState, ErrorNote, ErrorState, Loading, Menu, OneTimeSecret, PageHeader, Panel, type MenuItem, type Tone } from "@openkaldera/ui";
import { useBase } from "../content/useContent";
import { messages } from "../messages";
import { useDeleteEndpoint, useEndpoints, useEventTypes, usePing, useRotateSecret, useSwitchEndpoint, type Endpoint } from "./api";
import { Deliveries } from "./Deliveries";
import { EndpointDialog } from "./EndpointDialog";
import { patternText, stateOf, type EndpointState } from "./model";

const TONE: Record<EndpointState, Tone> = { on: "ok", off: "neutral", stopped: "bad", failing: "warn" };
type Open = { do: "add" } | { do: "edit" | "delete" | "rotate"; endpoint: Endpoint } | { do: "secret"; endpoint: Endpoint; secret: string };

/** Addresses outside that are told when something happens, and what became of each message. */
export function WebhooksPage() {
  const t = useT(messages);
  const perms = usePlatformPermissions(["webhooks.endpoints.read", "webhooks.endpoints.update", "webhooks.deliveries.send"]);
  return perms.can("webhooks.endpoints.read") ? (
    <Webhooks canEdit={perms.can("webhooks.endpoints.update")} canSend={perms.can("webhooks.deliveries.send")} />
  ) : (
    <>
      <PageHeader title={t("navWebhooks")} />
      {perms.pending ? <Loading label={t("loadingWebhooks")} /> : <EmptyState icon={Lock} headingLevel={2} title={t("webhooksForbidden")} description={perms.reason("webhooks.endpoints.read") ?? ""} />}
    </>
  );
}

function Webhooks({ canEdit, canSend }: { canEdit: boolean; canSend: boolean }) {
  const t = useT(messages);
  const base = useBase();
  const notify = useNotify();
  const q = useEndpoints();
  const types = useEventTypes();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<Open | null>(null);
  const turn = useSwitchEndpoint();
  const ping = usePing();
  const remove = useDeleteEndpoint();
  const rotate = useRotateSecret();
  const close = () => setOpen(null);
  const set = (patch: Record<string, string>) =>
    setParams((p) => {
      for (const [k, v] of Object.entries(patch)) if (v) p.set(k, v); else p.delete(k);
      return p;
    }, { replace: true });
  const ask = (next: Open) => {
    remove.reset();
    rotate.reset();
    setOpen(next);
  };
  const items = (e: Endpoint): MenuItem[] => [
    { key: "deliveries", label: t("showDeliveries"), onSelect: () => set({ endpoint: e.id, delivery: "" }) },
    ...(canSend && e.active ? [{ key: "ping", label: t("sendTest"), onSelect: () => ping.mutate(e.id, { onSuccess: (d) => set({ endpoint: e.id, status: "", delivery: d.id }) }) }] : []),
    ...(canEdit ? [
      { key: "edit", label: t("edit"), onSelect: () => ask({ do: "edit", endpoint: e }) },
      { key: "turn", label: t(e.active ? "turnOff" : "turnOn"), onSelect: () => turn.mutate(e, { onSuccess: () => notify({ type: "success", header: t(e.active ? "turnedOff" : "turnedOn", { name: e.display_name }) }) }) },
      { key: "rotate", label: t("newSecret"), onSelect: () => ask({ do: "rotate", endpoint: e }) },
      { key: "delete", label: t("delete"), danger: true, onSelect: () => ask({ do: "delete", endpoint: e }) },
    ] : []),
  ];
  const add = canEdit && <Button variant="primary" disabled={!types.data} onClick={() => ask({ do: "add" })}><Plus aria-hidden className="size-4" />{t("addEndpoint")}</Button>;
  const list = q.data ?? [];
  return (
    <>
      <PageHeader title={t("navWebhooks")} description={t("webhooksDescription")} actions={list.length > 0 && add} />
      <div className="flex flex-col gap-[var(--d-gap)]">
        <ErrorNote error={turn.error ?? ping.error ?? types.error} />
        {q.error && !q.data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Loading label={t("loadingWebhooks")} />
        ) : list.length === 0 ? (
          <EmptyState headingLevel={2} title={t("noHooks")} description={t("noHooksBody")} action={<div className="flex flex-wrap items-center justify-center gap-3">{add}<Link to={`${base}/guides/console/developer-tools`} className="text-sm text-link hover:underline">{t("webhooksGuide")}</Link></div>} />
        ) : (
          <>
            <Panel title={t("endpoints")}>
              <ul className="divide-y divide-line pb-2">
                {list.map((e) => <EndpointRow key={e.id} e={e} items={items(e)} />)}
              </ul>
            </Panel>
            <Deliveries
              endpoints={list} canSend={canSend} endpoint={params.get("endpoint") ?? ""} status={params.get("status") ?? ""} open={params.get("delivery") ?? ""}
              onEndpoint={(endpoint) => set({ endpoint, delivery: "" })} onStatus={(status) => set({ status, delivery: "" })} onOpen={(delivery) => set({ delivery })}
            />
          </>
        )}
      </div>
      {(open?.do === "add" || open?.do === "edit") && (
        <EndpointDialog
          was={open.do === "edit" ? open.endpoint : null} types={types.data ?? []} onClose={close}
          onSaved={(e) => {
            if (e.secret) return setOpen({ do: "secret", endpoint: e, secret: e.secret });
            notify({ type: "success", header: t("endpointSaved", { name: e.display_name }) });
            close();
          }}
        />
      )}
      {open?.do === "secret" && (
        <Dialog open title={t("secretTitle", { name: open.endpoint.display_name })} onClose={close} footer={<Button variant="primary" onClick={close}>{t("secretDone")}</Button>}>
          <OneTimeSecret title={t("secretOnce")} secret={open.secret}><p className="mt-2 text-fg-muted">{t("secretUse")}</p></OneTimeSecret>
        </Dialog>
      )}
      {open?.do === "rotate" && (
        <ConfirmDialog
          open tone="primary" title={t("rotateTitle", { name: open.endpoint.display_name })} description={t("rotateBody")} confirmLabel={t("newSecret")} busy={rotate.isPending} error={rotate.error} onCancel={close}
          onConfirm={() => rotate.mutate(open.endpoint.id, { onSuccess: (e) => setOpen({ do: "secret", endpoint: e, secret: e.secret ?? "" }) })}
        />
      )}
      {open?.do === "delete" && (
        <ConfirmDialog
          open title={t("deleteEndpointTitle", { name: open.endpoint.display_name })} description={t("deleteEndpointBody")} confirmLabel={t("delete")} busy={remove.isPending} error={remove.error} onCancel={close}
          onConfirm={() => remove.mutate(open.endpoint.id, { onSuccess: () => { notify({ type: "success", header: t("endpointDeleted", { name: open.endpoint.display_name }) }); set({ endpoint: "", delivery: "" }); close(); } })}
        />
      )}
    </>
  );
}

function EndpointRow({ e, items }: { e: Endpoint; items: MenuItem[] }) {
  const t = useT(messages);
  const state = stateOf(e);
  const now = Date.now();
  const filters = [e.types.map((p) => patternText(t, p)).join(", "), e.volcanoes.join(", "), e.min_severity && t("severityFrom", { severity: t(`severity_${e.min_severity}`) })].filter(Boolean);
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-sm font-semibold text-fg">{e.display_name}</h3>
          <Badge tone={TONE[state]}>{t(`endpoint_${state}`)}</Badge>
        </div>
        <p translate="no" className="break-all font-mono text-xs text-fg-muted">{e.url}</p>
        <p className="mt-1 text-sm text-fg-muted">{filters.join(" · ")}</p>
        {e.note && <p className="mt-1 text-sm text-fg-muted">{e.note}</p>}
        {state === "stopped" && <p className="mt-1 text-sm text-bad">{t("stoppedBecause", { why: e.stopped })}</p>}
        {state === "failing" && <p className="mt-1 break-words text-sm text-warn">{t("failingSince", { when: formatRelative(e.failing_since!, now), why: e.last_error })}</p>}
        {state === "on" && <p className="mt-1 text-xs text-fg-muted">{e.last_success_at ? t("lastSuccess", { when: formatRelative(e.last_success_at, now) }) : t("neverDelivered")}</p>}
        {e.old_secret_until && Date.parse(e.old_secret_until) > now && <p className="mt-1 text-xs text-fg-muted">{t("oldSecretUntil", { when: formatRelative(e.old_secret_until, now) })}</p>}
      </div>
      <Menu label={t("actionsFor", { name: e.display_name })} items={items} className={buttonClass("ghost", "sm", true)}><EllipsisVertical aria-hidden className="size-4" /></Menu>
    </li>
  );
}
