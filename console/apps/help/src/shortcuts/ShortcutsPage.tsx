/** Every keyboard shortcut: the console's own, then each app's, in the help drawer's two-column tables. */
import { useState } from "react";
import { useShell, useT } from "@openkaldera/app-sdk";
import { ShortcutTable } from "@openkaldera/shell";
import { Card, CardHeader, ListFilter, PageHeader, textMatches } from "@openkaldera/ui";
import { helpMessages } from "../messages";

export function ShortcutsPage() {
  const t = useT(helpMessages);
  const shell = useShell();
  const [q, setQ] = useState("");
  // The longest first, so that the two columns end close together.
  const apps = (shell.appHelp?.() ?? []).filter((h) => h.shortcuts.length > 0).sort((a, b) => b.shortcuts.length - a.shortcuts.length);
  const matches = (name: string, rows: { action: string }[]) => !q.trim() || textMatches(q, [name, ...rows.map((r) => r.action)].join(" "));
  const found = apps.filter((h) => matches(h.app.name, h.shortcuts));
  const global = [
    { keys: ["⌘", "K"], action: t("shortcutsSearch") },
    { keys: ["?"], action: t("shortcutsHelp") },
    { keys: ["Esc"], action: t("shortcutsClose") },
    { keys: ["↑", "↓", "Home", "End"], action: t("shortcutsMenu") },
  ];
  const showGlobal = matches(t("shortcutsGlobal"), global);
  return (
    <>
      <PageHeader title={t("shortcutsTitle")} actions={<ListFilter count={apps.length} value={q} onChange={setQ} label={t("shortcutsFilter")} />} />
      {!showGlobal && found.length === 0 && <p role="status" className="text-sm text-fg-muted">{t("searchNone", { q: q.trim() })}</p>}
      <div className="gap-4 xl:columns-2 [&>*:not(:last-child)]:mb-4 [&>*]:break-inside-avoid">
        {showGlobal && (
          <Card>
            <CardHeader title={t("shortcutsGlobal")} />
            <div className="p-4">
              <ShortcutTable rows={global} label={(k) => k} />
            </div>
          </Card>
        )}
        {found.map((h) => (
          <Card key={h.app.id}>
            <CardHeader title={h.app.name} />
            <div className="p-4">
              <ShortcutTable rows={h.shortcuts} label={(k) => k} headingLevel={3} />
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
