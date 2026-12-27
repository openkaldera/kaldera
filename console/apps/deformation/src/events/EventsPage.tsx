/**
 * What happened to the network and the volcano: equipment changes, earthquakes, maintenance, gaps. Every chart in
 * the app draws these, and the ones marked as offsets are estimated in every fit, so this list is shared state.
 */
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { displayZone, useNotify, zoneName } from "@openkaldera/app-sdk";
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, IconButton, Loading, Pager, Select, shortList, Table, Td, Th, usePaged } from "@openkaldera/ui";
import { useDeleteEvent, useEvents } from "../api/client";
import { EVENT_KINDS, type DeformationEvent, type EventKind } from "../api/schemas";
import { timeTicks } from "../model/ticks";
import { day, dayTime } from "../shared/format";
import { DfmPage, ExportMenu, RangeControl, useDfmPermissions, useDT } from "../shared/frame";
import { downloadCsv } from "../shared/csv";
import { useSize } from "../shared/TimePanels";
import { useDfmNetwork } from "../shared/useNetwork";
import { useWorkspace } from "../shared/useWorkspace";
import { EventDialog } from "./EventDialog";
import { KIND_KEY } from "./kinds";

export function EventsPage() {
  const t = useDT();
  const ws = useWorkspace();
  const net = useDfmNetwork();
  const perms = useDfmPermissions();
  const q = useEvents();
  const del = useDeleteEvent();
  const notify = useNotify();
  const [editing, setEditing] = useState<DeformationEvent | "new" | null>(null);
  const [deleting, setDeleting] = useState<DeformationEvent | null>(null);
  const kind = (ws.params.get("kind") ?? "") as EventKind | "";
  const station = ws.params.get("station") ?? "";
  const start = Date.parse(ws.range.from);
  const end = Date.parse(ws.range.to);
  const canEdit = perms.can("deformation.annotations.update");

  const rows = useMemo(
    () =>
      (q.data ?? [])
        .filter((e) => Date.parse(e.at) >= start && Date.parse(e.at) <= end)
        .filter((e) => !kind || e.kind === kind)
        .filter((e) => !station || e.stations.length === 0 || e.stations.includes(station))
        .sort((a, b) => b.at.localeCompare(a.at)),
    [q.data, start, end, kind, station],
  );
  const codes = net.data?.stations.map((s) => s.code) ?? [];
  const { rows: shown, pager } = usePaged(rows, `${kind}|${station}|${start}`);

  const filters = (
    <>
      <Select width="auto" fieldSize="xs" aria-label={t("eventKind")} value={kind} options={[{ value: "", label: t("allKinds") }, ...EVENT_KINDS.map((k) => ({ value: k, label: t(KIND_KEY[k]) }))]} onChange={(e) => ws.set({ kind: e.target.value })} />
      <Select width="auto" fieldSize="xs" aria-label={t("colStation")} value={station} options={[{ value: "", label: t("allStations") }, ...codes.map((c) => ({ value: c, label: c }))]} onChange={(e) => ws.set({ station: e.target.value })} />
    </>
  );
  const actions = (
    <>
      <ExportMenu items={[{ label: t("exportEventsCsv"), disabled: !rows.length, run: () => downloadCsv("deformation-events.csv", [["at", "kind", "title", "stations", "offset", "notes", "created_by"], ...rows.map((e) => [e.at, e.kind, e.title, e.stations.join(" "), e.step ? 1 : 0, e.notes, e.created_by])]) }]} />
      {canEdit && (
        <Button size="sm" variant="primary" onClick={() => setEditing("new")}>
          <Plus aria-hidden className="size-4" />
          {t("addEvent")}
        </Button>
      )}
    </>
  );

  return (
    <DfmPage title={t("eventsTitle")} controls={<RangeControl />} actions={actions}>
      {q.isPending ? (
        <Loading label={t("loading")} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Card>
          <CardHeader title={t("eventsInWindow", { count: rows.length })} actions={filters} />
          {rows.length === 0 ? (
            <EmptyState title={t("noEvents")} description={t("noEventsHint")} />
          ) : (
            <>
              <div className="px-[min(1rem,var(--d-pad))] pb-[var(--d-gap)]">
                <Strip events={rows} start={start} end={end} />
              </div>
              <Table label={t("eventsTitle")}>
                <thead>
                  <tr>
                    <Th>{t("colWhen", { zone: zoneName(displayZone()) })}</Th>
                    <Th>{t("eventTitle")}</Th>
                    <Th>{t("eventKind")}</Th>
                    <Th>{t("eventStations")}</Th>
                    <Th>{t("colBy")}</Th>
                    {canEdit && <Th><span className="sr-only">{t("colActions")}</span></Th>}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => (
                    <tr key={e.id}>
                      <Td className="whitespace-nowrap">{dayTime(e.at)}</Td>
                      <Td className="min-w-60">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {canEdit ? (
                            <button type="button" aria-label={t("editNamed", { title: e.title })} onClick={() => setEditing(e)} className="text-start font-medium text-link hover:underline">{e.title}</button>
                          ) : (
                            <span className="font-medium">{e.title}</span>
                          )}
                          {e.step && <Badge tone="info">{t("offsetEstimated")}</Badge>}
                        </span>
                        {e.notes && <span className="block max-w-prose text-xs text-fg-muted">{e.notes}</span>}
                      </Td>
                      <Td>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: kindColor(e.kind) }} />
                          {t(KIND_KEY[e.kind])}
                        </span>
                      </Td>
                      <Td>{e.stations.length ? shortList(e.stations) : t("allStations")}</Td>
                      <Td><span className="text-xs text-fg-muted">{e.created_by}</span></Td>
                      {canEdit && (
                        <Td align="right">
                          <IconButton icon={Trash2} label={t("deleteNamed", { title: e.title })} onClick={() => setDeleting(e)} />
                        </Td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </Table>
              {rows.length > 25 && <Pager {...pager} noun={t("eventsNoun")} />}
            </>
          )}
        </Card>
      )}
      {editing && net.data && <EventDialog open event={editing === "new" ? null : editing} onClose={() => setEditing(null)} stations={codes} />}
      <ConfirmDialog
        open={!!deleting}
        title={t("deleteEventTitle")}
        description={deleting ? t(deleting.step ? "deleteEventBodyStep" : "deleteEventBody", { title: deleting.title }) : undefined}
        confirmLabel={t("delete")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => { notify({ type: "success", header: t("eventDeleted", { title: deleting.title }) }); setDeleting(null); } })}
      />
    </DfmPage>
  );
}

