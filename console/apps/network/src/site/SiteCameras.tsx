import { Link } from "react-router";
import { Settings } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import type { LiveFeed } from "@openkaldera/sdk";
import { LivePlayer, useLiveStateText } from "@openkaldera/registry";
import { buttonClass } from "@openkaldera/ui";
import { networkMessages } from "../messages";

/** Feeds are set up in the Cameras app. */
export function SiteCameras({ feeds, canManage }: { feeds: LiveFeed[]; canManage: boolean }) {
  const t = useT(networkMessages);
  const state = useLiveStateText();
  return (
    <>
      {canManage && (
        <Link to="/cameras/live" className={`${buttonClass("secondary", "sm")} self-end`}>
          <Settings aria-hidden className="size-4" />
          {t("camerasManage")}
        </Link>
      )}
      <ul className="grid gap-[var(--d-gap)] md:grid-cols-2">
        {feeds.map((f) => (
          <li key={f.id} className="overflow-hidden rounded-xl bg-surface">
            <LivePlayer feed={f} />
            <div className="px-[min(1rem,var(--d-pad))] py-[min(0.75rem,var(--d-pad))]">
              <p className="font-medium text-fg">{f.label}</p>
              <p className="type-caption text-fg-muted">{state(f)}</p>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
