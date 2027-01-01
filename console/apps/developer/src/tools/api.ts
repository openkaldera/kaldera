import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiFetch } from "@openkaldera/sdk";

const s = z.string();
const n = z.number();
const time = s.nullable();

export const apiRequestSchema = z.object({
  time: s, service: s, method: s, path: s, query: z.array(s).default([]), status: n, duration_ms: n, body_bytes: n, request_id: s,
  caller: s.default(""), via: s.default(""), code: s.default(""), error: s.default(""), field: s.default(""),
});
export const SEVERITIES = ["low", "medium", "high", "critical"] as const;
export const STATUSES = ["pending", "delivered", "failed", "cancelled"] as const;
export const eventTypeSchema = z.object({ type: s, group: z.enum(["alarms", "events", "assessments"]), description: s, sample: z.record(s, z.unknown()) });
export const endpointSchema = z.object({
  id: s, display_name: s, url: s, types: z.array(s), volcanoes: z.array(s), min_severity: z.enum(["", ...SEVERITIES]), note: s, active: z.boolean(), stopped: s,
  failing_since: time, last_success_at: time, last_error: s, old_secret_until: time, version: n, created_at: s, created_by: s, updated_at: s, updated_by: s, secret: s.optional(),
});
export const deliverySchema = z.object({
  id: s, endpoint_id: s, event_id: s, event_type: s, subject: s, created_at: s, status: z.enum(STATUSES), next_at: time, tries: n,
  attempts: z.array(z.object({ at: s, status: n, duration_ms: n, error: s, response: s })), body: z.record(s, z.unknown()).optional(),
});

export type ApiRequest = z.infer<typeof apiRequestSchema>;
export type EventType = z.infer<typeof eventTypeSchema>;
export type Endpoint = z.infer<typeof endpointSchema>;
export type Delivery = z.infer<typeof deliverySchema>;
export type EndpointInput = Pick<Endpoint, "display_name" | "url" | "types" | "volcanoes" | "min_severity" | "note">;

export type RequestQuery = { caller: string; outcome: "all" | "problems"; seconds: number; id: string };

/** Requests newest first: the person's own without a caller, everyone's with "*". */
export const useApiRequests = ({ caller, outcome, seconds, id }: RequestQuery, live: boolean) =>
  useQuery({
    queryKey: ["logs", "requests", caller, outcome, seconds, id],
    queryFn: () => {
      const q = new URLSearchParams({ outcome, start: new Date(Date.now() - seconds * 1000).toISOString(), limit: "500" });
      if (caller) q.set("caller", caller);
      if (id) q.set("request_id", id);
      return apiFetch(`/api/logs/v1/logs/requests?${q}`, z.object({ requests: z.array(apiRequestSchema), truncated: z.boolean() }));
    },
    refetchInterval: live ? 3000 : false,
  });

const API = "/api/webhooks/v1";
const path = (...parts: string[]) => [API, ...parts.map(encodeURIComponent)].join("/");
const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const useEventTypes = () =>
  useQuery({ queryKey: ["webhooks", "types"], queryFn: () => apiFetch(`${API}/event-types`, z.object({ event_types: z.array(eventTypeSchema) })), select: (d) => d.event_types, staleTime: Infinity });

export const useEndpoints = () =>
  useQuery({ queryKey: ["webhooks", "endpoints"], queryFn: () => apiFetch(`${API}/endpoints`, z.object({ endpoints: z.array(endpointSchema) })), select: (d) => d.endpoints, refetchInterval: 10_000 });

export const useDeliveries = (endpoint: string, status: string) =>
  useInfiniteQuery({
    queryKey: ["webhooks", "deliveries", endpoint, status],
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: "50" });
      if (endpoint) q.set("endpoint", endpoint);
      if (status) q.set("status", status);
      if (pageParam) q.set("before", pageParam);
      return apiFetch(`${API}/deliveries?${q}`, z.object({ deliveries: z.array(deliverySchema), next: s }));
    },
    initialPageParam: "",
    getNextPageParam: (last) => last.next || undefined,
    refetchInterval: 5000,
  });

export const useDelivery = (id: string) =>
  useQuery({ queryKey: ["webhooks", "delivery", id], queryFn: () => apiFetch(path("deliveries", id), deliverySchema), refetchInterval: (q) => (q.state.data?.status === "pending" ? 2000 : 15_000) });

function useSend<V, T>(fn: (v: V) => Promise<T>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: ["webhooks"] }) });
}

export const useSaveEndpoint = (was: Endpoint | null) =>
  useSend((v: EndpointInput) => (was ? apiFetch(path("endpoints", was.id), endpointSchema, send("PATCH", { ...v, version: was.version })) : apiFetch(`${API}/endpoints`, endpointSchema, send("POST", v))));
export const useSwitchEndpoint = () => useSend((e: Endpoint) => apiFetch(path("endpoints", e.id), endpointSchema, send("PATCH", { active: !e.active, version: e.version })));
export const useDeleteEndpoint = () => useSend((id: string) => apiFetch(path("endpoints", id), z.unknown(), send("DELETE")));
export const useRotateSecret = () => useSend((id: string) => apiFetch(path("endpoints", id, "rotate-secret"), endpointSchema, send("POST")));
export const usePing = () => useSend((id: string) => apiFetch(path("endpoints", id, "ping"), deliverySchema, send("POST")));
export const useRedeliver = () => useSend((id: string) => apiFetch(path("deliveries", id, "redeliver"), deliverySchema, send("POST")));
