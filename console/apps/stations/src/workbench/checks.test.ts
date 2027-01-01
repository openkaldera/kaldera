import { describe, expect, it } from "vitest";
import type { AgentRequest, Observation, StationRow } from "@openkaldera/sdk";
import { adviceFor, agentChecks, readingWindow, rejectedChannels, type CheckId, type CheckInput } from "./checks";

const NOW = Date.parse("2027-01-01T00:10:00Z");
const iso = (s: number) => new Date(NOW - s * 1000).toISOString();
const station: StationRow = { station_id: "ST01", name: "", status: "online", last_seen: iso(5), pending_bytes: 0, agent_version: "0.1.0", desired_version: 1, channels: [], sample_interval_ms: 1000 };
const reading = { seq: 1 } as Observation;
const request = (ago: number, over: Partial<AgentRequest> = {}): AgentRequest => ({
  time: iso(ago), service: "ingest", method: "POST", path: "/v1/batches", status: 200, duration_ms: 3, body_bytes: 10, request_id: `r${ago}`, caller: "device:ST01", code: "", error: "", accepted: null, rejected: null, rejections: [], ...over,
});
const good: CheckInput = { station, parts: { components: [{ name: "sim", ok: true, detail: "" }], programs: [], computer: { cpu_percent: 20, cores: 4, load1: 0.4, memory_used: 1, memory_total: 4, disk_used: 1, disk_total: 10, temperature_c: 45, uptime_seconds: 900, agent_memory: 1 }, disk_forecast: null }, problems: [], latest: [reading], logServices: ["agent"], now: NOW };
const check = (id: CheckId, over: Partial<CheckInput> = {}) => agentChecks({ ...good, ...over }).find((c) => c.id === id)!;

describe("agentChecks", () => {
  it("is all well for a healthy agent", () => {
    expect(agentChecks(good).filter((c) => c.state !== "ok")).toEqual([]);
  });

  it("tells a refused token from other refusals, and a current one from a past one", () => {
    const problems = [request(20, { status: 401 }), request(600, { status: 422 })];
    expect(check("access", { problems })).toMatchObject({ state: "stopped", text: "bad", count: 1 });
    expect(check("requests", { problems })).toMatchObject({ state: "late", text: "bad", count: 1 });
  });

  it("counts the channels with a recent reading, and does not judge while one is unknown", () => {
    expect(check("readings", { latest: [reading, null] })).toMatchObject({ state: "late", count: 1, total: 2 });
    expect(check("readings", { latest: [null, null] }).state).toBe("stopped");
    expect(check("readings", { latest: [reading, undefined] }).state).toBe("unknown");
    expect(check("readings", { latest: [] }).text).toBe("none");
  });

  it("adds up rejected readings", () => {
    expect(check("rejected", { problems: [request(5, { accepted: 1, rejected: 2 }), request(9, { accepted: 0, rejected: 3 })] })).toMatchObject({ state: "late", count: 5 });
  });

  it("says what is short or hot on the computer, and claims nothing when it is not reported", () => {
    const computer = { ...good.parts!.computer!, disk_used: 9.8, temperature_c: 84 };
    expect(check("computer", { parts: { ...good.parts!, computer } })).toMatchObject({ state: "stopped", text: "bad", troubles: ["disk", "temperature"] });
    expect(check("computer", { parts: { ...good.parts!, computer: null } }).state).toBe("unknown");
  });

  it("names drivers and programs that do not work", () => {
    const parts = { components: [{ name: "modbus", ok: false, detail: "" }], programs: [{ name: "so2", run: "backoff" }] } as unknown as CheckInput["parts"];
    expect(check("parts", { parts })).toMatchObject({ state: "late", names: ["modbus", "so2"] });
  });

  it("claims nothing for a station that never reported, or when the request log cannot be read", () => {
    const never = { station: { ...station, status: "never_seen" as const } };
    expect(check("heartbeat", never)).toMatchObject({ state: "stopped", text: "none" });
    for (const id of ["access", "requests", "rejected", "backlog", "parts", "computer"] as const) expect(check(id, never).state).toBe("unknown");
    for (const id of ["access", "requests", "rejected"] as const) expect(check(id, { problems: undefined }).state).toBe("unknown");
  });
});

it("groups rejected readings by channel and reason with the newest example", () => {
  const x = (detail: string, count: number) => ({ reason: "unit_mismatch", channel_id: "tilt-x", count, detail });
  const rows = rejectedChannels([
    request(5, { rejections: [x("new", 2), { reason: "unknown_channel", channel_id: "so2", count: 9, detail: "" }] }),
    request(50, { rejections: [x("old", 1)] }),
  ]);
  expect(rows.map((r) => [r.channel_id, r.count, r.last])).toEqual([["so2", 9, iso(5)], ["tilt-x", 3, iso(5)]]);
  expect(rows[1]!.detail).toBe("new");
});

it("gives advice by status, and a window that suits slow channels", () => {
  expect([adviceFor(401), adviceFor(503), adviceFor(409)]).toEqual([401, 500, null]);
  expect([readingWindow(1000), readingWindow(600_000)]).toEqual([120, 1800]);
});
