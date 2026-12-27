import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { clsx } from "clsx";
import { AlarmClock, MailWarning, Plus, ShieldCheck, type LucideIcon } from "lucide-react";
import { Button, buttonClass, Card, Container, EmptyState, ErrorState, Loading, PageHeader, Select, useNow } from "@openkaldera/ui";
import { useNotices, useObservations, useVolcanoStates } from "../api/hooks";
import { useAlertLevels, useRegistryVolcanoes, type PublicLevel, type RegistryVolcano } from "../api/platform";
import type { Notice, VolcanoState } from "../api/schemas";
import type { CodeOrNil } from "../model/vona";
import { CodeBlock, CodeChip, LevelLine } from "../shared/codes";
import { CodeTimeline } from "../shared/CodeTimeline";
import { DeliveryText } from "../shared/DeliveryText";
import { usePerms } from "../shared/perms";
import { DueLine } from "../shared/DueLine";
import { PlumeProfile, type Column } from "../shared/PlumeProfile";
import { fmt, useAT } from "../text";
import { ap } from "../shared/paths";

const DAY = 86_400_000;
const RANGES = [120, 365, 730] as const;
const CODE_RANK: Record<CodeOrNil, number> = { red: 0, orange: 1, yellow: 2, unassigned: 3, nil: 3, green: 4 };
const DUE_RANK: Record<VolcanoState["due"]["state"], number> = { overdue: 0, soon: 1, ok: 2, none: 2 };
const NO_DUE: VolcanoState["due"] = { state: "none", due_at: null, reason: null };

type Level = { level: PublicLevel; since: string } | null;
type Item = { v: RegistryVolcano; state: VolcanoState | null; level: Level; levelError: boolean };

const noticeHref = (n: { id: string; status: Notice["status"] }) => ap(n.status === "draft" ? `compose/${n.id}` : `notices/${n.id}`);
const codeOf = (i: Item): CodeOrNil => i.state?.colour_code ?? "unassigned";
const dueOf = (i: Item) => i.state?.due ?? NO_DUE;
const levelMoved = (i: Item) => !!(i.level && i.state?.last_notice && Date.parse(i.level.since) > Date.parse(i.state.last_notice.sent_at));

export function OverviewPage() {
  const t = useAT();
  const perms = usePerms();
  const now = useNow(60_000);
  const vols = useRegistryVolcanoes();
  const states = useVolcanoStates();
  const recent = useNotices({});
  const ids = useMemo(() => (vols.data ?? []).map((v) => v.id), [vols.data]);
  const levels = useAlertLevels(ids);
  const [range, setRange] = useState<(typeof RANGES)[number]>(120);
  const canCompose = perms.can("aviation.notices.create");

  if (vols.isPending || states.isPending) return <Loading label={t("loading")} />;
  const error = vols.error ?? states.error;
  if (error)
    return (
      <>
        <PageHeader title={t("appName")} />
        <ErrorState error={error} onRetry={() => void (vols.refetch(), states.refetch())} />
      </>
    );

  const byId = new Map((states.data ?? []).map((s) => [s.volcano, s]));
  const items: Item[] = (vols.data ?? [])
    .map((v, i) => ({ v, state: byId.get(v.id) ?? null, level: levels[i]?.data?.current ?? null, levelError: !!levels[i]?.error }))
    .sort((a, b) => Number(dueOf(b).state === "overdue") - Number(dueOf(a).state === "overdue") || CODE_RANK[codeOf(a)] - CODE_RANK[codeOf(b)] || DUE_RANK[dueOf(a).state] - DUE_RANK[dueOf(b).state]);
  const raised = items.filter((i) => CODE_RANK[codeOf(i)] < CODE_RANK.unassigned || DUE_RANK[dueOf(i).state] < DUE_RANK.ok || levelMoved(i));
  const cards = items.length <= 2 ? items : raised;
  const calm = items.filter((i) => !cards.includes(i));
  const all = recent.data ?? [];

  return (
    <>
      <PageHeader
        title={t("appName")}
        actions={
          canCompose && (
            <Link to={ap("compose")} className={buttonClass("primary")}>
              <Plus aria-hidden className="size-4" />
              {t("composeVona")}
            </Link>
          )
        }
      />
      <div className="flex flex-col gap-[var(--d-gap)]">
        {recent.isError && <ErrorState error={recent.error} onRetry={() => recent.refetch()} />}
        <Todo notices={all} now={now} />
        {items.length === 0 ? (
          <Card>
            <EmptyState title={t("noVolcanoes")} description={t("noVolcanoesBody")} headingLevel={2} />
          </Card>
        ) : (
          <>
            {cards.map((i) => (
              <VolcanoCard key={i.v.id} item={i} now={now} canCompose={canCompose} />
            ))}
            {calm.length > 0 && <CalmVolcanoes items={calm} />}
            <Container
              title={t("timelineTitle")}
              actions={<Select width="auto" fieldSize="xs" aria-label={t("timelineRange")} value={String(range)} onChange={(e) => setRange(Number(e.target.value) as (typeof RANGES)[number])} options={RANGES.map((d) => ({ value: String(d), label: t("lastDays", { days: d }) }))} />}
            >
              <CodeTimeline
                from={now - range * DAY}
                to={now}
                linkTo={(id) => ap(`notices/${id}`)}
                lanes={items.map(({ v, state }) => ({
                  key: v.id,
                  label: v.display_name,
                  history: state?.history ?? [],
                  ticks: all.filter((n) => n.volcano === v.id && n.status === "sent").map((n) => ({ at: n.sent_at!, id: n.id, label: t("tickLabel", { number: n.number ?? "", code: t(`code_${n.current_code}`) }), test: !!n.status_indicator })),
                }))}
              />
            </Container>
            {!recent.isError && <Container title={t("recentTitle")} actions={<Link to={ap("notices")} className="text-sm font-medium text-link hover:underline">{t("seeAll")}</Link>} flush>
              {recent.isPending ? <Loading label={t("loading")} /> : <RecentList notices={all.slice(0, 5)} />}
            </Container>}
          </>
        )}
      </div>
    </>
  );
}

