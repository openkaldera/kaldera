import { useMemo } from "react";
import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiFetch } from "@openkaldera/sdk";
import { hasGeo, useNetwork, type NetworkDocument } from "@openkaldera/registry";
import { GeoMap, type Freshness, type MapKind, type MapOverlay, type MapPoint } from "@openkaldera/ui";
import { SEVERITIES, type Alarm, type Severity } from "../api/schemas";
import { useAlarmPermissions, useAT } from "../shared/frame";
import { SEV, sevRank } from "../shared/ui";

const riverSchema = z.object({ id: z.string(), display_name: z.string(), volcano_id: z.string(), channel: z.array(z.tuple([z.number(), z.number()])) });
type River = z.infer<typeof riverSchema>;

/** Channels come from the lahar service, for people who may read it. */
function useRivers(enabled: boolean) {
  return useQuery({
    queryKey: ["alarms", "rivers"],
    queryFn: () => apiFetch("/api/lahar/v1/rivers", z.object({ rivers: z.array(riverSchema) })).then((r) => r.rivers),
    enabled,
    staleTime: 5 * 60_000,
  });
}

const MAP_KIND: Partial<Record<string, MapKind>> = { station: "station", post: "post", office: "office", repeater: "post" };
const FRESH: Record<Severity, Freshness> = { critical: "stopped", high: "stopped", medium: "late", low: "unknown" };
const PLACED = new Set(["station", "post", "gateway", "acquisition-server", "volcano", "river"]);

/** The point on the map an alarm's subject is: a station by its network code or site id, a place by site id, a volcano by id. */
function pointFor(doc: NetworkDocument, a: Alarm): string | null {
  const { kind, id } = a.subject;
  if (kind === "volcano") return doc.volcanoes.some((v) => v.id === id) ? `volcano:${id}` : null;
  const site = doc.sites.find((s) => s.id === id || (kind === "station" && (s.code === id || `${s.network_code}.${s.code}` === id)));
  return site ? site.id : null;
}

const worst = (list: Alarm[]) => list.reduce<Alarm | null>((w, a) => (!w || sevRank(a.severity) > sevRank(w.severity) ? a : w), null);

/** Platform layers in the order data flows through them; each alarm subject that is part of the platform sits in one. */
const LAYERS: { key: "layerIntake" | "layerData" | "layerServices" | "layerApps"; kinds: string[] }[] = [
  { key: "layerIntake", kinds: ["gateway", "acquisition-server", "stream"] },
  { key: "layerData", kinds: ["consumer-group", "catalogue"] },
  { key: "layerServices", kinds: ["service"] },
  { key: "layerApps", kinds: ["application"] },
];

/**
 * Where the alarms are: stations, volcanoes and the places with an alarm on the network map, river channels under them,
 * and the platform layer by layer. The list beside it names every alarm.
 */
