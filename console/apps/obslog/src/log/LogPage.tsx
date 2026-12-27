/**
 * The shifts of the last days as a grid: a row per post, a cell per shift, filled by how many observations it holds
 * and marked when signed. Below, the same shifts day by day.
 */
import { useState } from "react";
import { Link } from "react-router";
import { Lock } from "lucide-react";
import { VolcanoMissing } from "@openkaldera/registry";
import { Badge, Card, EmptyState, ErrorState, Loading, PageHeader, Pager, SegmentedControl, useNow, usePaged } from "@openkaldera/ui";
import { usePosts, useShifts } from "../api/hooks";
import type { Shift } from "../api/schemas";
import { op } from "../shared/paths";
import { useVolcano } from "../shared/volcano";
import { fmt, useOT } from "../text";

const DAY = 86_400_000;
const DAYS = 7;

const overdue = (s: Shift, now: number) => s.status !== "signed" && Date.parse(s.end) < now;

export function LogPage() {
  const t = useOT();
  const now = useNow(60_000);
  const { query, volcano, missing, tz } = useVolcano();
  const posts = usePosts(volcano?.id ?? "");
  const from = new Date(Math.floor((now - DAYS * DAY) / 3_600_000) * 3_600_000).toISOString();
  const shifts = useShifts({ volcano: volcano?.id, from, limit: 500 });

  if (query.isPending) return <Loading label={t("loading")} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (missing) return <VolcanoMissing volcano={missing} app={t("appName")} headingLevel={1} />;
  if (!volcano) return <EmptyState headingLevel={1} title={t("noVolcano")} description={t("noVolcanoBody")} />;

  const list = (shifts.data ?? []).filter((s) => s.volcano === volcano.id || !s.volcano);
  const names = new Map((posts.data ?? []).map((p) => [p.id, p.display_name]));
  const rows = [...new Set([...(posts.data ?? []).filter((p) => p.active).map((p) => p.id), ...list.map((s) => s.post_id)])];

  return (
    <>
      <PageHeader title={t("shiftsTitle")} description={t("shiftsDescription", { volcano: volcano.display_name })} />
      {shifts.isError ? (
        <ErrorState error={shifts.error} onRetry={() => shifts.refetch()} />
      ) : shifts.isPending || posts.isPending ? (
        <Loading label={t("loading")} />
      ) : list.length === 0 ? (
        <EmptyState title={t("noShifts")} description={t("noShiftsBody")} />
      ) : (
        <>
          {posts.isError && (
            <div className="mb-4">
              <ErrorState error={posts.error} onRetry={() => posts.refetch()} />
            </div>
          )}
          <Card className="mb-4 p-4">
            <h2 className="mb-3 text-sm font-semibold text-fg">{t("shiftGridTitle", { days: DAYS })}</h2>
            <ShiftGrid rows={rows} names={names} shifts={list} from={Date.parse(from)} to={now} tz={tz} />
          </Card>
          <ShiftList shifts={list} names={names} now={now} tz={tz} />
        </>
      )}
    </>
  );
}

const LEGEND = [
  { label: "shiftSigned", mark: "border border-fg", is: (s: Shift) => s.status === "signed" },
  { label: "shiftUnsigned", mark: "border-2 border-dashed border-warn", is: overdue },
  { label: "shiftOpen", mark: "", is: (s: Shift, now: number) => s.status !== "signed" && !overdue(s, now) },
] as const;

