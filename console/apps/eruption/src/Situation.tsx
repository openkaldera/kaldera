import { Link } from "react-router";
import { formatDateTime, formatNumber, formatSeconds } from "@openkaldera/app-sdk";
import { ALERT_LEVELS } from "@openkaldera/registry/volcanoes";
import type { ActivityAlert } from "@openkaldera/sdk";
import { Maximize } from "lucide-react";
import { Button, buttonClass, contrastRatio, Flashbar, GuideButton, IconButton } from "@openkaldera/ui";
import type { AviationState, Eruptions, Levels, PartState } from "./api";
import type { DialogState } from "./RecordDialog";
import { colourText, directionKey, type Plume } from "./model";
import { DARK, LIGHT, useET, volcanoLink, type Clock } from "./shared";

function LevelBlock({ levels, state, clock }: { levels: Levels | undefined; state: PartState; clock: Clock }) {
  const t = useET();
  const cur = levels?.current;
  if (!cur)
    return (
      <p className="flex min-h-20 items-center rounded-xl bg-surface px-5 text-base font-semibold text-fg-muted">
        {state === "loading" ? t("loading") : levels ? t("levelNone") : t("levelUnknown")}
      </p>
    );
  const m = ALERT_LEVELS[cur.level];
  const fg = contrastRatio(DARK, m.color) > contrastRatio(LIGHT, m.color) ? DARK : LIGHT;
  // At the lowest level nothing asks for attention, so its colour is only a mark.
  const calm = m.rank === 1;
  return (
    <p className={`flex min-h-20 items-center gap-4 rounded-xl px-5 py-2 ${calm ? "bg-surface text-fg" : ""}`} style={calm ? undefined : { backgroundColor: m.color, color: fg }}>
      <span className="sr-only">{t("level")}</span>
      <span className="text-5xl font-bold leading-none tracking-tight">{m.numeral}</span>
      <span className="flex flex-col">
        <span className="flex items-center gap-2 text-2xl font-bold leading-tight">
          {calm && <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: m.color }} />}
          {m.name}
        </span>
        <span className={`text-sm ${calm ? "text-fg-muted" : "font-medium"}`}>{t("levelSince", { time: clock(cur.since) })}</span>
      </span>
    </p>
  );
}

export type Rights = { declare: boolean; note: boolean; level: boolean; notice: boolean; broadcast: boolean; ashfall: boolean; flows: boolean; acknowledge: boolean };

