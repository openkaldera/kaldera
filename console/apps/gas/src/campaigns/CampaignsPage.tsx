import { useState } from "react";
import { Link } from "react-router";
import { formatDateTime, useNotify, useShell } from "@openkaldera/app-sdk";
import { Button, EmptyState, ErrorState, Field, Input, ListFilter, Loading, Pager, shortList, Table, Td, Textarea, textMatches, Th, usePaged } from "@openkaldera/ui";
import { useCampaigns, useSamples, useSaveCampaign } from "../api/client";
import { SAMPLE_STATES, type Campaign } from "../api/schemas";
import { FormDialog } from "../shared/FormDialog";
import { GasPage, useGasPermissions, useGT, useVolcano } from "../shared/frame";
import { allSample, num, Panel, SampleBadge } from "../shared/ui";

export const STATE_COLOR = { collected: "var(--c-fg-subtle)", in_transit: "var(--c-info)", at_lab: "var(--c-warn)", analysed: "var(--c-ok)", discarded: "var(--c-bad)" } as const;

export function CampaignsPage() {
  const t = useGT();
  const { volcano } = useVolcano();
  const perms = useGasPermissions();
  const list = useCampaigns(volcano?.id ?? null);
  const samples = useSamples(volcano?.id ?? null);
  const [open, setOpen] = useState(false);
  const body = (() => {
    if (list.error || samples.error) return <ErrorState error={list.error ?? samples.error} onRetry={() => { void list.refetch(); void samples.refetch(); }} />;
    if (!list.data || !samples.data) return <Loading label={t("loading")} />;
    const counts = SAMPLE_STATES.map((s) => ({ s, n: samples.data!.filter((x) => x.status === s).length }));
    return (
      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <Panel id="gs-custody" title={t("custodyTitle")}>
          <ol className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {counts.map(({ s, n }, i) => (
              <li key={s} className={`flex items-center gap-2 text-sm ${s === "discarded" ? "sm:ms-auto" : ""}`}>
                {i > 0 && i < 4 && <span aria-hidden className="text-fg-subtle">→</span>}
                <span aria-hidden className="size-2.5 rounded-full" style={{ background: STATE_COLOR[s] }} />
                <span className="type-figure text-lg text-fg">{n}</span>
                <span className="text-fg-muted">{t(`st_${s}`)}</span>
              </li>
            ))}
          </ol>
        </Panel>
        {list.data.length === 0 ? <EmptyState title={t("noCampaigns")} description={t("noCampaignsBody")} headingLevel={2} /> : <Campaigns list={list.data} />}
      </div>
    );
  })();
  return (
    <GasPage title={t("campaignsTitle")} description={t("campaignsDescription")} meta={allSample(list.data ?? []) ? <SampleBadge /> : undefined} actions={perms.can("gas.samples.update") ? <Button variant="primary" onClick={() => setOpen(true)}>{t("newCampaign")}</Button> : undefined}>
      {body}
      {open && volcano && <CampaignDialog volcano={volcano.id} onClose={() => setOpen(false)} />}
    </GasPage>
  );
}

function Campaigns({ list }: { list: Campaign[] }) {
  const t = useGT();
  const [query, setQuery] = useState("");
  const mixed = !allSample(list);
  const found = [...list].sort((a, b) => b.started_on.localeCompare(a.started_on)).filter((c) => textMatches(query, `${c.title} ${c.team.join(" ")} ${c.started_on}`));
  const paged = usePaged(found, query);
  return (
    <Panel id="gs-campaigns" title={t("navCampaigns")} actions={<ListFilter count={list.length} value={query} onChange={setQuery} />}>
      <Table label={t("navCampaigns")}>
        <thead><tr><Th>{t("campaign")}</Th><Th>{t("startedOn")}</Th><Th width="30%">{t("progress")}</Th><Th align="right">{t("hottestC")}</Th></tr></thead>
        <tbody>
          {paged.rows.map((c) => (
            <tr key={c.id}>
              <Td>
                <div className="min-w-40">
                  <Link to={`/gas/campaigns/${c.id}`} className="font-medium text-link hover:underline">{c.title}</Link> {mixed && c.origin === "sample" && <SampleBadge />}
                  <span className="block text-xs text-fg-muted">{shortList(c.team, 3) || "—"}</span>
                </div>
              </Td>
              <Td className="whitespace-nowrap">{formatDateTime(c.started_on, { day: "numeric", month: "short", year: "numeric" })}</Td>
              <Td><Progress c={c} /></Td>
              <Td align="right">{c.stats.max_temperature_c === null ? "—" : num(c.stats.max_temperature_c)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {found.length > 25 && <Pager {...paged.pager} noun={t("campaignsNoun")} />}
    </Panel>
  );
}

function Progress({ c }: { c: Campaign }) {
  const t = useGT();
  const s = c.stats;
  const discarded = s.samples - s.analysed - s.pending;
  const parts = [
    { key: "analysed", n: s.analysed, color: STATE_COLOR.analysed },
    { key: "pending", n: s.pending, color: STATE_COLOR.at_lab },
    { key: "discarded", n: discarded, color: STATE_COLOR.discarded },
  ].filter((p) => p.n > 0);
  return (
    <div className="flex min-w-40 flex-col gap-1">
      <span className="text-xs text-fg-muted">{t("campaignStats", { n: s.samples, analysed: s.analysed, pending: s.pending, discarded })}</span>
      <span aria-hidden className="flex h-1.5 gap-px overflow-hidden rounded-full bg-surface-2">
        {parts.map((p) => <span key={p.key} style={{ width: `${(p.n / Math.max(1, s.samples)) * 100}%`, background: p.color }} />)}
      </span>
    </div>
  );
}

export function CampaignDialog({ volcano, current, onClose }: { volcano: string; current?: Campaign; onClose: () => void }) {
  const t = useGT();
  const notify = useNotify();
  const shell = useShell();
  const m = useSaveCampaign();
  const [title, setTitle] = useState(current?.title ?? "");
  const [start, setStart] = useState(current?.started_on ?? new Date().toISOString().slice(0, 10));
  const [end, setEnd] = useState(current?.ended_on ?? "");
  const [team, setTeam] = useState(current?.team.join(", ") ?? "");
  const [notes, setNotes] = useState(current?.notes ?? "");
  const submit = () =>
    m.mutate({ id: current?.id, body: { volcano_id: volcano, title, started_on: start, ended_on: end || null, team: team.split(",").map((x) => x.trim()).filter(Boolean), notes } }, {
      onSuccess: (c) => { notify({ type: "success", header: t("saved") }); onClose(); if (!current) shell.navigate(`/gas/campaigns/${c.id}`); },
    });
  return (
    <FormDialog open title={current ? t("editCampaign") : t("newCampaign")} submitLabel={t("save")} pending={m.isPending} error={m.error} onClose={onClose} onSubmit={submit}>
      <Field label={t("title")}><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} required /></Field>
      <div className="grid gap-[var(--d-gap)] sm:grid-cols-2">
        <Field label={t("startedOn")}><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label={t("endedOn")}><Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
      </div>
      <Field label={t("team")} hint={t("teamHint")}><Input value={team} onChange={(e) => setTeam(e.target.value)} /></Field>
      <Field label={t("notes")}><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} /></Field>
    </FormDialog>
  );
}