/** Notices that wait for a person: approval, or a delivery that failed in the last week. */
function Todo({ notices, now }: { notices: Notice[]; now: number }) {
  const t = useAT();
  const [all, setAll] = useState(false);
  const label = (n: Notice) => `${n.volcano_name || n.volcano} · ${n.number ?? t("unnumbered")}`;
  const rows: { n: Notice; icon: LucideIcon; bad: boolean; text: string }[] = [
    ...notices.filter((n) => n.status === "sent" && n.delivery && n.delivery.failed > 0 && now - Date.parse(n.sent_at!) < 7 * DAY).map((n) => ({ n, icon: MailWarning, bad: true, text: t("todoFailed", { notice: label(n), failed: n.delivery!.failed, total: n.delivery!.total }) })),
    ...notices.filter((n) => n.status === "pending_approval").map((n) => ({ n, icon: ShieldCheck, bad: false, text: t("todoPending", { notice: label(n), ago: fmt.ago(n.updated_at) }) })),
  ];
  if (rows.length === 0) return null;
  const shown = all ? rows : rows.slice(0, 4);
  return (
    <section aria-label={t("todoTitle")} className="rounded-xl bg-warn-soft px-4 py-2">
      <ul className="flex flex-col">
        {shown.map(({ n, icon: Icon, bad, text }) => (
          <li key={n.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm text-fg">
            <Icon aria-hidden className={clsx("size-4 shrink-0", bad ? "text-bad" : "text-warn")} />
            <span className="min-w-0 flex-1">{text}</span>
            <Link to={noticeHref(n)} aria-label={`${bad ? t("seeDelivery") : t("reviewPending")}: ${label(n)}`} className="font-medium text-link hover:underline">
              {bad ? t("seeDelivery") : t("reviewPending")}
            </Link>
          </li>
        ))}
      </ul>
      {rows.length > shown.length && (
        <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
          {t("showMore", { count: rows.length - shown.length })}
        </Button>
      )}
    </section>
  );
}

function VolcanoCard({ item, now, canCompose }: { item: Item; now: number; canCompose: boolean }) {
  const t = useAT();
  const { v, state, level, levelError } = item;
  const code = codeOf(item);
  const last = state?.last_notice ?? null;
  const open = state?.open ?? null;
  const obs = useObservations({ volcano: v.id, from: new Date(Math.floor(now / 3_600_000) * 3_600_000 - DAY).toISOString() });
  const seen = (obs.data ?? []).find((o) => o.height_m !== null);
  const observed = seen ? { topM: seen.height_ref === "abv_source" ? seen.height_m! + (v.elevation_m ?? 0) : seen.height_m!, label: t("plumeObservedMark", { ago: fmt.ago(seen.observed_at) }) } : null;
  const ref = last?.cloud_ref === "abv_source" ? (v.elevation_m ?? 0) : 0;
  const column: Column = last?.cloud_height_m != null ? { kind: "height", topM: last.cloud_height_m + ref, above: false, movement: last.movement } : { kind: last && last.movement !== "no_cloud" ? "unknown" : "none", topM: null, above: false, movement: last?.movement ?? "no_cloud" };
  return (
    <section aria-labelledby={`av-${v.id}`} className="rounded-xl bg-surface p-[var(--d-pad)]">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`av-${v.id}`} className="type-heading text-fg">{v.display_name}</h2>
          <p className="text-xs text-fg-muted">{[v.gvp_number && t("volcanoNumber", { number: v.gvp_number }), v.elevation_m !== null && t("summitM", { m: fmt.num(v.elevation_m) })].filter(Boolean).join(" · ")}</p>
        </div>
        {canCompose && (
          <Link to={open ? noticeHref(open) : ap(`compose?volcano=${encodeURIComponent(v.id)}`)} className="text-sm font-medium text-link hover:underline">
            {!open ? t("composeFor") : open.status === "draft" ? t("continueDraft") : t("reviewPending")}
          </Link>
        )}
      </header>
      <div className="grid grid-cols-1 items-center gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex min-w-0 flex-col gap-4 self-start">
          <CodeBlock code={code} caption={t("aviationCode")} />
          {levelMoved(item) && (
            <p className="flex items-start gap-2 text-sm font-medium text-warn">
              <AlarmClock aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("levelChangedSince", { level: t(`level_${level!.level}`) })}
            </p>
          )}
          <dl className="flex flex-col gap-3 text-sm">
            <Fact label={t("nextNotice")}>
              <DueLine due={dueOf(item)} code={code} />
            </Fact>
            <Fact label={t("latestVona")}>
              {last ? (
                <Link to={ap(`notices/${last.id}`)} className="font-medium text-link hover:underline">
                  {t("latestLine", { number: last.number, ago: fmt.ago(last.sent_at) })}
                </Link>
              ) : (
                <span className="text-fg-muted">{t("noVonaYet")}</span>
              )}
            </Fact>
            <Fact label={t("publicLevel")}>
              <LevelLine level={level?.level ?? null} empty={levelError ? t("levelUnavailable") : t("levelNone")} />
            </Fact>
          </dl>
        </div>
        <PlumeProfile summitM={v.elevation_m} code={code} column={column} observed={observed} height={250} caption={last ? t("plumeLastNotice", { number: last.number }) : t("plumeNoNotice")} />
      </div>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

/** Volcanoes at green or without a code, and with nothing due: one line each. */
function CalmVolcanoes({ items }: { items: Item[] }) {
  const t = useAT();
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 8);
  return (
    <Container title={t("calmTitle")} flush>
      <ul className="divide-y divide-line">
        {shown.map((i) => (
          <li key={i.v.id} className="grid grid-cols-2 items-center gap-x-4 gap-y-1 px-[var(--d-pad)] py-2.5 text-sm md:grid-cols-4">
            <span className="min-w-0 truncate font-medium text-fg">{i.v.display_name}</span>
            <span>
              <CodeChip code={codeOf(i)} />
            </span>
            <LevelLine level={i.level?.level ?? null} empty={i.levelError ? t("levelUnavailable") : t("levelNone")} />
            <span className="text-fg-muted">
              {i.state?.last_notice ? (
                <Link to={ap(`notices/${i.state.last_notice.id}`)} className="text-link hover:underline">
                  {t("latestLine", { number: i.state.last_notice.number, ago: fmt.ago(i.state.last_notice.sent_at) })}
                </Link>
              ) : (
                t("noVonaYet")
              )}
            </span>
          </li>
        ))}
      </ul>
      {items.length > shown.length && (
        <div className="px-[var(--d-pad)] py-2">
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
            {t("showMore", { count: items.length - shown.length })}
          </Button>
        </div>
      )}
    </Container>
  );
}

function RecentList({ notices }: { notices: Notice[] }) {
  const t = useAT();
  if (notices.length === 0) return <EmptyState title={t("noNotices")} description={t("noNoticesBody")} />;
  return (
    <ul className="divide-y divide-line">
      {notices.map((n) => (
        <li key={n.id}>
          <Link to={noticeHref(n)} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-[var(--d-pad)] py-2.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
            <span className="w-24 shrink-0">
              <CodeChip code={n.current_code} />
            </span>
            <span className="min-w-0 flex-1 truncate font-medium text-fg">
              {n.volcano_name || n.volcano} {n.number ? `· ${n.number}` : ""}
              {n.status_indicator ? ` · ${n.status_indicator}` : ""}
            </span>
            <span className="text-fg-muted">
              {n.status === "sent" ? fmt.ago(n.sent_at ?? n.updated_at) : `${t(`status_${n.status}`)} · ${fmt.ago(n.updated_at)}`}
            </span>
            <span className="text-fg-muted sm:w-44 sm:text-end">{n.delivery && <DeliveryText totals={n.delivery} />}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