const kindColor = (k: EventKind) => (k === "earthquake" || k === "eruption" ? "var(--c-warn)" : k === "data_gap" ? "var(--c-bad)" : "var(--c-fg-subtle)");

/** The window as a strip: each event a mark at its day in the colour of its kind, offsets taller. */
function Strip({ events, start, end }: { events: DeformationEvent[]; start: number; end: number }) {
  const t = useDT();
  const [box, { w: W }] = useSize();
  const H = 64;
  const x = (tm: number) => 8 + ((tm - start) / (end - start)) * (W - 16);
  const ticks = timeTicks(start, end, Math.max(2, Math.min(8, Math.floor(W / 110))));
  return (
    <div ref={box} className="min-w-0 overflow-hidden">
      <svg width={W} height={H} className="block font-sans" role="img" aria-label={t("stripLabel", { count: events.length, from: day(start), to: day(end) })}>
        <line x1={8} x2={W - 8} y1={36} y2={36} stroke="var(--c-line)" strokeWidth={2} />
        {ticks.map((tk) => (
          <g key={tk.t}>
            <line x1={x(tk.t)} x2={x(tk.t)} y1={32} y2={40} stroke="var(--c-fg-subtle)" />
            {x(tk.t) > 40 && x(tk.t) < W - 40 && <text x={x(tk.t)} y={58} fontSize={12} textAnchor="middle" fill="var(--c-fg-muted)">{day(tk.t)}</text>}
          </g>
        ))}
        {events.map((e) => {
          const at = x(Date.parse(e.at));
          const color = kindColor(e.kind);
          return (
            <g key={e.id}>
              <line x1={at} x2={at} y1={e.step ? 6 : 18} y2={36} stroke={color} strokeWidth={2} />
              <circle cx={at} cy={e.step ? 6 : 18} r={5} fill={color} stroke="var(--c-surface)" strokeWidth={1.5}>
                <title>{`${dayTime(e.at)} · ${t(KIND_KEY[e.kind])} · ${e.title}${e.step ? ` · ${t("offsetEstimated")}` : ""}`}</title>
              </circle>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