export function StatusPicture({ alarms }: { alarms: Alarm[] }) {
  const t = useAT();
  const perms = useAlarmPermissions();
  const net = useNetwork();
  const rivers = useRivers(perms.can("lahar.status.read"));
  const navigate = useNavigate();
  const doc = net.data;
  const active = alarms.filter((a) => a.active && (a.state === "raised" || a.state === "acknowledged"));

  const byPoint = useMemo(() => {
    const m = new Map<string, Alarm[]>();
    if (!doc) return m;
    for (const a of active) {
      const p = pointFor(doc, a);
      if (p) m.set(p, [...(m.get(p) ?? []), a]);
    }
    return m;
  }, [doc, active]);

  const points = useMemo<MapPoint[]>(() => {
    if (!doc) return [];
    const out: MapPoint[] = [];
    for (const v of doc.volcanoes) {
      if (!hasGeo(v.placement)) continue;
      const w = worst(byPoint.get(`volcano:${v.id}`) ?? []);
      out.push({ id: `volcano:${v.id}`, name: v.display_name, kind: "volcano", status: "facility", lon: v.placement.lon, lat: v.placement.lat, detail: w ? `${t(SEV[w.severity].key)} · ${w.title}` : undefined });
    }
    for (const s of doc.sites) {
      const kind = MAP_KIND[s.kind];
      if (!kind || !hasGeo(s.placement) || s.retired_at) continue;
      const list = byPoint.get(s.id) ?? [];
      const w = worst(list);
      if (!w && kind !== "station") continue;
      const code = s.kind === "station" ? s.code : "";
      out.push({
        id: s.id,
        name: code || s.display_name,
        kind,
        status: "facility",
        freshness: w ? FRESH[w.severity] : undefined,
        faint: !w,
        ringed: !!w,
        detail: [code && s.display_name, w && `${t(SEV[w.severity].key)} · ${w.title}`, list.length > 1 && t("moreAlarms", { n: list.length - 1 })].filter(Boolean).join(" · ") || undefined,
        lon: s.placement.lon,
        lat: s.placement.lat,
      });
    }
    return out;
  }, [doc, byPoint, t]);

  const riverAlarm = (r: River) => worst(active.filter((a) => a.subject.kind === "river" && a.subject.id === r.id));
  const channels: MapOverlay = ({ project, unit }) => (
    <g aria-hidden>
      {(rivers.data ?? []).map((r) => {
        if (r.channel.length < 2) return null;
        const w = riverAlarm(r);
        const d = r.channel.map(([lon, lat], i) => {
          const p = project({ lon, lat });
          return `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        }).join("");
        return (
          <g key={r.id}>
            <path d={d} fill="none" stroke="var(--c-info)" strokeOpacity={0.35} strokeWidth={3 * unit} strokeLinecap="round" />
            {w && <path d={d} fill="none" stroke={SEV[w.severity].stroke} strokeWidth={5 * unit} strokeLinecap="round" strokeDasharray={w.severity === "critical" ? undefined : `${8 * unit} ${5 * unit}`} />}
          </g>
        );
      })}
    </g>
  );
  const halos: MapOverlay = ({ project, unit }) => (
    <g aria-hidden>
      {points.map((p) => {
        const w = worst(byPoint.get(p.id) ?? []);
        if (!w) return null;
        const xy = project(p);
        const n = byPoint.get(p.id)!.length;
        return (
          <g key={p.id} transform={`translate(${xy.x},${xy.y})`}>
            <circle r={13 * unit} fill="none" stroke={SEV[w.severity].stroke} strokeWidth={2.5 * unit} className={w.state === "raised" ? "motion-safe:animate-pulse" : undefined} />
            {n > 1 && (
              <g transform={`translate(${11 * unit},${-11 * unit})`}>
                <circle r={8 * unit} fill={SEV[w.severity].stroke} />
                <text textAnchor="middle" dy="0.35em" fontSize={12 * unit} fontWeight={700} fill="var(--c-surface)">{n}</text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );

  const unplaced = active.filter((a) => (PLACED.has(a.subject.kind) && a.subject.kind !== "river" ? !doc || !pointFor(doc, a) : false));
  const drawn = new Set([...[...byPoint.values()].map(worst), ...(rivers.data ?? []).map(riverAlarm)].flatMap((w) => (w ? [w.severity] : [])));

  return (
    <section aria-labelledby="al-picture" className="min-w-0 rounded-xl bg-surface p-[var(--d-pad)]">
      <h2 id="al-picture" className="type-heading mb-2 text-fg">{t("pictureTitle")}</h2>
      {points.length > 0 ? (
        <GeoMap
          label={t("mapLabel", { n: [...byPoint.values()].reduce((s, l) => s + l.length, 0) })}
          points={points}
          links={[]}
          hiddenCount={0}
          height={260}
          underlay={channels}
          overlay={halos}
          onSelect={(id) => {
            const w = worst(byPoint.get(id) ?? []);
            if (w) navigate(`/alarms/a/${encodeURIComponent(w.id)}`);
          }}
        />
      ) : (
        <p className="py-4 text-sm text-fg-muted">{net.isPending ? t("loading") : t("mapEmpty")}</p>
      )}
      {drawn.size > 0 && (
        <ul aria-label={t("mapKey")} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
          {SEVERITIES.filter((k) => drawn.has(k)).map((k) => (
            <li key={k} className="inline-flex items-center gap-1">
              <svg aria-hidden viewBox="0 0 16 16" className="size-4">
                <circle cx="8" cy="8" r="6" fill="none" stroke={SEV[k].stroke} strokeWidth="2.5" />
              </svg>
              {SEV[k].short} {t(SEV[k].key)}
            </li>
          ))}
        </ul>
      )}
      {unplaced.length > 0 && <p className="mt-2 text-xs text-fg-muted">{t("unplaced", { n: unplaced.length })}</p>}
      <PlatformLayers alarms={active} />
    </section>
  );
}

const NAMED = 3;

/** The platform from intake to the apps, one line per layer with the alarms on its parts. */
function PlatformLayers({ alarms }: { alarms: Alarm[] }) {
  const t = useAT();
  return (
    <>
      <h3 className="type-subheading mt-4 text-fg">{t("platformTitle")}</h3>
      <ol className="mt-1 divide-y divide-line">
        {LAYERS.map((l) => {
          const here = alarms.filter((a) => l.kinds.includes(a.subject.kind)).sort((a, b) => sevRank(b.severity) - sevRank(a.severity));
          return (
            <li key={l.key} className="grid grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-3 py-1.5 text-sm">
              <span className="text-fg-muted">{t(l.key)}</span>
              {here.length === 0 ? (
                <span className="text-ok">{t("layerClear")}</span>
              ) : (
                <ul aria-label={t(l.key)} className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                  {here.slice(0, NAMED).map((a) => (
                    <li key={a.id} className="min-w-0">
                      <Link to={`/alarms/a/${encodeURIComponent(a.id)}`} className="flex min-w-0 items-baseline gap-1.5 hover:underline">
                        <span className={`font-semibold ${SEV[a.severity].text}`}>{SEV[a.severity].short}</span>
                        <span className="min-w-0 truncate text-fg">{a.subject.label || a.subject.id || a.title}</span>
                        <span className="sr-only">{`${t(SEV[a.severity].key)}: ${a.title}`}</span>
                      </Link>
                    </li>
                  ))}
                  {here.length > NAMED && <li className="text-fg-muted">{t("moreAlarms", { n: here.length - NAMED })}</li>}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
