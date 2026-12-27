import { useMemo, useState } from "react";
import { useT, format } from "@openkaldera/app-sdk";
import { assetsMessages } from "./messages";
import { Plus, ArrowRightLeft } from "lucide-react";
import { resourceName, usePermissions } from "@openkaldera/sdk";
import { Button, Container, EmptyState, ErrorState, FilterBar, IconButton, Loading, PageHeader, Pager, Select, Status, Table, tally, Td, TextLink, Th, usePaged, type Tone } from "@openkaldera/ui";
import { lifecycleLabel, siteLocation, useCreateAnywhere, useNetwork } from "@openkaldera/registry";
import type { NetworkDocument } from "@openkaldera/registry";
import { AssetDialog, TransitionDialog } from "@openkaldera/registry";

export const LIFECYCLE_TONE: Record<string, Tone> = { in_stock: "info", installed: "ok", in_repair: "bad", decommissioned: "neutral" };

const FILTERS = ["all", "installed", "in_stock", "in_repair", "decommissioned"] as const;
const kindLabel = (kind: string) => kind.replace(/[_-]/g, " ");
type Filter = (typeof FILTERS)[number];

export function AssetsPage() {
  const t = useT(assetsMessages);
  const net = useNetwork();
  if (net.isPending) return <Loading label={t("loadingAssets")} />;
  if (net.isError) return <ErrorState error={net.error} onRetry={() => net.refetch()} />;
  return <AssetsView doc={net.data} />;
}

function locationOf(doc: NetworkDocument, a: NetworkDocument["assets"][number]): string {
  if (a.site_id) return siteLocation(doc, a.site_id);
  if (a.placement.kind === "storage") return format(assetsMessages, "storeLocation", { store: a.placement.store ?? "—" });
  return "—";
}

function AssetsView({ doc }: { doc: NetworkDocument }) {
  const t = useT(assetsMessages);
  const create = useCreateAnywhere(doc, "registry.assets.create");
  const assetName = (id: string) => doc.assets.find((a) => a.id === id)?.name || resourceName("asset", id);
  const assetPerms = usePermissions(doc.assets.map((a) => assetName(a.id)), ["registry.assets.update"]);
  const canChange = (id: string) => assetPerms.can("registry.assets.update", assetName(id) ?? "");
  const anyChange = doc.assets.some((a) => canChange(a.id));
  const [filter, setFilter] = useState<Filter>("all");
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const [registering, setRegistering] = useState(false);
  const [moving, setMoving] = useState<NetworkDocument["assets"][number] | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: doc.assets.length };
    for (const a of doc.assets) c[a.lifecycle] = (c[a.lifecycle] ?? 0) + 1;
    return c;
  }, [doc]);

  const kinds = tally(doc.assets, (a) => a.kind);
  const rows = doc.assets.filter((a) => {
    const q = query.trim().toLowerCase();
    return (filter === "all" || a.lifecycle === filter) && (kind === "" || a.kind === kind) && (q === "" || `${a.asset_tag} ${a.model} ${a.serial} ${locationOf(doc, a)}`.toLowerCase().includes(q));
  });
  const paged = usePaged(rows, `${filter} ${kind} ${query}`);

  return (
    <>
      <PageHeader
        title={t("assets")}
        actions={<Button variant="primary" onClick={() => setRegistering(true)} disabled={!create.can} disabledReason={create.reason}><Plus aria-hidden className="size-4" />{t("registerAsset")}</Button>}
      />
      <Container flush>
        <div role="group" aria-label={t("lifecycleState")} className="flex flex-wrap gap-1 border-b border-line px-5 pt-3">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`-mb-px flex items-center gap-2 border-b-2 px-3 pb-2.5 text-sm ${filter === f ? "border-accent font-medium text-fg" : "border-transparent text-fg-muted hover:text-fg"}`}
            >
              {f === "all" ? t("all") : lifecycleLabel(f)}
              <span className="rounded bg-surface-2 px-1.5 text-xs tabular-nums text-fg-muted">{counts[f] ?? 0}</span>
            </button>
          ))}
        </div>
        <FilterBar
          label={t("searchAssets")}
          value={query}
          onChange={setQuery}
          placeholder={t("searchByTagModel")}
          count={rows.length}
          actions={
            kinds.length > 1 && (
              <Select
                width="auto"
                aria-label={t("kind")}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                options={[{ value: "", label: t("anyKind") }, ...kinds.map((k) => ({ value: k.key, label: t("kindCount", { kind: kindLabel(k.key), count: k.count }) }))]}
              />
            )
          }
        />
        {rows.length === 0 ? (
          <EmptyState headingLevel={2} title={t("noAssetsMatch")} description={doc.assets.length === 0 ? t("registerTheFirstAsset") : t("tryAnotherStateOr")} />
        ) : (
          <>
            <Table label={t("assets")}>
              <thead>
                <tr>
                  <Th>{t("tag")}</Th>
                  <Th>{t("model")}</Th>
                  <Th>{t("kind")}</Th>
                  <Th>{t("state")}</Th>
                  <Th>{t("location")}</Th>
                  {anyChange && <Th><span className="sr-only">{t("actions")}</span></Th>}
                </tr>
              </thead>
              <tbody>
                {paged.rows.map((a) => {
                  const meta = { tone: LIFECYCLE_TONE[a.lifecycle] ?? ("neutral" as Tone), label: lifecycleLabel(a.lifecycle) };
                  return (
                    <tr key={a.id} className="hover:bg-surface-2/60">
                      <Td mono className="whitespace-nowrap">
                        <TextLink to={`/assets/${encodeURIComponent(a.id)}`}>
                          {a.asset_tag}
                        </TextLink>
                      </Td>
                      <Td>
                        <div className="min-w-36 font-medium">{a.model}</div>
                        <div className="type-caption font-mono">{a.serial}</div>
                      </Td>
                      <Td>{kindLabel(a.kind)}</Td>
                      <Td><Status tone={meta.tone}>{meta.label}</Status></Td>
                      <Td>{locationOf(doc, a)}</Td>
                      {anyChange && (
                        <Td align="right">
                          {canChange(a.id) && a.lifecycle !== "decommissioned" && (
                            <IconButton icon={ArrowRightLeft} label={t("changeStateOf", { asset_tag: a.asset_tag })} onClick={() => setMoving(a)} />
                          )}
                        </Td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            <Pager {...paged.pager} noun={t("assets2")} />
          </>
        )}
      </Container>

      <AssetDialog open={registering} onClose={() => setRegistering(false)} doc={doc} />
      {moving && <TransitionDialog open onClose={() => setMoving(null)} assetId={moving.id} assetTag={moving.asset_tag} from={moving.lifecycle} doc={doc} />}
    </>
  );
}
