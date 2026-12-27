/** The front page's guides: every area with its first tasks. */
import { Link } from "react-router";
import { useLocale, useT } from "@openkaldera/app-sdk";
import { Card, CardHeader } from "@openkaldera/ui";
import { GUIDES } from "../content/guides";
import { pick } from "../content/types";
import { AREAS } from "../guides/areas";
import { helpMessages } from "../messages";

const SHOWN = 6;

export function GuidesByArea() {
  const t = useT(helpMessages);
  const locale = useLocale();
  return (
    <Card>
      <CardHeader
        title={t("guidesTitle")}
        actions={
          <Link to="/help/guides" className="text-sm font-medium text-link hover:underline">
            {t("guidesAll")}
          </Link>
        }
      />
      <div className="gap-x-8 px-[min(1rem,var(--d-pad))] pb-2 sm:columns-2">
        {AREAS.map((a) => {
          const list = GUIDES.filter((g) => g.area === a.id);
          if (!list.length) return null;
          return (
            <section key={a.id} aria-labelledby={`home-${a.id}`} className="break-inside-avoid pb-4">
              <h3 id={`home-${a.id}`} className="mb-1 flex items-center gap-2 text-xs font-semibold text-fg-muted">
                <a.icon aria-hidden className="size-4" />
                {t(a.label)}
              </h3>
              <ul>
                {list.slice(0, SHOWN).map((g) => (
                  <li key={g.id}>
                    <Link to={`/help/guides/${g.id}`} className="block rounded-md py-1 text-sm text-link hover:underline">
                      {pick(g.title, locale)}
                    </Link>
                  </li>
                ))}
                {list.length > SHOWN && (
                  <li>
                    <Link to={`/help/guides#${a.id}`} className="block rounded-md py-1 text-sm text-fg-muted hover:underline">
                      {t("more", { count: list.length - SHOWN })}
                    </Link>
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </Card>
  );
}
