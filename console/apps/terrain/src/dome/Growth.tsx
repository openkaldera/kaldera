import { useState } from "react";
import { Download } from "lucide-react";
import { useDisplayZone } from "@openkaldera/app-sdk";
import { Alert, Button, download, EmptyState, ErrorState, FigureStrip, Loading, Panel, SegmentedControl, toCsv } from "@openkaldera/ui";
import { useGrowth, useSurveys, type Comparison, type Growth as Series, type GrowthPoint, type Survey, type Volcano } from "../api";
import { useTT } from "../messages";
import { day, one, volumeText, whole, withError } from "../texts";
import { Change } from "./Change";
import { OutlineDialog } from "./OutlineDialog";
import { VolumeChart } from "./VolumeChart";

type Props = { v: Volcano; canOutline: boolean; chosen: string | null; onChoose: (id: string) => void; onMaps: () => void };
type Known = Comparison & { volume_m3: number; plus_minus_m3: number };
export const known = (c: Comparison | null): Known | null => (c && c.volume_m3 !== null && c.plus_minus_m3 !== null ? (c as Known) : null);

export function Growth(p: Props) {
  const t = useTT();
  const growth = useGrowth(p.v.id);
  const surveys = useSurveys(p.v.id);
  const [drawing, setDrawing] = useState(false);
  const error = growth.error ?? surveys.error;
  if (error && !(growth.data && surveys.data)) return <ErrorState error={error} onRetry={() => { void growth.refetch(); void surveys.refetch(); }} />;
  if (!growth.data || !surveys.data) return <Loading label={t("loading")} />;
  const g = growth.data;
  const all = new Map(surveys.data.surveys.map((s) => [s.id, s]));
  const last = g.surveys.at(-1);
  const latest = last && all.get(last.survey);
  const draw = (label: string, primary = false) => p.canOutline && latest && <Button size={primary ? "md" : "sm"} variant={primary ? "primary" : "ghost"} onClick={() => setDrawing(true)}>{label}</Button>;
  return (
    <>
      {!latest ? (
        <EmptyState title={t("noDome")} description={t("noDomeBody")} headingLevel={2} action={<Button variant="primary" onClick={p.onMaps}>{t("openMaps")}</Button>} />
      ) : !g.outline ? (
        <EmptyState title={t("noOutline")} description={t(p.canOutline ? "noOutlineBody" : "noOutlineReviewer")} headingLevel={2} action={draw(t("drawOutline"), true)} />
      ) : (
        <Shown {...p} g={g} all={all} draw={draw(t("changeOutline"))} />
      )}
      {drawing && latest && <OutlineDialog v={p.v} survey={latest} onClose={() => setDrawing(false)} />}
    </>
  );
}

