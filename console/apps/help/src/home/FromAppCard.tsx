/** Arriving from an app (?from=<id>): that app's own help first, its topics and shortcuts, and a way back. */
import { useState } from "react";
import { Link } from "react-router";
import { ArrowLeft, ChevronRight } from "lucide-react";
import type { ResolvedAppHelp } from "@openkaldera/app-sdk";
import { useT } from "@openkaldera/app-sdk";
import { ShortcutTable } from "@openkaldera/shell";
import { Button, Card, CardHeader } from "@openkaldera/ui";
import { helpMessages } from "../messages";

const SHOWN = 8;
const SUMMARY = "flex cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-fg hover:bg-surface-2";
const CHEVRON = "size-4 shrink-0 text-fg-muted transition-transform group-open:rotate-90";

export function FromAppCard({ help }: { help: ResolvedAppHelp }) {
  const t = useT(helpMessages);
  const [all, setAll] = useState(false);
  const topics = all ? help.topics : help.topics.slice(0, SHOWN);
  return (
    <Card>
      <CardHeader
        title={t("fromApp", { app: help.app.name })}
        description={help.summary ?? undefined}
        actions={
          <Link to={help.app.basePath} className="inline-flex items-center gap-1.5 text-sm font-medium text-link hover:underline">
            <ArrowLeft aria-hidden className="size-4" />
            {t("fromAppOpen", { app: help.app.name })}
          </Link>
        }
      />
      <div className="px-2 pb-3">
        {topics.map((tp, i) => (
          <details key={i} className="group">
            <summary className={SUMMARY}>
              <ChevronRight aria-hidden className={CHEVRON} />
              {tp.title}
            </summary>
            <p className="max-w-[72ch] pb-3 pe-2 ps-8 text-sm leading-relaxed text-fg-muted">{tp.body}</p>
          </details>
        ))}
        {topics.length < help.topics.length && (
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
            {t("more", { count: help.topics.length - topics.length })}
          </Button>
        )}
        {help.shortcuts.length > 0 && (
          <details className="group">
            <summary className={SUMMARY}>
              <ChevronRight aria-hidden className={CHEVRON} />
              {t("fromAppShortcuts")}
              <span className="text-xs font-normal tabular-nums text-fg-muted">{help.shortcuts.length}</span>
            </summary>
            <div className="max-w-2xl px-2 pb-2 pt-1">
              <ShortcutTable rows={help.shortcuts} label={(k) => k} headingLevel={3} />
            </div>
          </details>
        )}
      </div>
    </Card>
  );
}
