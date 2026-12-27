/** Incidents that closed, newest first: five at a time, the rest a click away. */
import { useState } from "react";
import { formatDateTime, useT } from "@openkaldera/app-sdk";
import { useIncidentHistory } from "@openkaldera/sdk";
import { ageSeconds, Button, Container, ErrorState, shortDuration, Table, Td, Th } from "@openkaldera/ui";
import { streamHealthMessages } from "../messages";
import { Resource } from "../shared/Resource";

const FIRST = 5;
const MAX = 50;

export function History({ now }: { now: number }) {
  const t = useT(streamHealthMessages);
  const history = useIncidentHistory();
  const [all, setAll] = useState(false);
  const rows = history.data ?? [];
  const shown = rows.slice(0, all ? MAX : FIRST);
  return (
    <Container title={t("historyTitle")} flush>
      {history.isError ? (
        <ErrorState error={history.error} onRetry={() => history.refetch()} />
      ) : rows.length === 0 ? (
        <p className="px-[var(--d-pad)] pb-[var(--d-pad)] text-sm text-fg-muted">{t("noHistory")}</p>
      ) : (
        <>
          <Table label={t("historyTitle")}>
            <thead>
              <tr>
                <Th>{t("incident")}</Th>
                <Th>{t("rootCause")}</Th>
                <Th align="right">{t("duration")}</Th>
                <Th align="right">{t("resolved")}</Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((inc) => (
                <tr key={`${inc.key}-${inc.opened_at}`}>
                  <Td>
                    <span className="block font-medium">
                      <Resource r={inc.root} />
                    </span>
                    <span className="text-xs text-fg-muted">{inc.owner ? t("owner", { owner: inc.owner }) : t("noOwner")}</span>
                  </Td>
                  <Td>{inc.reason}</Td>
                  <Td align="right" className="whitespace-nowrap">
                    <span title={formatDateTime(inc.opened_at)}>{inc.resolved_at ? shortDuration((Date.parse(inc.resolved_at) - Date.parse(inc.opened_at)) / 1000) : "–"}</span>
                  </Td>
                  <Td align="right" className="whitespace-nowrap">{inc.resolved_at ? <span title={formatDateTime(inc.resolved_at)}>{t("ago", { time: shortDuration(ageSeconds(inc.resolved_at, now) ?? 0) })}</span> : "–"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {rows.length > FIRST && (
            <Button size="sm" variant="ghost" className="m-2" onClick={() => setAll((x) => !x)}>
              {all ? t("showFewer") : t("showAll", { count: Math.min(rows.length, MAX) })}
            </Button>
          )}
        </>
      )}
    </Container>
  );
}
