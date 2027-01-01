import { useQueries, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiFetch } from "./api";
import { observationsResponseSchema, type Observation } from "./schemas";

export const REJECTION_REASONS = ["station_mismatch", "invalid_sequence", "invalid_value", "missing_time", "time_out_of_range", "unknown_channel", "unit_mismatch"] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

const rejectionSchema = z.object({
  reason: z.string(),
  channel_id: z.string(),
  count: z.number(),
  detail: z.string(),
});
export type Rejection = z.infer<typeof rejectionSchema>;

const text = () => z.string().nullish().transform((v) => v ?? "");

export const agentRequestSchema = z.object({
  time: z.string(),
  service: z.string(),
  method: z.string(),
  path: z.string(),
  status: z.number(),
  duration_ms: z.number(),
  body_bytes: z.number(),
  request_id: z.string(),
  /** Whose token came with it; empty when none was valid. */
  caller: text(),
  code: text(),
  error: text(),
  accepted: z.number().nullish().transform((v) => v ?? null),
  rejected: z.number().nullish().transform((v) => v ?? null),
  rejections: z.array(rejectionSchema).nullish().transform((v) => v ?? []),
});
export type AgentRequest = z.infer<typeof agentRequestSchema>;

export const agentRequestsSchema = z.object({
  requests: z.array(agentRequestSchema).nullish().transform((v) => v ?? []),
  truncated: z.boolean().nullish().transform((v) => v ?? false),
});

export type AgentRequestOutcome = "all" | "problems";

/** What a station's agent asked of the platform in the last `seconds`, newest first. Successes are kept only during full logs. */
export function useAgentRequests(station: string, outcome: AgentRequestOutcome, seconds: number, o: { enabled?: boolean; limit?: number; refetchInterval?: number | false } = {}) {
  return useQuery({
    enabled: o.enabled,
    queryKey: ["logs", "agent-requests", station, outcome, seconds, o.limit ?? null],
    queryFn: () => {
      const p = new URLSearchParams({ station, outcome, start: new Date(Date.now() - seconds * 1000).toISOString() });
      if (o.limit) p.set("limit", String(o.limit));
      return apiFetch(`/api/logs/v1/logs/agent-requests?${p}`, agentRequestsSchema);
    },
    placeholderData: (previous, query) => (query?.queryKey[2] === station ? previous : undefined),
    refetchInterval: o.refetchInterval ?? 5_000,
  });
}

/** Each channel's readings of the last `seconds`, oldest first; undefined until they are known. */
export function useRecentReadings(station: string, channels: string[], seconds: number): (Observation[] | undefined)[] {
  return useQueries({
    queries: channels.map((channel) => ({
      queryKey: ["observations", "recent", station, channel, seconds],
      queryFn: async () => {
        const now = Date.now();
        // Five minutes ahead, as far as ingest lets a station's clock run fast.
        const p = new URLSearchParams({ station, channel, from: new Date(now - seconds * 1000).toISOString(), to: new Date(now + 300_000).toISOString(), limit: "10000" });
        const { items } = await apiFetch(`/api/data/v1/observations?${p}`, observationsResponseSchema);
        return [...items].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
      },
      refetchInterval: 5_000,
    })),
    combine: (rs) => rs.map((r) => r.data),
  });
}
