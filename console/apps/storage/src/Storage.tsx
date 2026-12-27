import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { RefreshCw } from "lucide-react";
import { useStorage, type Storage as View } from "@openkaldera/sdk";
import { Button, ErrorState, Loading, PageHeader, Verdict, type Freshness } from "@openkaldera/ui";
import { verdict } from "./model";
import { StoreDetail } from "./StoreDetail";
import { StoreTable } from "./StoreTable";
import { useStorageText } from "./text";

/** Storage: verdict → a row per store → the selected store's days and parts. */
export function Storage() {
  const x = useStorageText();
  const { t } = x;
  const q = useStorage();
  const qc = useQueryClient();
  const v = q.data;
  return (
    <>
      <PageHeader
        title={t("title")}
        description={v?.at ? t("description", { minutes: Math.round((v.interval_seconds || 300) / 60), at: x.time(v.at) }) : undefined}
        actions={
          <Button onClick={() => qc.invalidateQueries({ queryKey: ["storage"] })}>
            <RefreshCw aria-hidden className="size-4" />
            {t("refresh")}
          </Button>
        }
      />
      {q.isPending ? <Loading /> : q.isError || !v ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <Body v={v} />}
    </>
  );
}

function Body({ v }: { v: View }) {
  const x = useStorageText();
  const { t } = x;
  const [params, setParams] = useSearchParams();
  const selected = params.get("store");
  const select = (id: string | null) => setParams(id ? { store: id } : {}, { replace: true });
  const r = verdict(v);

  let status: Freshness = "unknown";
  let headline = t("verdictMeasuring");
  let detail = "";
  if (r.kind === "ok") {
    status = "ok";
    headline = r.growth !== null ? t("verdictOk", { bytes: x.bytes(r.bytes), stores: r.stores, growth: x.bytes(r.growth) }) : t("verdictOkNoGrowth", { bytes: x.bytes(r.bytes), stores: r.stores });
    detail = r.tightest ? t("verdictTightest", { store: x.name(r.tightest.store.id), days: x.days(r.tightest.days) }) : t("verdictNoDisk");
  } else if (r.kind === "problems") {
    status = r.status;
    headline = t("verdictProblems", { count: r.problems.length, first: x.issue(r.problems[0]!.store, r.problems[0]!.issue) });
    detail = r.problems.slice(1).map((p) => x.issue(p.store, p.issue)).join(" · ");
  }
  const open = v.stores.find((s) => s.id === selected && s.configured && !s.error);

  return (
    <>
      <Verdict status={status} detail={detail || undefined}>
        {headline}
      </Verdict>
      {v.at && (
        <>
          <StoreTable stores={v.stores} open={open?.id ?? null} onOpen={select} />
          {open && (
            <div className="mt-[var(--d-gap-l)]">
              <StoreDetail s={open} onClose={() => select(null)} />
            </div>
          )}
        </>
      )}
    </>
  );
}
