/** What a firing alert adds to its rule: since when, its peak and events, who was notified, and acknowledging it. */
import { useState } from "react";
import { Link } from "react-router";
import { BellRing, Check } from "lucide-react";
import { useT } from "@openkaldera/app-sdk";
import { Button } from "@openkaldera/ui";
import { formatInstant } from "@openkaldera/wavecharts";
import { useQueryClient } from "@tanstack/react-query";
import { acknowledgeAlert, applyAlert, type Alert } from "../api";
import { pickerMessages } from "../messages";
import { formatDuration } from "../shared/util";
import { Deliveries } from "./Deliveries";
import { formatMeasure } from "./format";

export function FiringDetails({ alert: a, tz, canAck }: { alert: Alert; tz: string; canAck: boolean }) {
  const t = useT(pickerMessages);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = Date.parse(a.started_at);
  const eventsHref = `../events?${new URLSearchParams({ type: a.types.join(","), range: a.window_s > 86_400 ? "30d" : "7d" })}`;
  const ack = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await acknowledgeAlert(a.id);
      if (res) applyAlert(qc, res);
    } catch (e) {
      setError(t("acknowledgeFailed", { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
      <div className="min-w-0">
        <p className="flex flex-wrap gap-x-4 gap-y-0.5 tabular-nums text-fg">
          <span>{t("alertStarted", { time: formatInstant(started, tz, false) })}</span>
          <span>{t("alertLasted", { duration: formatDuration((Date.now() - started) / 1000) })}</span>
          <span>{t("alertPeak", { value: formatMeasure(a.measure, a.peak) })}</span>
          <Link to={eventsHref} className="font-medium text-link underline-offset-2 hover:underline">{t("alertEvents", { count: a.event_ids.length })}</Link>
        </p>
        <Deliveries alertId={a.id} tz={tz} />
      </div>
      {a.acknowledged_by ? (
        <p className="inline-flex items-center gap-1.5 text-fg-muted">
          <Check aria-hidden className="size-4" />
          {t("acknowledgedBy", { who: a.acknowledged_by, time: a.acknowledged_at ? formatInstant(Date.parse(a.acknowledged_at), tz, false) : "" })}
        </p>
      ) : canAck ? (
        <Button size="sm" onClick={ack} loading={busy}>
          {!busy && <BellRing aria-hidden className="size-4" />}
          {t("acknowledge")}
          <span className="sr-only">: {a.display_name}</span>
        </Button>
      ) : null}
      {error && <p role="alert" className="w-full text-bad">{error}</p>}
    </div>
  );
}
