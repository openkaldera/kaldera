/** What is broken: the open incidents gathered by cause, lowest layer first, and the layers with none in one line. */
import { useMemo, useState } from "react";
import { useT } from "@openkaldera/app-sdk";
import type { HealthReport } from "@openkaldera/sdk";
import { Container, StatusGlyph } from "@openkaldera/ui";
import { streamHealthMessages } from "../messages";
import { ladder } from "../model";
import { layerName } from "../shared/labels";
import { groupIncidents } from "./group";
import { IncidentGroupRow } from "./IncidentGroupRow";

export function OpenIncidents({ report, now, onInspect }: { report: HealthReport; now: number; onInspect: (sid: string) => void }) {
  const t = useT(streamHealthMessages);
  const groups = useMemo(() => groupIncidents(report.open), [report.open]);
  const streamIds = useMemo(() => new Set(report.streams.map((s) => s.sid)), [report.streams]);
  const [open, setOpen] = useState<string[]>([]);
  const quiet = ladder(report).filter((r) => r.incidents.length === 0).map((r) => layerName(r.layer));
  return (
    <Container flush title={t("openTitle", { count: report.open.length })}>
      <ul>
        {groups.map((g) => (
          <IncidentGroupRow
            key={g.key}
            group={g}
            now={now}
            open={open.includes(g.key)}
            onToggle={() => setOpen((o) => (o.includes(g.key) ? o.filter((k) => k !== g.key) : [...o, g.key]))}
            streamIds={streamIds}
            onInspect={onInspect}
          />
        ))}
      </ul>
      {quiet.length > 0 && (
        <p className="flex items-baseline gap-2 border-t border-line px-[var(--d-pad)] py-2.5 text-xs text-fg-muted">
          <StatusGlyph status="ok" size={10} />
          <span>{t("quietLayers", { layers: quiet.join(", ") })}</span>
        </p>
      )}
    </Container>
  );
}
