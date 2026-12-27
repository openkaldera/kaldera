/**
 * What the observation posts saw in the period, read from the observation log: plume heights, avalanches and rockfalls
 * by direction, incandescence. Shown beside the catalogue's evidence; not frozen with it.
 */
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { formatNumber, useT } from "@openkaldera/app-sdk";
import { apiFetch, usePlatformPermissions } from "@openkaldera/sdk";
import { Card, CardHeader, ErrorState, Loading } from "@openkaldera/ui";
import { assessmentMessages } from "../../messages";

const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

const entrySchema = z.object({
  id: z.string(),
  observed_at: z.string(),
  plume: z.object({ observed: z.boolean().catch(false), height_m: z.number().nullish() }).catch({ observed: false, height_m: null }),
  activity: z.array(z.object({ direction: z.enum(DIRS), count: z.number().catch(1), runout_m: z.number().nullish() })).nullish().transform((v) => v ?? []),
  incandescence: z.string().catch("none"),
});

export function VisualObservations({ volcano, from, to }: { volcano: string; from: string; to: string }) {
  const t = useT(assessmentMessages);
  const perms = usePlatformPermissions(["obslog.log.read"]);
  const allowed = perms.can("obslog.log.read");
  const q = useQuery({
    queryKey: ["obslog", "entries", "assessment", volcano, from, to],
    queryFn: async () => (await apiFetch(`/api/obslog/v1/entries?${new URLSearchParams({ volcano, from, to, limit: "500" })}`, z.object({ entries: z.array(entrySchema).nullish().transform((v) => v ?? []) }))).entries,
    enabled: allowed,
    retry: false,
  });
  if (!allowed) return null;
  const entries = q.data ?? [];
  const byDir = new Map<string, { count: number; runout: number }>();
  for (const e of entries)
    for (const a of e.activity) {
      const d = byDir.get(a.direction) ?? { count: 0, runout: 0 };
      byDir.set(a.direction, { count: d.count + a.count, runout: Math.max(d.runout, a.runout_m ?? 0) });
    }
  const flows = [...byDir.values()].reduce((s, d) => s + d.count, 0);
  const plume = Math.max(0, ...entries.map((e) => (e.plume.observed ? (e.plume.height_m ?? 0) : 0)));
  const glow = entries.filter((e) => e.incandescence !== "none").length;
  const most = Math.max(1, ...[...byDir.values()].map((d) => d.count));
  const size = 120;
  const c = size / 2;
  const roseLabel = flows === 0 ? t("obsNoFlows") : t("obsRose", { parts: DIRS.filter((d) => byDir.has(d)).map((d) => `${d} ${byDir.get(d)!.count}`).join(", ") });
  const figures: [string, string][] = [
    [t("obsEntries"), formatNumber(entries.length)],
    [t("obsPlume"), plume > 0 ? t("obsMetres", { m: plume }) : "–"],
    [t("obsFlows"), formatNumber(flows)],
    [t("obsGlow"), formatNumber(glow)],
  ];
  return (
    <Card>
      <CardHeader
        title={t("obsTitle")}
        description={t("obsDescription")}
        actions={<a href={`/obslog/log?volcano=${encodeURIComponent(volcano)}`} className="text-sm font-medium text-link hover:underline">{t("obsOpen")}</a>}
      />
      <div className="px-4 pb-4 pt-1">
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : entries.length === 0 ? (
          <p className="text-sm text-fg-muted">{t("obsNone")}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-6">
            <svg role="img" aria-label={roseLabel} width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
              <circle cx={c} cy={c} r={c - 16} fill="none" stroke="var(--c-line)" />
              {DIRS.map((d, i) => {
                const n = byDir.get(d)?.count ?? 0;
                if (!n) return null;
                const a = (i * Math.PI) / 4;
                const r = 6 + (n / most) * (c - 22);
                return <line key={d} x1={c} y1={c} x2={c + Math.sin(a) * r} y2={c - Math.cos(a) * r} stroke="var(--c-accent)" strokeWidth={5} strokeLinecap="round" />;
              })}
              <text x={c} y={11} fontSize={12} textAnchor="middle" fill="var(--c-fg-muted)">N</text>
            </svg>
            <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-4 text-sm lg:grid-cols-4">
              {figures.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-fg-muted">{label}</dt>
                  <dd className="mt-0.5 text-base font-semibold tabular-nums text-fg">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </Card>
  );
}
