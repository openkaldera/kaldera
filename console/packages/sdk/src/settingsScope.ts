import { useState } from "react";
import type { SettingsEntry } from "./settingsDocs";
import { useHasUnsaved } from "./unsaved";

/**
 * Which scope a settings page shows: the picked one, else the first. A scope removed by someone else, or a new one
 * that sorts first, does not take the page away from unsaved changes: `entry` is then undefined and SettingsDraft asks.
 * `drafted` are scopes with a draft the page itself keeps; they stay listed once removed.
 */
export function useSettingsScope(docs: ReadonlyMap<string, SettingsEntry> | undefined, picked: string | null, drafted: string[] = []) {
  const dirty = useHasUnsaved("view");
  const [shown, setShown] = useState<{ scope: string | null; picked: string | null }>({ scope: null, picked });
  const known = docs ? [...new Set([...docs.keys(), ...drafted])].sort() : [];
  let scope = shown.scope;
  if (docs && !(dirty && scope && shown.picked === picked)) {
    scope = [picked, shown.scope].find((s) => !!s && known.includes(s)) ?? known[0] ?? null;
    if (scope !== shown.scope || (scope === picked && shown.picked !== picked)) setShown({ scope, picked });
  }
  return {
    scope,
    entry: scope ? docs?.get(scope) : undefined,
    scopes: scope && !known.includes(scope) ? [...known, scope].sort() : known,
  };
}
