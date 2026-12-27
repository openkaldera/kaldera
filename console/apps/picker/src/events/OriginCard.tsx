/** An event's location with its uncertainty; how each arrival fits it is in the table of picks. */
import { useT } from "@openkaldera/app-sdk";
import { Card, CardHeader, EmptyState } from "@openkaldera/ui";
import { originKind, originModel, type Origin } from "../api";
import { pickerMessages } from "../messages";
import { localTime } from "../shared/util";

const f = (v: number | null, d = 2, unit = "") => (v === null ? "–" : `${v.toFixed(d)}${unit}`);

export function OriginCard({ origin, timeZone }: { origin: Origin | null; timeZone: string }) {
  const t = useT(pickerMessages);
  if (!origin) {
    return (
      <Card>
        <CardHeader title={t("location")} />
        <EmptyState title={t("notLocated")} description={t("notLocatedBody")} />
      </Card>
    );
  }
  const o = origin;
  const above = o.depth_km < 0;
  const kind = originKind(o);
  const computed = o.created_at ? localTime(o.created_at, timeZone).slice(0, 16) : "";
  return (
    <Card className="@container">
      <CardHeader
        title={t("location")}
        description={[
          o.method && t(`kind_${kind}`),
          o.method,
          originModel(o),
          o.evaluation_mode && t(o.evaluation_mode === "automatic" ? "automatic" : "manual"),
          computed && t(kind === "relocated" ? "relocatedAt" : "computedAt", { time: computed }),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
      <div className="flex flex-col items-center gap-5 px-[min(1rem,var(--d-pad))] pb-4 pt-1 @lg:flex-row @lg:items-start">
        <Ellipse origin={o} kmText={t("km", { n: "1" })} label={t("ellipseLabel", { major: f(o.semi_major_km), minor: f(o.semi_minor_km), azimuth: f(o.azimuth_deg, 0) })} />
        <dl className="grid w-full grid-cols-2 gap-x-6 gap-y-3 @lg:grid-cols-3">
          <Item
            label={t("depth")}
            value={t("km", { n: Math.abs(o.depth_km).toFixed(2) })}
            hint={`${above ? t("aboveSeaLevel") : t("belowSeaLevel")}${o.depth_uncertainty_km !== null ? ` · ± ${t("km", { n: o.depth_uncertainty_km.toFixed(2) })}` : ""}${o.depth_type === "operator assigned" ? ` · ${t("depthFixed")}` : ""}`}
          />
          <Item label={t("epicentre")} value={`${o.latitude.toFixed(4)}, ${o.longitude.toFixed(4)}`} hint={o.semi_major_km !== null ? t("ellipseShort", { major: f(o.semi_major_km), minor: f(o.semi_minor_km) }) : undefined} />
          <Item label={t("originTime")} value={localTime(o.time, timeZone, true).slice(11)} hint={o.time_uncertainty_s !== null ? `± ${o.time_uncertainty_s.toFixed(2)} s` : undefined} />
          <Item label={t("rms")} value={f(o.rms_s, 3, " s")} />
          <Item label={t("azimuthalGap")} value={f(o.azimuthal_gap_deg, 0, "°")} hint={o.azimuthal_gap_deg !== null && o.azimuthal_gap_deg > 180 ? t("gapWide") : undefined} />
          <Item label={t("phasesStations")} value={`${o.used_phase_count ?? "–"} / ${o.used_station_count ?? "–"}`} hint={o.min_distance_km !== null ? t("nearestStation", { km: o.min_distance_km.toFixed(1) }) : undefined} />
        </dl>
      </div>
    </Card>
  );
}

export function Item({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="type-eyebrow">{label}</dt>
      <dd className="mt-0.5 font-mono text-sm tabular-nums text-fg">{value}</dd>
      {hint && <dd className="text-xs text-fg-muted">{hint}</dd>}
    </div>
  );
}

/** The horizontal 68% ellipse with a 1 km scale ring for reference. */
function Ellipse({ origin, label, kmText }: { origin: Origin; label: string; kmText: string }) {
  const size = 132;
  const c = size / 2;
  const major = origin.semi_major_km ?? 0;
  const minor = origin.semi_minor_km ?? 0;
  const extent = Math.max(1, major * 1.2);
  const k = (c - 10) / extent;
  return (
    <svg role="img" aria-label={label} width={size} height={size} className="shrink-0">
      <circle cx={c} cy={c} r={k} fill="none" stroke="var(--c-line)" strokeDasharray="3 3" />
      <text x={c + k + 2} y={c - 2} className="fill-fg-subtle text-xs">{kmText}</text>
      <line x1={c} x2={c} y1={6} y2={size - 6} stroke="var(--c-line)" />
      <line x1={6} x2={size - 6} y1={c} y2={c} stroke="var(--c-line)" />
      <text x={c + 3} y={13} className="fill-fg-muted text-xs">N</text>
      {major > 0 && (
        <ellipse
          cx={c}
          cy={c}
          rx={Math.max(1, minor * k)}
          ry={Math.max(1, major * k)}
          transform={`rotate(${origin.azimuth_deg ?? 0} ${c} ${c})`}
          fill="var(--c-accent-soft)"
          stroke="var(--c-accent)"
          strokeWidth={1.5}
        />
      )}
      <circle cx={c} cy={c} r={3} fill="var(--c-accent)" />
    </svg>
  );
}
