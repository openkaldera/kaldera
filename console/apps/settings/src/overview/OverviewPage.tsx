/** Platform settings at a glance: one line per area with what is in effect, and where the other settings live. */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowRight, BellRing, KeyRound, Mountain, Settings2, Tags } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { usePlatformPermissions, usePlatformSettings } from "@openkaldera/sdk";
import { Card, PageHeader, shortList } from "@openkaldera/ui";
import { useTypes } from "../api/eventTypes";
import { useVolcanoList } from "../api/volcanoes";
import { settingsMessages } from "../messages";
import { ReadOnlyNote } from "../shared/ReadOnlyNote";
import { TypeChip } from "../shared/TypeChip";

function Area({ to, icon: Icon, title, children }: { to: string; icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <li>
      <Link to={to} className="group flex items-center gap-4 px-4 py-4 hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
        <Icon aria-hidden className="size-5 shrink-0 text-fg-muted" />
        <span className="grid min-w-0 flex-1 gap-x-6 gap-y-1 md:grid-cols-[12rem_minmax(0,1fr)] md:items-center">
          <span className="text-sm font-semibold text-fg">{title}</span>
          <span className="min-w-0 text-sm text-fg-muted">{children}</span>
        </span>
        <ArrowRight aria-hidden className="size-4 shrink-0 text-fg-subtle group-hover:text-accent" />
      </Link>
    </li>
  );
}

export function OverviewPage() {
  const t = useT(settingsMessages);
  const perms = usePlatformPermissions(["iam.settings.update", "events.eventTypes.manage"]);
  const readOnly = !perms.pending && !perms.can("iam.settings.update") && !perms.can("events.eventTypes.manage");
  const settings = usePlatformSettings();
  const types = useTypes();
  const volcanoes = useVolcanoList();
  const s = settings.data?.settings;
  const lang = s?.defaults.language === "id" ? "Bahasa Indonesia" : s?.defaults.language === "en" ? "English" : t("languageBrowser");
  const theme = t(s?.defaults.theme === "light" ? "themeLight" : s?.defaults.theme === "dark" ? "themeDark" : "themeSystem");
  const list = types.data ?? [];
  const state = (q: { data: unknown; isError: boolean }) => (q.data ? null : q.isError ? <span className="text-bad">{t("notLoaded")}</span> : t("loading"));

  return (
    <>
      <PageHeader title={t("overviewTitle")} description={t("overviewDescription")} />
      {readOnly && <ReadOnlyNote />}
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line">
          <Area to="general" icon={Settings2} title={t("cardGeneral")}>
            {state(settings) ?? (
              <>
                <span className="text-fg">{s?.observatory.name || t("cardGeneralUnset")}</span> · {t("defaultsLine", { language: lang, theme })}
              </>
            )}
          </Area>
          <Area to="event-types" icon={Tags} title={t("cardTypes")}>
            {state(types) ?? (
              <span className="flex flex-wrap items-center gap-1.5">
                {list.slice(0, 8).map((x) => (
                  <TypeChip key={x.code} code={x.code} color={x.color} muted={!x.active} />
                ))}
                {list.length > 8 && <span className="text-xs">+{list.length - 8}</span>}
                <span className="text-xs">{t("typesCount", { active: list.filter((x) => x.active).length, inactive: list.filter((x) => !x.active).length })}</span>
              </span>
            )}
          </Area>
          <Area to="volcanoes" icon={Mountain} title={t("cardVolcanoes")}>
            {state(volcanoes) ?? (shortList((volcanoes.data ?? []).map((v) => v.display_name), 5) || t("noVolcanoes"))}
          </Area>
          <Area to="alert-routing" icon={BellRing} title={t("cardRouting")}>
            {t("cardRoutingBody")}
          </Area>
          <Area to="/access" icon={KeyRound} title={t("cardAccess")}>
            {t("cardAccessBody")}
          </Area>
        </ul>
      </Card>
    </>
  );
}
