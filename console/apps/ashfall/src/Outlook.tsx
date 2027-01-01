import { useMemo, useState } from "react";
import { formatDateTime, formatRelative, useDisplayZone } from "@openkaldera/app-sdk";
import { ChanceCell, ChanceKey, CHANCES } from "@openkaldera/registry";
import { Alert, Button, EmptyState, ErrorState, Loading, Panel, SegmentedControl } from "@openkaldera/ui";
import { useOutlook, useScenarios, type Run, type Volcano } from "./api";
import { useAT } from "./messages";
import { firstSlot, HOUR } from "./model";
import { LevelPicker, Result, type LevelChoice } from "./Result";
import { when } from "./texts";

export function Outlook({ v, now, level, onLevel, onScenarios }: LevelChoice & { v: Volcano; now: number; onScenarios: () => void }) {
  const t = useAT();
  const outlook = useOutlook(v.id);
  const scenarios = useScenarios(v.id);
  const [scenario, setScenario] = useState("");
  const [slot, setSlot] = useState("");
  const all = outlook.data?.runs;
  const choices = useMemo(() => {
    const first = new Map<string, Run>();
    for (const r of all ?? []) if (r.scenario && !first.has(r.scenario.id)) first.set(r.scenario.id, r);
    return [...first.values()].sort((a, b) => a.eruption.column_m[1] - b.eruption.column_m[1]).map((r) => r.scenario!);
  }, [all]);

  const error = outlook.error ?? scenarios.error;
  if (error && !(outlook.data && scenarios.data)) return <ErrorState error={error} onRetry={() => { void outlook.refetch(); void scenarios.refetch(); }} />;
  if (!all || !scenarios.data) return <Loading label={t("loading")} />;
  if (choices.length === 0) {
    if (!v.settings.outlook.enabled) return <EmptyState title={t("outlookOff")} description={t("outlookOffBody")} headingLevel={2} />;
    if (!scenarios.data.scenarios.some((s) => s.state === "approved"))
      return <EmptyState title={t("noApproved")} description={t("noApprovedBody")} headingLevel={2} action={<Button onClick={onScenarios}>{t("openScenarios")}</Button>} />;
    if (v.wind.state !== "ok") return <EmptyState title={t("outlookNoWind")} description={t("outlookNoWindBody")} headingLevel={2} />;
    return <EmptyState title={t("outlookSoon")} description={t("outlookSoonBody")} headingLevel={2} />;
  }

  const chosen = choices.find((c) => c.id === scenario) ?? choices[0]!;
  const runs = all.filter((r) => r.scenario?.id === chosen.id).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const start = runs.some((r) => r.start === slot) ? slot : firstSlot(runs, now);
  const run = runs.find((r) => r.start === start)!;
  const shownLevel = Math.min(level, run.levels.length - 1);
  const updated = outlook.data?.updated_at;
  return (
    <div className="flex flex-col gap-[var(--d-gap)]">
      {!v.settings.outlook.enabled && <Alert type="info" header={t("outlookOff")} announce={false}>{t("outlookLast")}</Alert>}
      <Panel title={t("slotsTitle")} actions={<LevelPicker levels={run.levels} level={shownLevel} onLevel={onLevel} />}>
        <div className="flex flex-col gap-3 px-4 pb-4 pt-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <SegmentedControl label={t("scenario")} value={chosen.id} onChange={setScenario} options={choices.map((c) => ({ value: c.id, label: c.title }))} />
            <p className="text-xs text-fg-muted">{t("slotsHint")}{updated ? ` ${t("updated", { when: formatRelative(updated, now) })}` : ""}</p>
          </div>
          <Slots runs={runs} level={shownLevel} chosen={run.start} onChoose={setSlot} />
          <ChanceKey label={t("chance")} />
        </div>
      </Panel>
      <Result id={run.id} v={v} level={level} onLevel={onLevel} now={now} />
    </div>
  );
}

function Slots({ runs, level, chosen, onChoose }: { runs: Run[]; level: number; chosen: string; onChoose: (start: string) => void }) {
  const t = useAT();
  const zone = useDisplayZone();
  const names = new Map(runs.flatMap((r) => r.places.map((p) => [p.id, p.name] as const)));
  const chance = (r: Run, id: string) => r.places.find((p) => p.id === id)?.chance[level] ?? null;
  const rows = [...names]
    .map(([id, name]) => {
      const cells = runs.map((r) => chance(r, id));
      return { id, name, cells, most: Math.max(0, ...cells.map((c) => c ?? 0)) };
    })
    .sort((a, b) => b.most - a.most || a.name.localeCompare(b.name));
  const shown = rows.filter((r) => r.most >= CHANCES[0]);
  const hour = (ms: number) => formatDateTime(ms, { hour: "2-digit", hourCycle: "h23", timeZone: zone }).slice(0, 2);
  const day = (ms: number) => formatDateTime(ms, { weekday: "short", day: "numeric", timeZone: zone });
  const days: { day: string; span: number }[] = [];
  for (const r of runs) {
    const d = day(Date.parse(r.start));
    if (days.at(-1)?.day === d) days.at(-1)!.span++;
    else days.push({ day: d, span: 1 });
  }
  return (
    <div role="region" aria-label={t("slotsTitle")} tabIndex={0} className="max-h-96 overflow-auto">
      <table className="w-full table-fixed border-separate border-spacing-0.5 text-sm" style={{ minWidth: `${7 + runs.length * 3.5}rem` }}>
        <colgroup><col className="w-28" /><col span={runs.length} /></colgroup>
        <caption className="sr-only">{t("slotsTitle")}</caption>
        <thead className="sticky top-0 z-10 bg-surface text-xs text-fg-muted">
          <tr>
            <td />
            {days.map((d) => <th key={d.day} scope="colgroup" colSpan={d.span} className="whitespace-nowrap px-1 text-left font-medium">{d.day}</th>)}
          </tr>
          <tr>
            <th scope="col" className="text-left font-medium">{t("place")}</th>
            {runs.map((r) => {
              const from = Date.parse(r.start);
              const on = r.start === chosen;
              return (
                <th key={r.id} scope="col" className="p-0">
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={t("showSlot", { from: when(from, zone), to: when(from + r.window_h * HOUR, zone) })}
                    onClick={() => onChoose(r.start)}
                    className={`h-7 w-full whitespace-nowrap rounded-md px-1.5 tabular-nums ${on ? "bg-accent font-semibold text-accent-fg" : "bg-surface-2 text-fg hover:bg-accent-soft"}`}
                  >
                    {`${hour(from)}–${hour(from + r.window_h * HOUR)}`}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <th scope="row" title={r.name} className="truncate pe-3 text-left font-medium">{r.name}</th>
              {r.cells.map((c, i) => (c === null ? <td key={runs[i]!.id} className="text-center text-fg-muted">—</td> : <ChanceCell key={runs[i]!.id} percent={c} className="rounded-sm" />))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pt-2 text-xs text-fg-muted">{rows.length === 0 ? t("noPlaces") : shown.length < rows.length ? t("restLow", { n: rows.length - shown.length }) : ""}</p>
    </div>
  );
}
