import { useT } from "@openkaldera/app-sdk";
import { Badge, StatusBadge } from "@openkaldera/ui";
import { streamHealthMessages } from "../messages";

export function SeverityBadge({ severity }: { severity: string }) {
  const t = useT(streamHealthMessages);
  if (severity === "fault") return <StatusBadge status="stopped">{t("sevFault")}</StatusBadge>;
  if (severity === "warning") return <StatusBadge status="late">{t("sevWarning")}</StatusBadge>;
  return <Badge tone="info">{t("sevInfo")}</Badge>;
}
