/** The reference sections beside the guides. */
import { Link } from "react-router";
import { ClipboardList, Keyboard, Spline, Type } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { Card, CardHeader } from "@openkaldera/ui";
import { helpMessages } from "../messages";

const SECTIONS = [
  { to: "events", icon: Spline, title: "navEvents", body: "tileEvents" },
  { to: "glossary", icon: Type, title: "navGlossary", body: "tileGlossary" },
  { to: "shortcuts", icon: Keyboard, title: "navShortcuts", body: "tileShortcuts" },
  { to: "runbooks", icon: ClipboardList, title: "navRunbooks", body: "tileRunbooks" },
] as const;

export function LookUp() {
  const t = useT(helpMessages);
  return (
    <Card className="overflow-hidden">
      <CardHeader title={t("lookUp")} />
      <ul className="pb-2">
        {SECTIONS.map(({ to, icon: Icon, title, body }) => (
          <li key={to}>
            <Link to={`/help/${to}`} className="group flex gap-3 px-[min(1rem,var(--d-pad))] py-2 hover:bg-surface-2 focus-visible:-outline-offset-2">
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-muted" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-fg group-hover:text-accent">{t(title)}</span>
                <span className="block text-sm text-fg-muted">{t(body)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
