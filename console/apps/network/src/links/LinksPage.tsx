import { useState } from "react";
import { ArrowRight, EllipsisVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { format, useT } from "@openkaldera/app-sdk";
import { resourceName, usePermissions } from "@openkaldera/sdk";
import { Button, buttonClass, Container, EmptyState, Menu, PageHeader, Pager, SegmentedControl, shortList, Table, TableFooter, Td, TextLink, Th, usePaged } from "@openkaldera/ui";
import { DeleteDialog, LINK_KINDS, LinkDialog, registryMessages, removeLink, siteLabel, type Link as RegLink, type Site } from "@openkaldera/registry";
import { networkMessages } from "../messages";
import { probeText } from "../probeText";
import { LinkDot } from "../places/LinkDot";
import { WithNetwork, type NetworkData } from "../shared/data";
import { FilterSelect, SearchField, useUrlFilters } from "../shared/filters";
import { carriedBy, linkRows, type LinkFilter } from "../shared/model";

const STATES = ["stopped", "unknown", "ok", "unprobed"] as const;

/** Every communications link: its probe state, what it is checked with, and which stations depend on it. */
export function LinksPage() {
  return <WithNetwork>{(d) => <Links {...d} />}</WithNetwork>;
}

function Links({ doc, probes, now }: NetworkData) {
  const t = useT(networkMessages);
  // A link is created between two sites the caller operates; the dialog offers any, the registry checks both ends.
  const siteNames = doc.sites.map((s) => s.name || resourceName("site", s.id));
  const create = usePermissions(siteNames, ["registry.links.create"]);
  const createReason = siteNames.some((n) => n && create.can("registry.links.create", n)) ? undefined : create.reason("registry.links.create");
  const [f, setF] = useUrlFilters(["q", "kind", "state"] as const);
  const [editing, setEditing] = useState<RegLink | "new" | null>(null);
  const [removing, setRemoving] = useState<RegLink | null>(null);
  const filter: LinkFilter = { q: f.q, kind: f.kind, state: f.state as LinkFilter["state"] };
  const rows = linkRows(doc, probes, filter);
  const { rows: page, pager } = usePaged(rows, Object.values(f).join("|"), 25);
  const all = linkRows(doc, probes, { q: "", kind: "", state: "" });
  const linkName = (id: string) => doc.links.find((l) => l.id === id)?.name || resourceName("link", id);
  const linkPerms = usePermissions(rows.map((r) => linkName(r.link.id)), ["registry.links.update", "registry.links.delete"]);
  const canLink = (p: string, id: string) => linkPerms.can(p, linkName(id) ?? "");
  const actionsCol = rows.some((r) => canLink("registry.links.update", r.link.id) || canLink("registry.links.delete", r.link.id));
  const count = (s: string) => all.filter((r) => r.state === s).length;
  const kindLabel = (k: string) => format(registryMessages, `linkKind.${k}` as never);
  const place = (s: Site | undefined, id: string) =>
    s ? (
      <TextLink to={`/network/sites/${encodeURIComponent(s.id)}`}>
        {siteLabel(s)}
      </TextLink>
    ) : (
      <span className="font-mono text-xs text-fg-muted">{id}</span>
    );

  return (
    <>
      <PageHeader
        title={t("linksTitle")}
        actions={
          <Button variant="primary" onClick={() => setEditing("new")} disabled={!!createReason} disabledReason={createReason}>
            <Plus aria-hidden className="size-4" />
            {t("addLink")}
          </Button>
        }
      />

      <Container flush>
        <div className="flex flex-wrap items-center gap-2 px-[var(--d-pad)] py-3">
          <SegmentedControl
            label={t("status")}
            value={filter.state}
            onChange={(v) => setF("state", v)}
            options={[
              { value: "" as LinkFilter["state"], label: t("allLinks"), count: all.length },
              ...STATES.filter((s) => count(s) > 0 || filter.state === s).map((s) => ({ value: s as LinkFilter["state"], label: t(`linkTile_${s}`), title: t(`linkTileHint_${s}`), count: count(s) })),
            ]}
          />
          <div className="flex flex-wrap items-center gap-2 lg:ms-auto">
            <FilterSelect label={t("kind")} value={f.kind} onChange={(v) => setF("kind", v)} options={LINK_KINDS.map((k) => ({ value: k, label: kindLabel(k) }))} />
            <SearchField label={t("filterLinksPlaceholder")} value={f.q} onChange={(v) => setF("q", v)} />
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState title={t("noLinksMatch")} description={t("noMatchBody")} />
        ) : (
          <>
            <Table label={t("linksTitle")}>
              <thead>
                <tr>
                  <Th>{t("linkEnds")}</Th>
                  <Th>{t("status")}</Th>
                  <Th>{t("probeCol")}</Th>
                  <Th>{t("carries")}</Th>
                  {actionsCol && <Th><span className="sr-only">{t("actions")}</span></Th>}
                </tr>
              </thead>
              <tbody>
                {page.map(({ link, from, to, probe, state, carries }) => (
                  <tr key={link.id} className="hover:bg-surface-2/60">
                    <Td>
                      <span className="inline-flex flex-wrap items-center gap-1.5 font-medium">
                        {place(from, link.from_site_id)}
                        <ArrowRight aria-label={t("towards")} className="size-3.5 text-fg-subtle" />
                        {place(to, link.to_site_id)}
                      </span>
                      <div className="text-xs text-fg-muted">
                        {kindLabel(link.kind)} · <span className="font-mono">{link.id}</span>
                      </div>
                    </Td>
                    <Td>
                      <LinkDot state={state} text={probeText(probe, now)} />
                    </Td>
                    <Td mono className="text-xs text-fg-muted">
                      {link.probe?.target ?? probe?.target ?? t("noProbe")}
                      {!link.probe && probe?.target && <div className="font-sans text-fg-subtle">{t("probeFromGateway")}</div>}
                    </Td>
                    <Td>{carries.length ? <span title={carries.map((s) => s.code).join(", ")}>{shortList(carries.map((s) => s.code), 6)}</span> : <span className="text-fg-subtle">—</span>}</Td>
                    {actionsCol && (
                      <Td align="right">
                        <Menu
                          label={`${t("actions")}: ${link.id}`}
                          className={buttonClass("ghost", "sm", true)}
                          items={[
                            ...(canLink("registry.links.update", link.id) ? [{ key: "edit", label: t("actionEdit"), icon: Pencil, onSelect: () => setEditing(link) }] : []),
                            ...(canLink("registry.links.delete", link.id) ? [{ key: "remove", label: t("actionRemove"), icon: Trash2, danger: true, onSelect: () => setRemoving(link) }] : []),
                          ]}
                        >
                          <EllipsisVertical aria-hidden className="size-4" />
                        </Menu>
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
            {rows.length > 25 ? <Pager {...pager} noun={t("linksNoun")} /> : <TableFooter shown={rows.length} total={all.length} noun={t("linksNoun")} />}
          </>
        )}
      </Container>

      {editing && <LinkDialog key={editing === "new" ? "new" : editing.id} open onClose={() => setEditing(null)} doc={doc} link={editing === "new" ? undefined : editing} />}
      <DeleteDialog
        open={removing !== null}
        title={t("removeLinkTitle")}
        body={removing ? t("removeLinkBody", { stations: carriedBy(doc, removing).map((s) => s.code).join(", ") || t("none") }) : ""}
        confirmLabel={t("actionRemove")}
        onClose={() => setRemoving(null)}
        run={(reason) => removeLink(removing!.id, reason)}
      />
    </>
  );
}
