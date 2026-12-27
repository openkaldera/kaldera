import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { Download, Plus } from "lucide-react";
import { buttonClass, Button, DataTable, ErrorState, Input, Loading, PageHeader, Select, useNow, type Column } from "@openkaldera/ui";
import { useNotices } from "../api/hooks";
import { useRegistryVolcanoes } from "../api/platform";
import { NOTICE_STATUSES, type Notice } from "../api/schemas";
import { COLOUR_CODES } from "../model/vona";
import { CodeChip } from "../shared/codes";
import { DeliveryText } from "../shared/DeliveryText";
import { usePerms } from "../shared/perms";
import { fmt, useAT } from "../text";
import { ap } from "../shared/paths";
import { StatusBadge } from "./StatusBadge";

const DAY = 86_400_000;

export function NoticesPage() {
  const t = useAT();
  const perms = usePerms();
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();
  const volcano = params.get("volcano") ?? "";
  const status = params.get("status") ?? "";
  const code = params.get("code") ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const q = useNotices({ volcano, status, code, from: from ? new Date(`${from}T00:00:00Z`).toISOString() : undefined, to: to ? new Date(Date.parse(`${to}T00:00:00Z`) + DAY).toISOString() : undefined });
  const vols = useRegistryVolcanoes();
  const volcanoes = vols.data ?? [];
  const many = volcanoes.length > 1;
  const filtered = !!(volcano || status || code || from || to);

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const columns = useMemo<Column<Notice>[]>(
    () => [
      {
        id: "number",
        header: t("colNumber"),
        sortValue: (n) => Date.parse(n.issued_at ?? n.updated_at),
        cell: (n) => (
          <Link to={ap(n.status === "draft" ? `compose/${n.id}` : `notices/${n.id}`)} className="font-medium text-link hover:underline">
            {n.number ?? t("unnumbered")}
            {n.status_indicator ? ` · ${n.status_indicator}` : ""}
          </Link>
        ),
      },
      ...(many ? [{ id: "volcano", header: t("colVolcano"), sortValue: (n: Notice) => n.volcano_name, cell: (n: Notice) => n.volcano_name || n.volcano }] : []),
      {
        id: "code",
        header: t("colCode"),
        sortValue: (n) => n.current_code,
        cell: (n) => (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            {n.previous_code && n.previous_code !== n.current_code && (
              <>
                <CodeChip code={n.previous_code} />
                <span aria-hidden className="text-fg-muted">→</span>
              </>
            )}
            <CodeChip code={n.current_code} />
          </span>
        ),
      },
      { id: "activity", header: t("colActivity"), sortValue: (n) => n.activity, cell: (n) => t(`act_${n.activity}`) },
      { id: "issued", header: t("colIssued"), sortValue: (n) => Date.parse(n.issued_at ?? n.updated_at), cell: (n) => <span className="whitespace-nowrap">{n.issued_at ? fmt.utc(n.issued_at) : <span className="text-fg-muted">{t("notIssued")}</span>}</span> },
      { id: "status", header: t("colStatus"), sortValue: (n) => n.status, cell: (n) => (n.status === "sent" && !n.corrected_by ? <span className="text-fg-muted">{t("status_sent")}</span> : <StatusBadge notice={n} />) },
      { id: "delivery", header: t("colDelivery"), sortValue: (n) => n.delivery?.failed ?? -1, cell: (n) => (n.delivery ? <DeliveryText totals={n.delivery} /> : <span className="text-fg-muted">—</span>) },
    ],
    [t, many],
  );

  if (vols.isPending) return <Loading label={t("loading")} />;
  if (vols.error) return <ErrorState error={vols.error} onRetry={() => void vols.refetch()} />;
  const items = q.data ?? [];

  const exportCsv = () => {
    const head = ["number", "indicator", "volcano", "status", "issued_utc", "previous_code", "current_code", "activity", "cloud", "delivered", "failed", "text"];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = items.map((n) => [n.number ?? "", n.status_indicator, n.volcano_name, n.status, n.issued_at ?? "", n.previous_code ?? "", n.current_code, n.activity, n.cloud_kind === "height" ? String(n.cloud_height_m ?? "") : n.cloud_kind, String(n.delivery?.delivered ?? ""), String(n.delivery?.failed ?? ""), n.text ?? ""].map(esc).join(","));
    const blob = new Blob([[head.join(","), ...rows].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `vona-${new Date(now).toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <PageHeader
        title={t("noticesTitle")}
        actions={
          perms.can("aviation.notices.create") && (
            <Link to={ap("compose")} className={buttonClass("primary")}>
              <Plus aria-hidden className="size-4" />
              {t("composeVona")}
            </Link>
          )
        }
      />
      <div className="mb-[var(--d-gap)] flex flex-wrap items-center gap-2">
        {many && <Select width="auto" aria-label={t("filterVolcano")} value={volcano} onChange={(e) => setParam("volcano", e.target.value)} options={[{ value: "", label: t("allVolcanoes") }, ...volcanoes.map((v) => ({ value: v.id, label: v.display_name }))]} />}
        <Select width="auto" aria-label={t("filterStatus")} value={status} onChange={(e) => setParam("status", e.target.value)} options={[{ value: "", label: t("allStatuses") }, ...NOTICE_STATUSES.map((s) => ({ value: s, label: t(`status_${s}`) }))]} />
        <Select width="auto" aria-label={t("filterCode")} value={code} onChange={(e) => setParam("code", e.target.value)} options={[{ value: "", label: t("allCodes") }, ...COLOUR_CODES.map((c) => ({ value: c, label: t(`code_${c}`) }))]} />
        <span className="flex items-center gap-2">
          <Input type="date" aria-label={t("filterFrom")} title={t("filterFrom")} max={to || undefined} value={from} onChange={(e) => setParam("from", e.target.value)} />
          <span aria-hidden className="text-fg-muted">–</span>
          <Input type="date" aria-label={t("filterTo")} title={t("filterTo")} min={from || undefined} value={to} onChange={(e) => setParam("to", e.target.value)} />
        </span>
        {filtered && (
          <Button size="sm" variant="ghost" onClick={() => setParams({}, { replace: true })}>
            {t("clearFilters")}
          </Button>
        )}
      </div>
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <DataTable
          label={t("noticesTitle")}
          title={t("noticesTable")}
          items={items}
          columns={columns}
          trackBy={(n) => n.id}
          loading={q.isPending}
          loadingText={t("loading")}
          filterPlaceholder={t("searchNotices")}
          filterValue={(n) => [n.number, n.volcano_name, n.remarks, n.text, n.created_by, n.approved_by].filter(Boolean).join(" ")}
          defaultSort={{ columnId: "issued", descending: true }}
          actions={
            <Button size="sm" onClick={exportCsv} disabled={items.length === 0}>
              <Download aria-hidden className="size-4" />
              {t("exportCsv")}
            </Button>
          }
          empty={<p className="px-5 py-8 text-center text-sm text-fg-muted">{t("noMatching")}</p>}
        />
      )}
    </>
  );
}
