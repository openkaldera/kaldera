import type { ReactNode } from "react";
import { Activity, BellRing, MountainSnow, RadioTower, type LucideIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useT } from "@openkaldera/app-sdk";
import { ALERT_LEVELS, type AlertLevel, type VolcanoRef } from "@openkaldera/registry/volcanoes";
import { apiFetch, stationStates, useFiringAlerts, useHealth } from "@openkaldera/sdk";
import { useNow } from "@openkaldera/ui";
import { assistantMessages } from "../messages";

const levelSchema = z.object({ current: z.object({ level: z.string() }).nullish() });
const countSchema = z.object({ total: z.number() });
const HOUR = 3600_000;

/** How the volcano is now, each fact a question to ask. A fact the person may not read, or that fails, is left out. */
export function Briefing({ volcano, onAsk, disabled }: { volcano: VolcanoRef; onAsk: (question: string) => void; disabled: boolean }) {
  const t = useT(assistantMessages);
  const now = useNow();
  const level = useQuery({
    queryKey: ["events", "activity-levels", volcano.id, "current"],
    queryFn: async () => (await apiFetch(`/api/events/v1/activity-levels?volcano=${encodeURIComponent(volcano.id)}`, levelSchema)).current?.level ?? null,
    staleTime: 60_000,
    retry: false,
  });
  const events = useQuery({
    queryKey: ["assistant", "briefing-events", volcano.id],
    queryFn: async () => {
      const start = new Date(Date.now() - 24 * HOUR).toISOString();
      return (await apiFetch(`/api/events/v1/events?${new URLSearchParams({ volcano: volcano.id, start, limit: "1", total: "true" })}`, countSchema)).total;
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
  });
  const alerts = useFiringAlerts();
  const health = useHealth();

  const known = level.data && level.data in ALERT_LEVELS ? ALERT_LEVELS[level.data as AlertLevel] : null;
  const firing = alerts.data?.filter((a) => a.volcano === volcano.id).length;
  const stations = health.data ? [...stationStates(health.data, now).values()] : null;
  const sending = stations?.filter((s) => s.status === "ok" || s.status === "late").length ?? 0;
  const name = volcano.name;

  const facts: { key: string; icon: LucideIcon; fact: ReactNode; question: string }[] = [];
  if (known)
    facts.push({
      key: "level",
      icon: MountainSnow,
      fact: (
        <span className="flex items-center gap-2">
          <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: known.color }} />
          {t("briefLevel", { numeral: known.numeral, name: known.name })}
        </span>
      ),
      question: t("briefLevelAsk", { volcano: name }),
    });
  if (events.data !== undefined) facts.push({ key: "events", icon: Activity, fact: t("briefEvents", { count: events.data }), question: t("briefEventsAsk", { volcano: name }) });
  if (firing !== undefined) facts.push({ key: "alerts", icon: BellRing, fact: t("briefAlerts", { count: firing }), question: firing > 0 ? t("briefAlertsAsk", { volcano: name }) : t("briefQuietAsk", { volcano: name }) });
  if (stations?.length) facts.push({ key: "stations", icon: RadioTower, fact: t("briefStations", { sending, total: stations.length }), question: t("briefStationsAsk") });

  if (facts.length === 0) return null;
  return (
    <ul aria-label={t("briefing", { volcano: name })} className="mt-3 grid gap-2 sm:grid-cols-2">
      {facts.map(({ key, icon: Icon, fact, question }) => (
        <li key={key} className="flex">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAsk(question)}
            className="flex w-full items-start gap-3 rounded-xl border border-line bg-surface p-3 text-start transition-colors hover:border-fg-subtle hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
          >
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-muted" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-semibold tabular-nums text-fg">{fact}</span>
              <span className="text-xs text-fg-muted">{question}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
