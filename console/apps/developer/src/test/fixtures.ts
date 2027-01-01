import type { ApiRequest, Delivery, Endpoint, EventType } from "../tools/api";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export const request = (over: Partial<ApiRequest> = {}): ApiRequest => ({
  time: ago(1), service: "events", method: "GET", path: "/v1/events", query: ["limit"], status: 200, duration_ms: 12, body_bytes: 0, request_id: "req-ok-1", caller: "service:my-program", via: "", code: "", error: "", field: "", ...over,
});
export const REQUESTS = [
  request(),
  request({ time: ago(2), method: "POST", path: "/v1/picks", query: [], status: 403, body_bytes: 180, request_id: "req-no-1", code: "permission_denied", error: "events.picks.create is needed on the catalogue" }),
  request({ time: ago(3), service: "data", path: "/v1/observations", status: 401, request_id: "req-no-2", caller: "", code: "unauthenticated", error: "the token is missing" }),
];

const type = (t: string, group: EventType["group"], description: string): EventType => ({ type: t, group, description, sample: { specversion: "1.0", type: t } });
export const EVENT_TYPES = [
  type("id.kaldera.alarm.raised", "alarms", "An alarm was raised."), type("id.kaldera.alarm.cleared", "alarms", "The condition ended by itself."),
  type("id.kaldera.event.create", "events", "An event was added."), type("id.kaldera.assessment.publish", "assessments", "An assessment was published."),
];
export const endpoint = (over: Partial<Endpoint> = {}): Endpoint => ({
  id: "wh_duty", display_name: "Duty chat", url: "https://example.org/kaldera", types: ["id.kaldera.alarm.*"], volcanoes: [], min_severity: "high", note: "", active: true, stopped: "", failing_since: null, last_success_at: ago(8), last_error: "",
  old_secret_until: null, version: 1, created_at: ago(9000), created_by: "user:ana@office.example", updated_at: ago(9000), updated_by: "user:ana@office.example", ...over,
});
export const ENDPOINTS = [
  endpoint(),
  endpoint({ id: "wh_map", display_name: "Public map", url: "https://example.org/map", types: ["id.kaldera.event.create"], volcanoes: ["volcano1"], min_severity: "", failing_since: ago(40), last_error: "status 502" }),
  endpoint({ id: "wh_old", display_name: "Old system", types: ["id.kaldera.assessment.*"], active: false, stopped: "the address answered 410 Gone", min_severity: "" }),
];
export const delivery = (over: Partial<Delivery> = {}): Delivery => ({
  id: "dl_1", endpoint_id: "wh_duty", event_id: "ev-1", event_type: "id.kaldera.alarm.raised", subject: "al-1", created_at: ago(8), status: "delivered", next_at: null, tries: 1, attempts: [{ at: ago(8), status: 204, duration_ms: 84, error: "", response: "" }], ...over,
});
export const DELIVERIES = [
  delivery(),
  delivery({ id: "dl_2", endpoint_id: "wh_map", event_type: "id.kaldera.event.create", status: "pending", next_at: new Date(Date.now() + 600_000).toISOString(), tries: 2, attempts: [{ at: ago(40), status: 0, duration_ms: 10_000, error: "no answer in time", response: "" }, { at: ago(39), status: 502, duration_ms: 20, error: "status 502", response: "<html>Bad gateway</html>" }] }),
];

export type ToolsOptions = { endpoints?: Endpoint[]; requests?: ApiRequest[] };

/** The answers of the request log and the webhooks service, or null for other addresses. */
export function toolsApi(url: string, init?: RequestInit, { endpoints = ENDPOINTS, requests = REQUESTS }: ToolsOptions = {}): Response | null {
  const u = new URL(url, "http://x");
  if (u.pathname === "/api/logs/v1/logs/requests") {
    const [id, outcome] = [u.searchParams.get("request_id"), u.searchParams.get("outcome")];
    return json({ requests: requests.filter((r) => (!id || r.request_id === id) && (outcome !== "problems" || r.status >= 400)), truncated: false });
  }
  if (!u.pathname.startsWith("/api/webhooks/v1/")) return null;
  const [kind, id, action] = u.pathname.slice("/api/webhooks/v1/".length).split("/");
  const method = init?.method ?? "GET";
  if (kind === "event-types") return json({ event_types: EVENT_TYPES });
  if (kind === "endpoints") {
    if (!id) return method === "POST" ? json({ ...endpoint({ id: "wh_new", last_success_at: null }), ...JSON.parse(String(init?.body)), secret: "whsec_c2VjcmV0" }, 201) : json({ endpoints });
    const e = endpoints.find((x) => x.id === id) ?? endpoint();
    if (action === "ping") return json(delivery({ id: "dl_ping", event_type: "id.kaldera.webhook.ping", status: "pending", tries: 0, attempts: [] }), 202);
    if (action === "rotate-secret") return json({ ...e, secret: "whsec_bmV3" });
    return method === "DELETE" ? new Response(null, { status: 204 }) : json(e);
  }
  if (!id) {
    const [e, s] = [u.searchParams.get("endpoint"), u.searchParams.get("status")];
    return json({ deliveries: DELIVERIES.filter((d) => (!e || d.endpoint_id === e) && (!s || d.status === s)), next: "" });
  }
  const d = DELIVERIES.find((x) => x.id === id) ?? delivery({ id });
  return json({ ...d, body: { specversion: "1.0", type: d.event_type, data: { title: "SO2 flux above its threshold" } } }, action ? 202 : 200);
}
