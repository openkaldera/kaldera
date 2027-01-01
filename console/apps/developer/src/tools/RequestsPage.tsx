import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { clsx } from "clsx";
import { Pause, Play } from "lucide-react";
import { formatBytes, formatDateTime, formatNumber, useT } from "@openkaldera/app-sdk";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { Alert, Button, EmptyState, ErrorState, errorHelp, FormField, Input, KeyValuePairs, Loading, PageHeader, SegmentedControl, Select, When } from "@openkaldera/ui";
import { useBase } from "../content/useContent";
import { messages } from "../messages";
import { MethodBadge } from "../shared/parts";
import { useApiRequests, type ApiRequest } from "./api";
import { OpenRow, statusClass } from "./parts";

const SPANS = ["900", "3600", "86400"] as const;
const WHOSE = ["mine", "all", "one"] as const;
const EXAMPLE = "service:my-program";
const CALLER = /^(user|service):[^\s"\\`]{1,254}$/;
const REQUEST = /^[A-Za-z0-9._-]{1,128}$/;
const CLOCK = { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" } as const;
const key = (r: ApiRequest) => `${r.request_id}|${r.service}|${r.time}`;

/** What people and programs asked of the APIs, and what became of it. */
export function RequestsPage() {
  const t = useT(messages);
  const base = useBase();
  const perms = usePlatformPermissions(["logs.lines.read"]);
  const readsAll = perms.can("logs.lines.read");
  const [params, setParams] = useSearchParams();
  const [live, setLive] = useState(true);
  const [open, setOpen] = useState("");
  const set = (k: string, v: string) =>
    setParams((p) => {
      if (v) p.set(k, v);
      else p.delete(k);
      return p;
    }, { replace: true });
  const whose = readsAll ? (WHOSE.find((w) => w === params.get("whose")) ?? "mine") : "mine";
  const typed = (params.get("caller") ?? "").trim();
  const id = (params.get("id") ?? "").trim();
  const span = SPANS.find((x) => x === params.get("span")) ?? "3600";
  const outcome = params.get("outcome") === "problems" ? "problems" : "all";
  const badCaller = whose === "one" && typed !== "" && !CALLER.test(typed);
  const badId = id !== "" && !REQUEST.test(id);
  const caller = whose === "all" ? "*" : whose === "one" && typed && !badCaller ? typed : "";
  const waiting = whose === "one" && !caller;
  const q = useApiRequests({ caller, outcome, seconds: Number(span), id: badId ? "" : id }, live);
  const list = waiting ? [] : (q.data?.requests ?? []);
  const filtered = id !== "" || outcome === "problems";
  return (
    <>
      <PageHeader title={t("navRequests")} description={t("requestsDescription")} />
      <div className="flex flex-col gap-[var(--d-gap)]">
        <div className="flex flex-wrap items-end gap-3">
          {readsAll && <FormField label={t("whose")}><Select value={whose} onChange={(e) => set("whose", e.target.value)} options={WHOSE.map((w) => ({ value: w, label: t(`whose_${w}`) }))} /></FormField>}
          {whose === "one" && (
            <FormField label={t("caller")} errorText={badCaller ? t("badCaller") : null}>
              <Input value={params.get("caller") ?? ""} onChange={(e) => set("caller", e.target.value)} placeholder={EXAMPLE} spellCheck={false} className="font-mono" />
            </FormField>
          )}
          <FormField label={t("period")}><Select value={span} onChange={(e) => set("span", e.target.value)} options={SPANS.map((x) => ({ value: x, label: t(`span_${x}`) }))} /></FormField>
          <FormField label={t("requestId")} errorText={badId ? t("badRequestId") : null}>
            <Input value={params.get("id") ?? ""} onChange={(e) => set("id", e.target.value)} spellCheck={false} className="font-mono" />
          </FormField>
          <SegmentedControl label={t("outcome")} value={outcome} onChange={(v) => set("outcome", v === "all" ? "" : v)} options={[{ value: "all", label: t("outcome_all") }, { value: "problems", label: t("outcome_problems") }]} />
          <Button aria-pressed={!live} onClick={() => setLive(!live)}>{live ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}{t(live ? "pause" : "resume")}</Button>
        </div>
        <Alert type="info" announce={false}>
          {t("requestsKept")}{" "}
          <Link to={`${base}/guides/console/developer-tools`} className="text-link underline">{t("requestsGuide")}</Link>
        </Alert>
        {q.error && !q.data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : waiting ? (
          <EmptyState headingLevel={2} title={t("typeCaller")} description={t("typeCallerBody")} />
        ) : !q.data ? (
          <Loading label={t("loadingRequests")} />
        ) : list.length === 0 ? (
          <EmptyState headingLevel={2} title={t("noRequests")} description={t(filtered ? "noRequestsFilter" : "noRequestsBody")} />
        ) : (
          <section aria-label={t("navRequests")} className="overflow-hidden rounded-xl bg-surface">
            <ul className="divide-y divide-line">
              {list.map((r) => <Row key={key(r)} r={r} showCaller={caller === "*"} open={open === key(r)} onToggle={() => setOpen(open === key(r) ? "" : key(r))} />)}
            </ul>
            {q.data.truncated && <p className="border-t border-line px-4 py-2 text-xs text-fg-muted">{t("requestsTruncated", { count: list.length })}</p>}
          </section>
        )}
      </div>
    </>
  );
}

function Row({ r, showCaller, open, onToggle }: { r: ApiRequest; showCaller: boolean; open: boolean; onToggle: () => void }) {
  const t = useT(messages);
  const help = errorHelp({ code: r.code });
  return (
    <OpenRow
      open={open} onToggle={onToggle}
      summary={
        <>
          <time dateTime={r.time} className="w-36 shrink-0 tabular-nums text-fg-muted">{formatDateTime(r.time, CLOCK)}</time>
          <span className={clsx("rounded-md px-2 py-0.5 font-mono text-xs font-bold", statusClass(r.status))}>{r.status}</span>
          <MethodBadge method={r.method} />
          <span translate="no" className="min-w-0 flex-1 basis-60 break-all font-mono text-[0.8125rem] text-fg">{`${r.service} ${r.path}`}</span>
          {showCaller && <span translate="no" className="max-w-60 truncate text-xs text-fg-muted">{r.caller || t("noCaller")}</span>}
          {r.code && <span translate="no" className="font-mono text-xs text-fg-muted">{r.code}</span>}
          <span className="w-16 shrink-0 text-end text-xs tabular-nums text-fg-muted">{t("ms", { n: formatNumber(r.duration_ms) })}</span>
        </>
      }
    >
      {(r.error || help) && (
        <div className="type-measure flex flex-col gap-1 text-sm">
          {r.error && <p className="break-words font-medium text-fg">{r.field ? `${r.field}: ${r.error}` : r.error}</p>}
          {help && <p className="text-fg-muted">{`${help.cause} ${help.fix}`}</p>}
        </div>
      )}
      <KeyValuePairs
        columns={4}
        items={[
          { label: t("time"), value: <When at={r.time} /> },
          { label: t("requestId"), value: <code translate="no" className="break-all font-mono text-xs">{r.request_id}</code> },
          { label: t("caller"), value: r.caller || t("noCaller") },
          { label: t("via"), value: r.via || "—" },
          { label: t("queryNames"), value: r.query.length ? <code translate="no" className="font-mono text-xs">{r.query.join(", ")}</code> : "—" },
          { label: t("bodySize"), value: formatBytes(r.body_bytes) },
          { label: t("took"), value: t("ms", { n: formatNumber(r.duration_ms) }) },
        ]}
      />
    </OpenRow>
  );
}
