import { Link } from "react-router";
import { formatDateTime } from "@openkaldera/app-sdk";
import { Select } from "@openkaldera/ui";
import type { River } from "../api/schemas";
import { useLT } from "../shared/frame";
import { DetectorBadge, mm, volume } from "../shared/ui";
import type { LaharData } from "../shared/useLaharData";

const DETECTORS = 6;

/** What the river rows leave out: the storm, how wet the ground is, the deposit rain can mobilise, and each detector. */
export function RiverFacts({ d, river, onRiver }: { d: LaharData; river: River; onRiver: (id: string) => void }) {
  const t = useLT();
  const r = d.overview.rivers.find((x) => x.river_id === river.id)?.rain;
  const dets = d.detectors.filter((x) => x.river_id === river.id).sort((a, b) => a.distance_km - b.distance_km);
  const deposit = river.deposit;
  const facts: { label: string; value: string; note?: string }[] = [
    { label: t("rainNow"), value: r ? `${mm(r.intensity_mm_h)} ${t("unitMmH")}` : "–" },
    { label: t("stormTotal"), value: !r ? "–" : r.event_hours ? t("stormValue", { mm: mm(r.event_mm), h: r.event_hours }) : t("noStorm") },
    { label: t("antecedent7d"), value: r ? t("valueMm", { v: mm(r.antecedent_7d) }) : "–" },
    {
      label: t("deposit"),
      value: deposit.volume_m3 === null ? t("depositUnknown") : t("depositVolume", { v: volume(deposit.volume_m3) }),
      note: deposit.volume_m3 === null ? undefined : [t(`source_${deposit.source}`), deposit.as_of && formatDateTime(deposit.as_of, { month: "short", year: "numeric" }), deposit.note].filter(Boolean).join(", "),
    },
    { label: t("sector"), value: river.sector },
  ];
  return (
    <section aria-label={t("riverFacts", { river: river.display_name })} className="flex min-w-0 flex-col gap-4 rounded-xl bg-surface p-4">
      <Select aria-label={t("river")} value={river.id} onChange={(e) => onRiver(e.target.value)} options={d.rivers.map((x) => ({ value: x.id, label: x.display_name }))} />
      <dl className="flex flex-col divide-y divide-line text-sm">
        {facts.map((f) => (
          <div key={f.label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="shrink-0 text-fg-muted">{f.label}</dt>
            <dd className="min-w-0 text-end tabular-nums text-fg">
              {f.value}
              {f.note && <span className="block text-xs text-fg-muted">{f.note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div>
        <h3 className="text-sm font-semibold text-fg">{t("tab_detectors")}</h3>
        {dets.length === 0 ? (
          <p className="mt-1 text-sm text-fg-muted">{t("noDetectors")}</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1.5">
            {dets.slice(0, DETECTORS).map((x) => {
              const s = d.overview.detectors.find((y) => y.detector_id === x.id);
              return (
                <li key={x.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate text-fg">{x.display_name} <span className="text-xs text-fg-muted">{t("kmShort", { km: x.distance_km })}</span></span>
                  {s && <DetectorBadge state={s.state} />}
                </li>
              );
            })}
            {dets.length > DETECTORS && <li className="text-xs text-fg-muted">{t("andMore", { n: dets.length - DETECTORS })}</li>}
          </ul>
        )}
      </div>
      <div className="mt-auto flex gap-4 text-sm">
        <Link to={`/lahar/rain?river=${river.id}`} className="text-link hover:underline">{t("navRain")}</Link>
        <Link to={`/lahar/flow?river=${river.id}`} className="text-link hover:underline">{t("navFlow")}</Link>
      </div>
    </section>
  );
}
