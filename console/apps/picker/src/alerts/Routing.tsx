/** Where alerts go: routes to channels, escalations with their delay. Secrets are redacted by the server. */
import { useState } from "react";
import clsx from "clsx";
import { ArrowRight } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { Button, Card, CardHeader, ErrorState, Loading } from "@openkaldera/ui";
import { testChannel, useRouting, type Routing as RoutingDoc } from "../api";
import { pickerMessages } from "../messages";
import { ChannelIcon } from "./ChannelIcon";
import { formatWindow } from "./format";

export function Routing({ canTest }: { canTest: boolean }) {
  const t = useT(pickerMessages);
  const q = useRouting();
  return (
    <Card>
      <CardHeader title={t("routingTitle")} description={q.data?.language ? t("routingLanguage", { language: q.data.language.toUpperCase() }) : undefined} />
      <div className="px-[min(1rem,var(--d-pad))] pb-4">
        {q.isError && (q.error as { status?: number }).status === 404 ? (
          <p className="text-sm text-fg-muted">{t("routingUnavailable")}</p>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isPending ? (
          <Loading label={t("loading")} />
        ) : !q.data.routes.length && !q.data.channels.length ? (
          <p className="text-sm text-fg-muted">{t("routingNoneBody")}</p>
        ) : (
          <div className="grid gap-x-10 gap-y-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Routes doc={q.data} />
            <Channels doc={q.data} canTest={canTest} />
          </div>
        )}
      </div>
    </Card>
  );
}

function Routes({ doc }: { doc: RoutingDoc }) {
  const t = useT(pickerMessages);
  const kinds = new Map(doc.channels.map((c) => [c.name, c.kind]));
  const any = t("routingAny");
  return (
    <section aria-labelledby="routes-h">
      <h3 id="routes-h" className="mb-1 text-xs font-semibold text-fg-muted">{t("routingRoutes")}</h3>
      <ul className="flex flex-col divide-y divide-line text-sm">
        {doc.routes.map((r) => {
          const when = [
            `${t("routingSeverities")}: ${r.severities.join(", ") || any}`,
            `${t("routingRules")}: ${r.rules.join(", ") || any}`,
            r.volcanoes.length > 0 && `${t("routingVolcanoes")}: ${r.volcanoes.join(", ")}`,
            r.escalate_after_s === null ? `${t("routingTransitions")}: ${(r.transitions.length ? r.transitions : ["firing", "resolved"]).join(", ")}` : t("routingEscalate", { after: formatWindow(r.escalate_after_s) }),
          ].filter(Boolean);
          return (
            <li key={r.name} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2">
              <div className="min-w-0">
                <p className="font-medium text-fg">{r.name}</p>
                <p className="text-xs text-fg-muted">{when.join(" · ")}</p>
              </div>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-fg">
                <ArrowRight aria-label={t("routingTo")} className="size-4 text-fg-muted" />
                {r.channels.map((c) => (
                  <span key={c} className="inline-flex items-center gap-1.5">
                    <ChannelIcon kind={kinds.get(c) ?? ""} className="size-3.5 text-fg-muted" />
                    {c}
                  </span>
                ))}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Channels({ doc, canTest }: { doc: RoutingDoc; canTest: boolean }) {
  const t = useT(pickerMessages);
  const [state, setState] = useState<Record<string, { busy: boolean; ok?: boolean; error?: string }>>({});
  const test = async (name: string) => {
    setState((s) => ({ ...s, [name]: { busy: true } }));
    const r = await testChannel(name);
    setState((s) => ({ ...s, [name]: { busy: false, ok: r.ok, error: r.error } }));
  };
  return (
    <section aria-labelledby="channels-h">
      <h3 id="channels-h" className="mb-1 text-xs font-semibold text-fg-muted">{t("routingChannels")}</h3>
      <ul className="flex flex-col divide-y divide-line text-sm">
        {doc.channels.map((c) => {
          const s = state[c.name];
          return (
            <li key={c.name} className="py-2">
              <div className="flex items-center gap-2.5">
                <ChannelIcon kind={c.kind} className="size-4 shrink-0 text-fg-muted" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-fg">{c.name}</p>
                  <p className="truncate text-xs text-fg-muted">{c.kind}{c.target ? ` · ${c.target}` : ""}</p>
                </div>
                {canTest && (
                  <Button size="sm" variant="ghost" loading={s?.busy} onClick={() => void test(c.name)}>
                    {t("routingTest")}
                    <span className="sr-only">: {c.name}</span>
                  </Button>
                )}
              </div>
              {s && !s.busy && (
                <p role="status" className={clsx("mt-1 text-xs", s.ok ? "text-ok" : "text-bad")}>
                  {s.ok ? t("routingTestOk") : t("routingTestFailed", { error: s.error || "?" })}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