function Shown({ v, g, all, chosen, onChoose, onMaps, draw }: Props & { g: Series; all: Map<string, Survey>; draw: React.ReactNode }) {
  const t = useTT();
  const zone = useDisplayZone();
  const [since, setSince] = useState<"before" | "reference">("before");
  const points = g.surveys;
  const now = points.find((p) => p.survey === chosen) ?? points.at(-1)!;
  const survey = all.get(now.survey);
  const reference = g.reference ? all.get(g.reference) : undefined;
  const total = known(now.since_reference);
  const top = now.since_reference?.top_m[1] ?? now.since_before?.top_m[1] ?? null;
  const other = since === "before" ? now.before : g.reference === now.survey ? null : g.reference;
  const change = since === "before" ? now.since_before : now.since_reference;
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {g.pending > 0 && <Alert type="info">{t("comparing", { n: g.pending })}</Alert>}
      <FigureStrip
        label={t("growthFigures")}
        items={[
          { label: t("volumeSince", { date: reference ? day(reference.surveyed_at, zone) : "—" }), value: total ? volumeText(t, total.volume_m3) : now.survey === g.reference ? t("countedFrom") : "—", hint: total ? t("plusMinus", { n: volumeText(t, total.plus_minus_m3) }) : undefined },
          { label: t("rate"), value: now.rate ? t("perDay", { n: whole(now.rate.m3_per_day) }) : "—", hint: now.rate ? t("rateHint", { n: whole(Math.ceil(now.rate.plus_minus)), days: one(now.rate.days) }) : undefined },
          { label: t("highest"), value: top === null ? "—" : `${whole(top)} m`, hint: t("aboveSea") },
          { label: t("survey"), value: day(now.at, zone), hint: survey?.title },
        ]}
      />
      <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
          <Panel title={t("volumeTitle")}>
            <div className="px-4 pb-4 pt-2"><VolumeChart points={points} reference={g.reference} chosen={now.survey} onChoose={onChoose} /></div>
          </Panel>
          <Panel
            title={t("surveysTitle")}
            actions={<div className="flex flex-wrap items-center gap-x-2">{draw}<Button size="sm" variant="ghost" onClick={onMaps}>{t("openMaps")}</Button><Button size="sm" variant="ghost" onClick={() => save(v, g, all, t)}><Download aria-hidden className="size-4" />{t("csv")}</Button></div>}
          >
            <Table points={points} all={all} reference={g.reference} chosen={now.survey} onChoose={onChoose} />
            <p className="px-4 pb-4 pt-2 text-xs text-fg-muted">{t("errorHint")}</p>
          </Panel>
        </div>
        <Panel title={t("changeTitle")} actions={<SegmentedControl size="xs" label={t("comparedWith")} value={since} onChange={setSince} options={[{ value: "before", label: t("theOneBefore") }, { value: "reference", label: t("theFirst") }]} />}>
          <div className="px-4 pb-4 pt-2">
            {!survey ? null : !other ? (
              <p className="text-sm text-fg-muted">{t("nothingBefore")}</p>
            ) : (
              <Change key={`${survey.id}:${other}`} v={v} survey={survey} other={all.get(other)} change={change} />
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Table({ points, all, reference, chosen, onChoose }: { points: GrowthPoint[]; all: Map<string, Survey>; reference: string | null; chosen: string; onChoose: (id: string) => void }) {
  const t = useTT();
  const zone = useDisplayZone();
  const head = "px-2 py-1.5 font-medium first:ps-4 last:pe-4";
  const cell = "px-2 py-1.5 tabular-nums first:ps-4 last:pe-4";
  return (
    <div role="region" aria-label={t("surveysTitle")} tabIndex={0} className="max-h-[28rem] overflow-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{t("surveysTitle")}</caption>
        <thead className="sticky top-0 bg-surface text-xs text-fg-muted">
          <tr>
            <th scope="col" className={`${head} text-left`}>{t("survey")}</th>
            <th scope="col" className={`${head} text-right`}>{t("volume")}</th>
            <th scope="col" className={`${head} text-right`}>{t("rateColumn")}</th>
            <th scope="col" className={`${head} text-right`}>{t("covered")}</th>
          </tr>
        </thead>
        <tbody>
          {[...points].reverse().map((p) => {
            const total = known(p.since_reference);
            const share = p.since_before?.covered ?? p.since_reference?.covered ?? null;
            return (
              <tr key={p.survey} className={`border-t border-line ${p.survey === chosen ? "bg-accent-soft" : ""}`}>
                <th scope="row" className={`${cell} text-left font-medium`}>
                  <button type="button" aria-pressed={p.survey === chosen} onClick={() => onChoose(p.survey)} className="text-left text-link hover:underline">{day(p.at, zone)}</button>
                  <span className="block text-xs font-normal text-fg-muted">{all.get(p.survey)?.title}</span>
                </th>
                <td className={`${cell} text-right`}>{p.survey === reference ? t("countedFrom") : total ? withError(t, total.volume_m3, total.plus_minus_m3) : "—"}</td>
                <td className={`${cell} text-right`}>{p.rate ? `${whole(p.rate.m3_per_day)} ± ${whole(Math.ceil(p.rate.plus_minus))}` : "—"}</td>
                <td className={`${cell} text-right ${share !== null && share < 0.8 ? "font-semibold text-warn" : ""}`}>{share === null ? "—" : `${Math.round(share * 100)}%`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function save(v: Volcano, g: Series, all: Map<string, Survey>, t: ReturnType<typeof useTT>) {
  const rows: (string | number)[][] = [
    ["survey", "surveyed_at", "volume_since_reference_m3", "plus_minus_m3", "growth_m3_per_day", "growth_plus_minus", "days_since_before", "covered_percent", "top_m"],
    ...g.surveys.map((p) => {
      const c = p.since_reference ?? p.since_before;
      return [all.get(p.survey)?.title ?? p.survey, p.at, p.survey === g.reference ? 0 : (p.since_reference?.volume_m3 ?? ""), p.since_reference?.plus_minus_m3 ?? "", p.rate?.m3_per_day ?? "", p.rate?.plus_minus ?? "", p.rate?.days ?? "", c ? Math.round(c.covered * 100) : "", c?.top_m[1] ?? ""];
    }),
  ];
  download(`${t("fileDome")}-${v.id}.csv`, toCsv(rows));
}
