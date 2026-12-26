import clsx from "clsx";
import { BellRing, Timer } from "lucide-react";
import type { ConditionState, Criterion } from "../api/schemas";
import { hoursText, num, useFT } from "../shared/frame";
import { combinerText, inputText, measureText, ruleSentence } from "../shared/text";
import { Gauge, SEV_TONE } from "../visual/RuleTile";

const TONE_BG = { bad: "bg-bad-soft text-bad", warn: "bg-warn-soft text-warn", info: "bg-accent-soft text-fg", neutral: "bg-surface-2 text-fg" } as const;

/** The rule drawn as blocks: each condition (with its value now, when known) feeding the combiner, then the hold,
 * then the alarm it raises. */
export function RuleDiagram({ rule, states, unitOf }: { rule: Criterion; states?: ConditionState[]; unitOf: (kind: string) => string }) {
  const t = useFT();
  const comb = combinerText(t, rule) || t("whenItHolds");
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-col items-stretch gap-2 md:flex-row md:items-center">
        <ol className="flex min-w-0 flex-1 flex-col gap-1.5">
          {rule.conditions.map((c, i) => {
            const s = states?.[i];
            return (
              <li key={i} className={clsx("relative flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-xs md:after:absolute md:after:-end-3 md:after:top-1/2 md:after:h-px md:after:w-3 md:after:bg-fg-subtle", s?.met ? "bg-bad-soft" : "bg-surface-2")}>
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-surface font-medium text-fg">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-fg">{inputText(t, c)}</span>
                  <span className="block truncate text-fg-muted">{measureText(t, c, unitOf(c.input.kind))}</span>
                </span>
                {s && <Gauge value={s.value} threshold={c.value} op={c.op} met={s.met} noData={s.no_data || !!s.error} label={t("gaugeNow", { value: s.value === null ? "—" : num(s.value, 2) })} />}
              </li>
            );
          })}
        </ol>
        <div className="flex shrink-0 items-center gap-2 self-center md:border-s md:border-fg-subtle md:ps-3" style={{ minHeight: rule.conditions.length > 1 ? `${rule.conditions.length * 1.5}rem` : undefined }}>
          <span className="rounded-full bg-accent-soft px-3 py-1 text-sm font-semibold text-fg" title={t(`match_${rule.match}`)}>
            {comb}
          </span>
          <span aria-hidden className="h-px w-4 bg-fg-subtle" />
          <span className="flex items-center gap-1 rounded-md bg-surface-2 px-2 py-1 text-xs text-fg">
            <Timer aria-hidden className="size-3.5 text-fg-muted" />
            {rule.hold_h > 0 ? t("holdFor", { h: hoursText(t, rule.hold_h) }) : t("noHold")}
          </span>
          <span aria-hidden className="h-px w-4 bg-fg-subtle" />
          <span className={clsx("flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium", TONE_BG[SEV_TONE[rule.severity]])}>
            <BellRing aria-hidden className="size-3.5" />
            {t("alarmSev", { sev: t(`sev_${rule.severity}`) })}
          </span>
        </div>
      </div>
      <figcaption className="text-xs text-fg-muted">
        {ruleSentence(t, rule, unitOf)}
        {!rule.enabled && ` ${t("ruleDisabledNote")}`}
      </figcaption>
    </figure>
  );
}