function ShiftGrid({ rows, names, shifts, from, to, tz }: { rows: string[]; names: Map<string, string>; shifts: Shift[]; from: number; to: number; tz: string }) {
  const t = useOT();
  const span = to - from;
  const most = Math.max(1, ...shifts.map((s) => s.entry_count));
  const days = Array.from({ length: DAYS + 1 }, (_, i) => to - (DAYS - i) * DAY).filter((d) => d >= from);
  return (
    <div className="flex flex-col gap-2">
      {rows.map((post) => (
        <div key={post} className="grid grid-cols-[minmax(0,7rem)_1fr] items-center gap-2 sm:grid-cols-[minmax(0,12rem)_1fr]">
          <span className="truncate text-xs font-medium text-fg">{names.get(post) ?? post}</span>
          <div className="relative h-8 rounded bg-surface-2">
            {shifts
              .filter((s) => s.post_id === post)
              .map((s) => {
                const a = Math.max(from, Date.parse(s.start));
                const b = Math.min(to, Date.parse(s.end));
                if (b <= a) return null;
                const signed = s.status === "signed";
                const late = overdue(s, to);
                const label = t("shiftCell", { post: names.get(post) ?? post, from: fmt.dateTime(s.start, tz), count: s.entry_count, status: t(signed ? "shiftSigned" : late ? "shiftUnsigned" : "shiftOpen") });
                return (
                  <Link
                    key={s.id}
                    to={op(`shifts/${encodeURIComponent(s.id)}`)}
                    aria-label={label}
                    title={label}
                    className={`absolute inset-y-0.5 rounded-sm focus-visible:outline-2 focus-visible:outline-accent ${late ? "border-2 border-dashed" : "border"}`}
                    style={{
                      left: `${((a - from) / span) * 100}%`,
                      width: `max(4px, calc(${((b - a) / span) * 100}% - 2px))`,
                      background: `color-mix(in srgb, var(--c-accent) ${20 + (s.entry_count / most) * 70}%, transparent)`,
                      borderColor: signed ? "var(--c-fg)" : late ? "var(--c-warn)" : "transparent",
                    }}
                  />
                );
              })}
          </div>
        </div>
      ))}
      <div className="grid grid-cols-[minmax(0,7rem)_1fr] gap-2 sm:grid-cols-[minmax(0,12rem)_1fr]">
        <span />
        <div className="relative h-4 text-xs text-fg-muted">
          {days.slice(0, -1).map((d) => (
            <span key={d} className="absolute -translate-x-1/2 whitespace-nowrap max-sm:[&:nth-child(even)]:hidden" style={{ left: `${((d - from) / span) * 100}%` }}>
              {fmt.date(d, tz).replace(/,? \d{4}$/, "")}
            </span>
          ))}
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-3 text-xs text-fg-muted">
        {LEGEND.filter((l) => shifts.some((x) => l.is(x, to))).map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1">
            <span aria-hidden className={`inline-block h-3 w-5 rounded-sm ${l.mark}`} style={{ background: "color-mix(in srgb, var(--c-accent) 55%, transparent)" }} />
            {t(l.label)}
          </span>
        ))}
        <span>{t("legendShade")}</span>
      </p>
    </div>
  );
}

function ShiftList({ shifts, names, now, tz }: { shifts: Shift[]; names: Map<string, string>; now: number; tz: string }) {
  const t = useOT();
  const [show, setShow] = useState<"all" | "unsigned">("all");
  const unsigned = shifts.filter((s) => overdue(s, now));
  const { rows, pager } = usePaged(show === "all" ? shifts : unsigned, show);
  const days: { day: string; shifts: Shift[] }[] = [];
  for (const s of rows) {
    const day = fmt.date(s.start, tz);
    if (days.at(-1)?.day === day) days.at(-1)!.shifts.push(s);
    else days.push({ day, shifts: [s] });
  }
  return (
    <Card>
      <div className="px-4 pt-3">
        <SegmentedControl
          label={t("shiftsShown")}
          value={show}
          onChange={setShow}
          options={[
            { value: "all", label: t("shiftsAll"), count: shifts.length },
            { value: "unsigned", label: t("shiftUnsigned"), count: unsigned.length },
          ]}
        />
      </div>
      {rows.length === 0 && <p className="px-4 py-6 text-sm text-fg-muted">{t("noneUnsigned")}</p>}
      {days.map((d) => (
        <section key={d.day} className="px-4 pt-4 last-of-type:pb-3">
          <h2 className="mb-1 text-sm font-semibold text-fg">{d.day}</h2>
          <ul>
            {d.shifts.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 py-1.5 text-sm md:grid md:grid-cols-[7rem_minmax(0,1fr)_8rem_minmax(0,20rem)]">
                <span className="tabular-nums text-fg-muted">
                  {fmt.time(s.start, tz)}–{fmt.time(s.end, tz)}
                </span>
                <span className="min-w-0">
                  <Link to={op(`shifts/${encodeURIComponent(s.id)}`)} className="font-medium text-link hover:underline">
                    {names.get(s.post_id) ?? s.post_id}
                  </Link>
                  {s.observers.some((o) => o !== s.signed_by) && <span className="ms-2 break-words text-xs text-fg-muted">{s.observers.join(", ")}</span>}
                </span>
                <span className="tabular-nums text-fg-muted">{t("entryCount", { count: s.entry_count })}</span>
                <span className="min-w-0">
                  {s.status === "signed" ? (
                    <span className="inline-flex max-w-full items-center gap-1.5 text-fg-muted">
                      <Lock aria-hidden className="size-3 shrink-0" />
                      <span className="truncate">{t("shiftSignedBy", { who: s.signed_by })}</span>
                    </span>
                  ) : (
                    <Badge tone={overdue(s, now) ? "warn" : "info"}>{t(overdue(s, now) ? "shiftUnsigned" : "shiftOpen")}</Badge>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {pager.total > 25 && <Pager {...pager} noun={t("shiftsNoun")} />}
    </Card>
  );
}
