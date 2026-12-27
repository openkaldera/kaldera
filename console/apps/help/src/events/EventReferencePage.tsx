/** The volcanic event reference: every type as a tile with its schematic signal, in the catalogue's order. */
import { useT } from "@openkaldera/app-sdk";
import { PageHeader } from "@openkaldera/ui";
import { helpMessages } from "../messages";
import { TypeCard } from "./TypeCard";
import { useCatalogTypes } from "./useCatalogTypes";

export function EventReferencePage() {
  const t = useT(helpMessages);
  const { types, live } = useCatalogTypes();
  return (
    <>
      <PageHeader title={t("eventsTitle")} description={t("eventsLead")} meta={live.isSuccess ? t("eventsLive") : live.isError ? t("eventsOffline") : undefined} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {types.map((x) => (
          <TypeCard key={x.code} type={x} />
        ))}
      </div>
    </>
  );
}
