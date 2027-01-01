import { fromSummit, hasGeo, type NetworkDocument } from "@openkaldera/registry";
import { formatNumber } from "@openkaldera/app-sdk";
import type { Person } from "./model";
import { directionKey } from "./model";
import { useET, type Clock } from "./shared";

/** Where people in the field were when they last wrote, in words. */
export function People({ people, doc, volcano, nameOf, clock }: { people: Person[]; doc: NetworkDocument | undefined; volcano: string; nameOf: (email: string) => string; clock: Clock }) {
  const t = useET();
  const summit = doc?.volcanoes.find((v) => v.id === volcano)?.placement;
  return (
    <section aria-labelledby="people" className="text-sm text-fg">
      <h3 id="people" className="font-semibold">{t("people")}</h3>
      <p className="text-xs text-fg-muted">{t("peopleHint")}</p>
      <ul className="mt-1 max-h-24 overflow-y-auto">
        {people.map((p) => {
          const from = summit && hasGeo(summit) ? fromSummit(summit, p) : null;
          const d = from && directionKey(from.direction);
          const values = { who: nameOf(p.who), time: clock(p.at) };
          return (
            <li key={p.who} className="tabular-nums">
              {from && d ? t("personFrom", { ...values, km: formatNumber(from.km, { maximumFractionDigits: 1 }), direction: t(d) }) : summit && hasGeo(summit) ? t("personSummit", values) : t("personAt", { ...values, lat: formatNumber(p.lat, { maximumFractionDigits: 4 }), lon: formatNumber(p.lon, { maximumFractionDigits: 4 }) })}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
