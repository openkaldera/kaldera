import clsx from "clsx";
import { CheckCircle2, Circle, CircleSlash } from "lucide-react";
import type { ConditionState, Criterion } from "../api/schemas";
import { hoursText, num, useFT, type FT } from "../shared/frame";
import { gaugeFill, needed } from "../shared/rules";
import { inputText, measureText, opText } from "../shared/text";

export type Standing = "off" | "unknown" | "firing" | "incomplete" | "quiet";
export const STATE_ORDER: Standing[] = ["firing", "incomplete", "quiet", "unknown", "off"];
export const STATE_DOT: Record<Standing, string> = { firing: "bg-bad", incomplete: "bg-warn", quiet: "bg-ok", unknown: "bg-fg-subtle", off: "bg-fg-subtle" };

export function ruleState(rule: Criterion, live?: { firing: boolean; incomplete: boolean }): Standing {
  return !rule.enabled ? "off" : !live ? "unknown" : live.firing ? "firing" : live.incomplete ? "incomplete" : "quiet";
}

/** How many conditions the rule needs, and for how long. */
export function needText(t: FT, rule: Criterion): string {
  const n = rule.conditions.length;
  const k = needed(rule);
  const base = n < 2 ? t("needOne") : k === n ? t("needAll", { n }) : t("needSome", { k, n });
  return rule.hold_h > 0 ? `${base} · ${t("holdFor", { h: hoursText(t, rule.hold_h) })}` : base;
}

/** A bar with the threshold in the middle: filled to where the value is, coloured when the condition holds. */
function Gauge({ value, threshold, op, met, noData, label }: { value: number | null; threshold: number; op: string; met: boolean; noData: boolean; label: string }) {
  const f = gaugeFill(value, threshold, op);
  return (
    <svg viewBox="0 0 120 14" width={120} height={14} role="img" aria-label={label} className="shrink-0">
      <rect x={0} y={4} width={120} height={6} rx={3} fill="var(--c-line)" />
      {!noData && <rect x={0} y={4} width={Math.max(3, f * 120)} height={6} rx={3} fill={met ? "var(--c-bad)" : "var(--c-fg-subtle)"} />}
      <line x1={60} x2={60} y1={0} y2={14} stroke="var(--c-fg)" strokeWidth={1.5} />
    </svg>
  );
}

/** Each condition on a line: what it watches, its value now against the threshold, and whether it holds. */
export function Conditions({ rule, states, unitOf }: { rule: Criterion; states?: ConditionState[]; unitOf: (kind: string) => string }) {
  const t = useFT();
  return (
    <ul className="flex min-w-0 flex-col gap-2 @container">
      {rule.conditions.map((c, i) => {
        const s = states?.[i];
        const none = !!s && (s.no_data || !!s.error);
        const Icon = none ? CircleSlash : s?.met ? CheckCircle2 : Circle;
        return (
          <li key={i} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="min-w-0 flex-1 basis-full break-words text-fg-muted @2xl:basis-0">
              <span className="font-medium text-fg">{inputText(t, c)}</span> {measureText(t, c, unitOf(c.input.kind))}
            </span>
            {s && (
              <>
                <Gauge value={s.value} threshold={c.value} op={c.op} met={s.met} noData={none} label={t("gaugeLabel", { value: s.value === null ? "—" : num(s.value, 2), op: opText(c.op), v: num(c.value, 3) })} />
                <span className="w-16 text-right font-medium tabular-nums text-fg" aria-hidden>
                  {s.value === null || none ? "—" : num(s.value, 2)}
                </span>
                <span className={clsx("flex w-20 items-center gap-1.5 text-xs font-medium", none ? "text-fg-muted" : s.met ? "text-bad" : "text-fg-muted")} title={s.error || undefined}>
                  <Icon aria-hidden className="size-3.5 shrink-0" />
                  {none ? t("noData") : s.met ? t("met") : t("notMet")}
                </span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
