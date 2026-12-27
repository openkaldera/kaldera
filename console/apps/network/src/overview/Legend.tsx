import type { ReactNode } from "react";
import { useT } from "@openkaldera/app-sdk";
import { FlowLine, type LinkFlow, type MapLink, type MapPoint } from "@openkaldera/ui";
import { networkMessages } from "../messages";

const FLOWS: [LinkFlow, "flowFlowing" | "flowWeak" | "flowSilent" | "flowDown"][] = [
  ["flowing", "flowFlowing"],
  ["weak", "flowWeak"],
  ["silent", "flowSilent"],
  ["down", "flowDown"],
];

const PLACE: { key: string; text: "legendStationOnline" | "legendStationOffline" | "neverConnected" | "legendPlanned" | "legendPost" | "legendOffice" | "legendVolcano"; has: (p: MapPoint) => boolean; mark: ReactNode }[] = [
  { key: "online", text: "legendStationOnline", has: (p) => p.kind === "station" && p.status === "online", mark: <circle cx="7" cy="7" r="6" className="fill-ok stroke-ok" strokeWidth="2" /> },
  { key: "offline", text: "legendStationOffline", has: (p) => p.kind === "station" && p.status === "offline", mark: <circle cx="7" cy="7" r="6" className="fill-bad stroke-bad" strokeWidth="2" /> },
  { key: "never", text: "neverConnected", has: (p) => p.kind === "station" && p.status === "never_seen", mark: <circle cx="7" cy="7" r="6" className="fill-surface stroke-fg-muted" strokeWidth="2" /> },
  { key: "planned", text: "legendPlanned", has: (p) => p.status === "planned", mark: <circle cx="7" cy="7" r="6" className="fill-surface stroke-info" strokeWidth="2" /> },
  { key: "post", text: "legendPost", has: (p) => p.kind === "post", mark: <polygon points="7,1 13,7 7,13 1,7" className="fill-accent-soft stroke-accent" strokeWidth="2" /> },
  { key: "office", text: "legendOffice", has: (p) => p.kind === "office", mark: <rect x="1" y="1" width="12" height="12" rx="2" className="fill-accent-soft stroke-accent" strokeWidth="2" /> },
  { key: "volcano", text: "legendVolcano", has: (p) => p.kind === "volcano", mark: <polygon points="7,1 13,13 1,13" className="fill-warn-soft stroke-warn" strokeWidth="2" /> },
];

/** The map's key, with only what the map shows: place symbols, and link lines by data flow. */
export function Legend({ points, links }: { points: MapPoint[]; links: MapLink[] }) {
  const t = useT(networkMessages);
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-fg-muted" aria-label={t("mapLegend")}>
      {PLACE.filter((e) => points.some(e.has)).map((e) => (
        <li key={e.key} className="flex items-center gap-1.5">
          <svg aria-hidden width="14" height="14">{e.mark}</svg>
          {t(e.text)}
        </li>
      ))}
      {FLOWS.filter(([flow]) => links.some((l) => l.flow === flow)).map(([flow, text]) => (
        <li key={flow} className="flex items-center gap-1.5">
          <svg aria-hidden width="44" height="20"><FlowLine d="M2,10 L42,10" mid={{ x: 22, y: 10 }} flow={flow} unit={0.8} still /></svg>
          {t(text)}
        </li>
      ))}
      {links.some((l) => !l.flow) && (
        <li className="flex items-center gap-1.5">
          <svg aria-hidden width="20" height="6"><line x1="0" y1="3" x2="20" y2="3" className="stroke-fg-muted" strokeWidth="2" /></svg>
          {t("legendLinkIdle")}
        </li>
      )}
    </ul>
  );
}