export function Situation({ name, volcano, tz, now, record, recordState, levels, levelState, aviation, plume, rights, clock, onDialog, onWrite, onWall }: {
  name: string;
  volcano: string;
  tz: string;
  now: number;
  record: Eruptions | undefined;
  recordState: PartState;
  levels: Levels | undefined;
  levelState: PartState;
  aviation: AviationState | undefined;
  plume: Plume | undefined;
  rights: Rights;
  clock: Clock;
  onDialog: (d: DialogState) => void;
  onWrite: () => void;
  onWall?: () => void;
}) {
  const t = useET();
  const cur = record?.current ?? null;
  const last = record?.eruptions.find((e) => e.status === "declared" && e.ended_at) ?? null;
  const direction = plume ? directionKey(plume.direction) : null;
  const text: string[] = [];
  if (!record && recordState !== "loading") text.push(t(recordState === "forbidden" ? "unknownForbidden" : "unknownBody"));
  if (cur) text.push(t("began", { time: clock(cur.began_at), ago: formatSeconds(Math.max(60, Math.floor((now - Date.parse(cur.began_at)) / 60_000) * 60)) }));
  else if (last) text.push(t("lastEruption", { from: clock(last.began_at), to: clock(last.ended_at!) }));
  else if (record) text.push(t("noneRecorded"));
  if (plume) text.push(t(direction ? "ashDrift" : "ash", { height: formatNumber(plume.height), time: clock(plume.at), direction: direction ? t(direction) : "" }));
  if (aviation?.colour_code) text.push(t("aviationColour", { colour: colourText(t, aviation.colour_code) }));
  const button = "max-sm:h-11";
  const link = `${buttonClass("secondary")} ${button}`;
  return (
    <section className="grid items-center gap-x-6 gap-y-3 lg:grid-cols-[auto_minmax(0,1fr)] xl:grid-cols-[auto_minmax(0,1fr)_auto]">
      <LevelBlock levels={levels} state={levelState} clock={clock} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-4">
          <h1 className="type-display break-words text-fg">{name}</h1>
          {(record || recordState !== "loading") && <p className="text-base font-semibold text-fg">{t(!record ? "unknown" : cur ? "declared" : "notDeclared")}</p>}
        </div>
        <p className="mt-0.5 text-sm text-fg-muted">{text.join(" ")}</p>
        {record && recordState !== "ok" && <p className="mt-1 text-sm font-medium text-warn">{t("staleRecord")}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-fg-muted">
          <span className="tabular-nums">{t("clocks", { local: formatDateTime(now, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }), zone: zoneName(now, tz), utc: utc(now) })}</span>
          {rights.declare && cur && (
            <>
              <Button size="sm" variant="link" onClick={() => onDialog({ mode: "end", eruption: cur })}>{t("end")}</Button>
              <Button size="sm" variant="link" onClick={() => onDialog({ mode: "correct", eruption: cur })}>{t("correct")}</Button>
              <Button size="sm" variant="link" onClick={() => onDialog({ mode: "withdraw", eruption: cur })}>{t("withdraw")}</Button>
            </>
          )}
          {rights.declare && record && !cur && (
            <>
              <Button size="sm" variant="link" onClick={() => onDialog({ mode: "declare" })}>{t("declare")}</Button>
              {last && <Button size="sm" variant="link" onClick={() => onDialog({ mode: "correct", eruption: last })}>{t("correctLast")}</Button>}
            </>
          )}
        </div>
      </div>
      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 empty:hidden sm:flex sm:flex-wrap sm:items-center lg:max-xl:col-span-2 xl:justify-end">
        {rights.level && <Link to={volcanoLink("/assessment/new", volcano)} className={link}>{t("changeLevel")}</Link>}
        {rights.notice && <Link to={volcanoLink("/aviation/compose", volcano)} className={link}>{t("aviationNotice")}</Link>}
        {rights.ashfall && <Link to={`${volcanoLink("/ashfall", volcano)}&tab=eruptions&new=1${plume ? `&height=${plume.height}` : ""}`} className={link}>{t("ashForecast")}</Link>}
        {rights.flows && <Link to={volcanoLink("/terrain", volcano)} className={link}>{t("flowPaths")}</Link>}
        {rights.broadcast && <Link to="/broadcast/compose" className={link}>{t("broadcast")}</Link>}
        {rights.note && <Button variant="primary" className={`${button} max-sm:order-first`} onClick={onWrite}>{t("writeLog")}</Button>}
        {onWall && <span className="contents max-md:hidden"><IconButton icon={Maximize} label={t("fullScreen")} onClick={onWall} /></span>}
        {onWall && <span className="contents max-lg:hidden"><GuideButton /></span>}
      </div>
    </section>
  );
}

const utc = (now: number) => new Date(now).toISOString().slice(11, 16);
const zoneName = (now: number, tz: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: "short" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? tz;

/** A critical alert asks; only a person answers. */
export function Proposal({ alert, actions, more, canDeclare, busy, clock, volcano, onDeclare, onDismiss }: { alert: ActivityAlert; actions: boolean; more: number; canDeclare: boolean; busy: boolean; clock: Clock; volcano: string; onDeclare: () => void; onDismiss: () => void }) {
  const t = useET();
  return (
    <Flashbar tone="bad" title={t("proposalTitle")}>
      <p>{t("proposalBody", { alert: alert.display_name, time: clock(alert.started_at) })}{more > 0 ? ` (+${more})` : ""}</p>
      {actions && <div className="mt-2 flex flex-wrap gap-2">
        {canDeclare && <Button variant="primary" className="max-sm:h-11" onClick={onDeclare}>{t("declare")}</Button>}
        {canDeclare && <Button className="max-sm:h-11" loading={busy} onClick={onDismiss}>{t("notEruption")}</Button>}
        <Link to={volcanoLink("/seismic/alerts", volcano)} className={`${buttonClass("ghost")} max-sm:h-11`}>{t("openAlerts")}</Link>
      </div>}
    </Flashbar>
  );
}
