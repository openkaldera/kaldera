/** One event type: its signal large, then what it is, how it looks, what it means and how to pick it. */
import { Link, useParams } from "react-router";
import { ArrowLeft, ArrowRight, Eye, Info, Spline, TrendingUp } from "lucide-react";
import { useLocale, useT } from "@openkaldera/app-sdk";
import { Card, EmptyState, ErrorState, Loading, PageHeader } from "@openkaldera/ui";
import { pick } from "../content/types";
import { helpMessages } from "../messages";
import { BandBar, Schematic } from "./Schematic";
import { useCatalogTypes } from "./useCatalogTypes";

export function EventTypePage() {
  const t = useT(helpMessages);
  const locale = useLocale();
  const { code = "" } = useParams();
  const { types, live } = useCatalogTypes();
  const i = types.findIndex((x) => x.code === code);
  const type = types[i];
  if (!type && live.isPending) return <Loading label={t("loading")} />;
  if (!type && live.isError) return <ErrorState error={live.error} onRetry={() => live.refetch()} />;
  if (!type) return <EmptyState headingLevel={1} title={code} description={t("notFound")} />;
  const ref = type.ref;
  const prev = types[i - 1];
  const next = types[i + 1];
  const sections = ref
    ? ([
        [Info, t("whatTitle"), ref.what],
        [Eye, t("looksTitle"), ref.looks],
        [TrendingUp, t("meansTitle"), ref.means],
        [Spline, t("pickTitle"), ref.pick],
      ] as const)
    : [];
  return (
    <div className="max-w-4xl">
      <PageHeader title={`${type.code} · ${type.name}`} description={ref?.aka ? ref.aka : undefined} />
      {ref ? (
        <>
          <Card className="mb-[var(--d-gap)] p-4">
            <Schematic code={type.code} sig={ref.signature} color={type.color} height={120} />
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <BandBar band={ref.signature.band} color={type.color} />
              <p className="flex gap-3 text-xs text-fg-muted">
                <span>{ref.signature.onset === "impulsive" ? t("onsetImpulsive") : t("onsetEmergent")}</span>
                <span>{t("durationAbout", { seconds: ref.signature.seconds })}</span>
              </p>
            </div>
            <p className="mt-2 text-xs text-fg-muted">{t("eventsLead")}</p>
          </Card>
          <Card className="flex flex-col gap-5 p-5">
            {sections.map(([Icon, title, text]) => (
              <section key={title}>
                <h2 className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-fg">
                  <Icon aria-hidden className="size-4" style={{ color: type.color }} />
                  {title}
                </h2>
                <p className="max-w-[72ch] text-sm leading-relaxed text-fg">{pick(text, locale)}</p>
              </section>
            ))}
          </Card>
        </>
      ) : (
        <p className="text-sm text-fg-muted">{t("eventsUnknown")}</p>
      )}
      <nav className="mt-6 flex justify-between gap-3 text-sm">
        {prev ? (
          <Link to={`../${prev.code}`} relative="path" className="inline-flex items-center gap-1.5 font-medium text-link hover:underline">
            <ArrowLeft aria-hidden className="size-4" /> {prev.code}
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link to={`../${next.code}`} relative="path" className="inline-flex items-center gap-1.5 font-medium text-link hover:underline">
            {next.code} <ArrowRight aria-hidden className="size-4" />
          </Link>
        )}
      </nav>
    </div>
  );
}
