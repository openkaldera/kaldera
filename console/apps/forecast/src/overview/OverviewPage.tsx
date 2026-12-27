import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import clsx from "clsx";
import { Button, EmptyState, ErrorState, Loading } from "@openkaldera/ui";
import { useCriteriaInputs, useCriteriaState, useDvv, useFits } from "../api/client";
import type { Volcano } from "../api/schemas";
import { DecisionNotice, FcPage, Panel, RULES_READ, shortInZone, useFcPermissions, useFT, useVolcano, when } from "../shared/frame";
import { kindText } from "../shared/text";
import { Conditions, needText, ruleState, STATE_DOT, STATE_ORDER } from "../visual/Conditions";
import { DvvSpark } from "../visual/DvvSpark";
import { WindowBars } from "../visual/WindowBars";

const link = "text-link hover:underline";
const FIRST_RULES = 6;

export function OverviewPage() {
  const t = useFT();
  const { volcano } = useVolcano();
  return (
    <FcPage title={t("overviewTitle")} meta={volcano && <DecisionNotice />}>
      {volcano && (
        <div className="flex flex-col gap-[var(--d-gap)]">
          <RulesNow volcano={volcano} />
          <div className="grid gap-[var(--d-gap)] lg:grid-cols-2">
            <LatestFit volcano={volcano} />
            <DvvNow volcano={volcano} />
          </div>
        </div>
      )}
    </FcPage>
  );
}

/** Every rule with its conditions, firing ones first. */
function RulesNow({ volcano }: { volcano: Volcano }) {
  const t = useFT();
  const perms = useFcPermissions();
  const canRead = perms.can(RULES_READ);
  const st = useCriteriaState(canRead ? volcano.id : null);
  const inputs = useCriteriaInputs(canRead ? volcano.id : null);
  const [all, setAll] = useState(false);
  const unitOf = (kind: string) => inputs.data?.kinds.find((k) => k.kind === kind)?.unit ?? "";
  const rules = (st.data?.rules ?? []).map((r) => ({ ...r, state: ruleState(r.rule, r) })).sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state));
  const firing = rules.filter((r) => r.state === "firing").length;
  const shown = all ? rules : rules.slice(0, Math.max(FIRST_RULES, firing));
  let body: ReactNode;
  if (!canRead) body = <p className="text-sm text-fg-muted">{perms.pending ? t("loading") : t("rulesNoAccess")}</p>;
  else if (st.error) body = <ErrorState error={st.error} onRetry={() => void st.refetch()} />;
  else if (!st.data) body = <Loading label={t("loading")} />;
  else if (rules.length === 0) body = <EmptyState title={t("noRulesTitle")} description={t("noRulesBody")} headingLevel={3} action={<Link to={`/forecast/rules?volcano=${volcano.id}`} className={link}>{t("openRules")}</Link>} />;
  else
    body = (
      <>
        <ul aria-label={t("rulesListLabel", { n: rules.length })} className="flex flex-col gap-2">
          {shown.map((r) => (
            <li key={r.rule.id} className={clsx("grid min-w-0 gap-x-8 gap-y-3 rounded-lg px-4 py-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,5fr)]", r.state === "firing" ? "bg-bad-soft" : "bg-surface-2")}>
              <div className="min-w-0">
                <h3 className="flex items-baseline gap-2 text-sm font-semibold text-fg">
                  <span aria-hidden className={clsx("size-2.5 shrink-0 rounded-full", STATE_DOT[r.state])} />
                  <span className="min-w-0 break-words">{r.rule.display_name}</span>
                </h3>
                <p className="ms-[1.125rem] mt-0.5 text-sm text-fg-muted">
                  <span className={clsx("font-medium", r.state === "firing" ? "text-bad" : "text-fg")}>{t(`state_${r.state}`)}</span>
                  <span> · {t("alarmSev", { sev: t(`sev_${r.rule.severity}`) })}</span>
                </p>
                <p className="ms-[1.125rem] mt-0.5 text-xs text-fg-muted">{r.last_fired_at ? t("lastFired", { at: shortInZone(r.last_fired_at) }) : t("neverFired")}</p>
              </div>
              <div className="min-w-0">
                <Conditions rule={r.rule} states={r.conditions} unitOf={unitOf} />
                <p className="mt-2 text-xs text-fg-muted">{needText(t, r.rule)}</p>
              </div>
            </li>
          ))}
        </ul>
        {rules.length > shown.length && (
          <div className="mt-2">
            <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
              {t("showAllRules", { n: rules.length })}
            </Button>
          </div>
        )}
      </>
    );
  return (
    <Panel
      id="fc-rules-now"
      title={t("rulesNowTitle")}
      actions={
        <>
          {st.data && rules.length > 0 && <span className="text-xs text-fg-muted">{t("rulesNowSummary", { firing, n: rules.length, at: shortInZone(st.data.at) })}</span>}
          <Link to={`/forecast/rules?volcano=${volcano.id}`} className={clsx("text-sm", link)}>
            {t("editRules")}
          </Link>
        </>
      }
    >
      {body}
    </Panel>
  );
}

function LatestFit({ volcano }: { volcano: Volcano }) {
  const t = useFT();
  const q = useFits(volcano.id);
  const f = q.data?.[0];
  return (
    <Panel id="fc-latest-fit" title={t("latestFitTitle")} actions={<Link to={`/forecast/ffm?volcano=${volcano.id}`} className={clsx("text-sm", link)}>{volcano.fits > 1 ? t("allFits", { n: volcano.fits }) : t("openFfm")}</Link>}>
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Loading label={t("loading")} />
      ) : !f ? (
        <p className="text-sm text-fg-muted">{t("noFits")}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm">
            <Link to={`/forecast/ffm?volcano=${volcano.id}&fit=${f.id}`} className="font-medium text-link hover:underline">
              {f.label}
            </Link>
            <span className="text-fg-muted"> · {kindText(t, f.input.kind)}{f.input.station ? ` ${f.input.station}` : ""} · {when(f.created_at)}</span>
          </p>
          <WindowBars f={f} />
        </div>
      )}
    </Panel>
  );
}

function DvvNow({ volcano }: { volcano: Volcano }) {
  const t = useFT();
  const on = volcano.noise.enabled;
  const q = useDvv(on ? volcano.id : null);
  return (
    <Panel id="fc-dvv-now" title={t("dvvNowTitle")} actions={<Link to={`/forecast/dvv?volcano=${volcano.id}`} className={clsx("text-sm", link)}>{t("openDvv")}</Link>}>
      {!on ? (
        <p className="text-sm text-fg-muted">
          {t("noiseOff")}{" "}
          <Link to="/settings/volcanoes?section=noise" className={link}>
            {t("openVolcanoSettings")}
          </Link>
        </p>
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Loading label={t("loading")} />
      ) : q.data.t.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("dvvNoData")}</p>
      ) : (
        <DvvSpark s={q.data} />
      )}
    </Panel>
  );
}
