import type { Notice } from "../api/schemas";
import { fmt, useAT } from "../text";

/** How many recipients have the notice, and how many failed. */
export function DeliveryText({ totals }: { totals: NonNullable<Notice["delivery"]> }) {
  const t = useAT();
  return (
    <span className="whitespace-nowrap tabular-nums">
      {t("deliveredOf", { delivered: fmt.num(totals.delivered), total: fmt.num(totals.total) })}
      {totals.failed > 0 && <span className="font-medium text-bad"> · {t("failedN", { failed: fmt.num(totals.failed) })}</span>}
    </span>
  );
}
