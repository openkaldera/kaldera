import { Link } from "react-router";
import { useDisplayZone } from "@openkaldera/app-sdk";
import { useVolcanoList, type VolcanoRef } from "@openkaldera/registry";
import { ALERT_LEVELS } from "@openkaldera/registry/volcanoes";
import { contrastRatio, useNow } from "@openkaldera/ui";
import * as api from "./api";
import { DARK, LIGHT, useClock, useET, volcanoLink } from "./shared";

/** Up to this many volcanoes at the lowest level have a line each; more than that are counted in one. */
const CALM_LINES = 3;

type State = { volcano: VolcanoRef; levels: api.Part<api.Levels>; record: api.Part<api.Eruptions> };

/**
 * The first answer on console home: each volcano's alert level, the highest first. An eruption is told as what was
 * recorded, since one that nobody ended says little about the volcano now.
 */
export function Volcanoes() {
  const t = useET();
  const { volcanoes } = useVolcanoList();
  const parts = api.useVolcanoStates((volcanoes ?? []).map((v) => v.id));
  const all: State[] = (volcanoes ?? []).map((volcano, i) => ({ volcano, ...parts[i]! })).filter((s) => s.levels.state !== "forbidden" || (s.record.state !== "forbidden" && s.record.data?.current));
  if (all.length === 0) return null;
  const rank = (s: State) => (s.levels.data?.current ? ALERT_LEVELS[s.levels.data.current.level].rank : 0);
  const loading = all.filter((s) => s.levels.state === "loading");
  const known = all.filter((s) => s.levels.state !== "loading");
  const raised = known.filter((s) => rank(s) > 1 || s.record.data?.current).sort((a, b) => rank(b) - rank(a) || Number(!!b.record.data?.current) - Number(!!a.record.data?.current));
  const rest = known.filter((s) => !raised.includes(s));
  const unread = rest.filter((s) => !s.levels.data);
  const none = rest.filter((s) => s.levels.data && rank(s) === 0);
  const calm = rest.filter((s) => rank(s) === 1);
  const few = calm.length + none.length <= CALM_LINES;
  return (
    <section aria-label={t("homeVolcanoes")} className="flex flex-col gap-4">
      {raised.length > 0 && (
        <div className={`grid gap-x-10 gap-y-4 ${raised.length > 1 ? "lg:grid-cols-2" : ""}`}>
          {raised.map((s) => <Raised key={s.volcano.id} {...s} />)}
        </div>
      )}
      {(rest.length > 0 || loading.length > 0) && (
        <div className="flex flex-col gap-2 rounded-xl bg-surface px-5 py-3">
          {[...unread, ...(few ? [...calm, ...none] : [])].map((s) => <Line key={s.volcano.id} {...s} />)}
          {!few && calm.length > 0 && <Count colour={ALERT_LEVELS.normal.color}>{t("homeCalm", { count: calm.length })}</Count>}
          {!few && none.length > 0 && <Count>{t("homeNoLevel", { count: none.length })}</Count>}
          {loading.length > 0 && <p className="text-sm text-fg-muted">{t("loading")}</p>}
        </div>
      )}
    </section>
  );
}

function useFacts({ volcano, levels, record }: State): { title: string; facts: string; old: boolean } {
  const t = useET();
  const clock = useClock(useDisplayZone(api.useZone(volcano.id)), useNow());
  const cur = levels.data?.current;
  const title = cur ? t("homeLevel", { name: volcano.name, numeral: ALERT_LEVELS[cur.level].numeral, level: ALERT_LEVELS[cur.level].name }) : volcano.name;
  const facts = [
    cur ? t("homeSince", { time: clock(cur.since) }) : t(levels.data ? "homeNone" : "homeUnread"),
    record.data?.current ? t("homeDeclared", { time: clock(record.data.current.began_at) }) : "",
    !record.data && record.state === "down" ? t("homeRecordDown") : "",
  ];
  return { title, facts: facts.filter(Boolean).join(" "), old: (!!levels.data && levels.state === "down") || (!!record.data && record.state === "down") };
}

function Raised(s: State) {
  const t = useET();
  const { title, facts, old } = useFacts(s);
  const cur = s.levels.data?.current;
  const m = cur && ALERT_LEVELS[cur.level];
  const strong = !!m && m.rank > 1;
  return (
    <div className="flex items-center gap-5">
      {m && (
        <span
          aria-hidden
          className="flex h-16 min-w-16 shrink-0 items-center justify-center rounded-xl bg-surface px-3 text-4xl font-bold leading-none tracking-tight text-fg"
          style={strong ? { backgroundColor: m.color, color: contrastRatio(DARK, m.color) > contrastRatio(LIGHT, m.color) ? DARK : LIGHT } : undefined}
        >
          {m.numeral}
        </span>
      )}
      <div className="min-w-0">
        <h2 className="type-display break-words text-fg">
          <Link to={volcanoLink("/eruption", s.volcano.id)} className="hover:underline">{title}</Link>
        </h2>
        <p className="mt-0.5 text-sm text-fg-muted">{facts}</p>
        {old && <p className="text-sm text-warn">{t("homeOld")}</p>}
      </div>
    </div>
  );
}

function Line(s: State) {
  const t = useET();
  const { title, facts, old } = useFacts(s);
  const cur = s.levels.data?.current;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      <Dot colour={cur ? ALERT_LEVELS[cur.level].color : undefined} />
      <h2 className="text-base font-semibold text-fg">
        <Link to={volcanoLink("/eruption", s.volcano.id)} className="hover:underline">{title}</Link>
      </h2>
      <p className={`text-sm ${s.levels.data ? "text-fg-muted" : "text-warn"}`}>{facts}</p>
      {old && <p className="text-sm text-warn">{t("homeOld")}</p>}
    </div>
  );
}

function Count({ colour, children }: { colour?: string; children: string }) {
  return (
    <p className="flex items-center gap-3 text-base font-semibold text-fg">
      <Dot colour={colour} />
      {children}
    </p>
  );
}

function Dot({ colour }: { colour?: string }) {
  return <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${colour ? "" : "border-2 border-control"}`} style={{ backgroundColor: colour }} />;
}
