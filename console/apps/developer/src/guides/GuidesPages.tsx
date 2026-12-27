import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, ArrowRight, Clock, Languages } from "lucide-react";
import { formatNumber, useLocale, useT } from "@openkaldera/app-sdk";
import { Alert, PageHeader } from "@openkaldera/ui";
import type { Guide } from "../content/library";
import { useBase, useDeveloper } from "../content/useContent";
import { messages } from "../messages";
import { NotFound, WithContent, useScrollToHash } from "../shared/parts";
import { Reader } from "../shared/Reader";

export const minutes = (words: number) => Math.max(1, Math.round(words / 200));

function GuideRow({ g }: { g: Guide }) {
  const t = useT(messages);
  const foreign = g.lang !== useLocale();
  return (
    <li>
      <Link to={g.id} className="group grid gap-x-6 gap-y-0.5 px-5 py-3 hover:bg-surface-2 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_7rem] md:items-baseline">
        <span lang={g.lang} className="min-w-0 font-medium text-fg group-hover:text-accent">{g.title}</span>
        <span lang={g.lang} className="min-w-0 text-sm text-fg-muted">{g.blurb}</span>
        <span className="text-xs tabular-nums text-fg-muted md:text-end">
          {t("readingTime", { minutes: minutes(g.words) })}
          {foreign && <span className="md:block"> {t("inEnglish")}</span>}
        </span>
      </Link>
    </li>
  );
}

export function GuidesPage() {
  const t = useT(messages);
  useScrollToHash(useDeveloper().isSuccess);
  return (
    <WithContent>
      {(dev) => (
        <>
          <PageHeader title={t("guidesTitle")} description={t("guidesDescription", { count: dev.guides.length })} />
          <div className="space-y-[var(--d-gap-l)]">
            {dev.sections.map((s) => (
              <section key={s.id} aria-labelledby={`sec-${s.id}`} className="rounded-xl bg-surface">
                <h2 id={`sec-${s.id}`} className="type-heading scroll-mt-4 px-5 pb-1 pt-4 text-fg">{s.title}</h2>
                <ul className="divide-y divide-line pb-2">
                  {s.guides.map((x) => (
                    <GuideRow key={x.id} g={x} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </WithContent>
  );
}

export function GuidePage() {
  const t = useT(messages);
  const base = useBase();
  const locale = useLocale();
  const [params] = useSearchParams();
  const { section, id: name = "" } = useParams();
  const id = section ? `${section}/${name}` : name;
  return (
    <WithContent>
      {(dev) => {
        const i = dev.guides.findIndex((g) => g.id === id);
        const own = dev.guides[i];
        const g = (params.get("lang") === "en" && own?.english) || own;
        if (!g || !own) return <NotFound what={id} back={`${base}/guides`} backLabel={t("guidesTitle")} />;
        const prev = dev.guides[i - 1];
        const next = dev.guides[i + 1];
        const title = g.blocks.findIndex((b) => b.kind === "heading");
        const body = g.blocks[title]?.kind === "heading" && (g.blocks[title] as { level: number }).level === 1 ? g.blocks.filter((_, j) => j !== title) : g.blocks;
        return (
          <Reader
            blocks={body}
            lang={g.lang}
            header={
              <>
                <PageHeader title={g.title} description={g.blurb} />
                <p className="-mt-4 mb-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-subtle">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock aria-hidden className="size-3.5" />
                    {t("readingTimeWords", { minutes: minutes(g.words), words: formatNumber(g.words) })}
                  </span>
                  {(own.english || own.lang !== locale) && (
                    <span className="inline-flex items-center gap-1.5">
                      <Languages aria-hidden className="size-3.5" />
                      {own.english ? (
                        <Link to={{ search: g === own ? "?lang=en" : "" }} className="text-link hover:underline">
                          {t(g === own ? "readEnglish" : "readTranslation")}
                        </Link>
                      ) : (
                        t("notTranslated")
                      )}
                    </span>
                  )}
                </p>
                {g.stale && (
                  <div className="mb-6 max-w-[46rem]">
                    <Alert type="warning" header={t("staleTitle")}>{t("staleBody")}</Alert>
                  </div>
                )}
              </>
            }
            footer={
              <nav aria-label={t("guideNavigation")} className="mt-12 grid max-w-[46rem] gap-3 border-t border-line pt-6 sm:grid-cols-2">
                {prev ? (
                  <Link to={`${base}/guides/${prev.id}`} className="group rounded-lg bg-surface p-4 hover:bg-surface-2">
                    <span className="flex items-center gap-1 text-xs text-fg-muted">
                      <ArrowLeft aria-hidden className="size-3.5" />
                      {t("previous")}
                    </span>
                    <span lang={prev.lang} className="mt-1 block font-medium text-fg group-hover:text-accent">{prev.title}</span>
                  </Link>
                ) : (
                  <span />
                )}
                {next && (
                  <Link to={`${base}/guides/${next.id}`} className="group rounded-lg bg-surface p-4 text-end hover:bg-surface-2">
                    <span className="flex items-center justify-end gap-1 text-xs text-fg-muted">
                      {t("next")}
                      <ArrowRight aria-hidden className="size-3.5" />
                    </span>
                    <span lang={next.lang} className="mt-1 block font-medium text-fg group-hover:text-accent">{next.title}</span>
                  </Link>
                )}
              </nav>
            }
          />
        );
      }}
    </WithContent>
  );
}
