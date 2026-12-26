import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useNetwork } from "@openkaldera/registry";
import { apiFetch } from "@openkaldera/sdk";
import { useT } from "@openkaldera/app-sdk";
import type { ChartEvent } from "./chartKit";
import { rsamMessages } from "./messages";

const schema = z.object({ eruptions: z.array(z.object({ status: z.string(), began_at: z.string(), ended_at: z.string().nullish() })).nullish() });

/** The declared eruptions of the volcano a station watches. Charts are complete without them, so a failure adds nothing. */
export function useEruptionEvents(network: string, station: string): ChartEvent[] {
  const t = useT(rsamMessages);
  const { data: doc } = useNetwork();
  const volcano = doc?.sites.find((s) => s.network_code === network && s.code === station)?.monitors[0];
  const { data } = useQuery({
    queryKey: ["rsam", "eruptions", volcano],
    queryFn: () => apiFetch(`/api/events/v1/eruptions?volcano=${encodeURIComponent(volcano!)}`, schema),
    enabled: !!volcano,
    staleTime: 60_000,
    retry: false,
  });
  return useMemo(
    () =>
      (data?.eruptions ?? [])
        .filter((e) => e.status === "declared")
        .flatMap((e) => [
          { at: Date.parse(e.began_at) / 1000, label: t("eruptionBegan") },
          ...(e.ended_at ? [{ at: Date.parse(e.ended_at) / 1000, label: t("eruptionEnded") }] : []),
        ]),
    [data, t],
  );
}
