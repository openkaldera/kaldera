import { expect, it } from "vitest";
import type { AgentRequest, LogLine } from "@openkaldera/sdk";
import { activity, buildStream, matchesStream, requestIdOf, snippet } from "./stream";

const at = (s: number) => new Date(Date.UTC(2027, 0, 1, 0, 0, s)).toISOString();
const request = (s: number, over: Partial<AgentRequest> = {}): AgentRequest => ({
  time: at(s), service: "ingest", method: "POST", path: "/v1/batches", status: 200, duration_ms: 3, body_bytes: 10, request_id: `r${s}`, caller: "device:ST01", code: "", error: "", accepted: 4, rejected: 0, rejections: [], ...over,
});
const line = (s: number, over: Partial<LogLine> = {}): LogLine => ({ time: at(s), service: "agent", station: "ST01", level: "info", message: "hello", request_id: "", fields: {}, raw: "", ...over });

it("puts requests and log lines in one list, newest first", () => {
  expect(buildStream([request(3), request(1)], [line(2)], false).map((e) => [e.kind, e.time])).toEqual([["request", at(3)], ["log", at(2)], ["request", at(1)]]);
});

it("folds what went well by address, up to the next problem", () => {
  const beat = { path: "/v1/stations/ST01/heartbeat", accepted: null, rejected: null };
  const s = buildStream([request(9), request(8, beat), request(7), request(6, { status: 401 }), request(5), request(4)], [line(3), line(2, { level: "warn" }), line(1)], true);
  expect(s.map((e) => [e.kind === "request" ? e.request.path.split("/").at(-1) : e.kind, e.count, e.problem])).toEqual([["batches", 2, false], ["heartbeat", 1, false], ["batches", 1, true], ["batches", 2, false], ["log", 1, false], ["log", 1, true], ["log", 1, false]]);
  expect(s[0]).toMatchObject({ time: at(9), since: at(7), accepted: 8 });
});

it("keeps a folded entry's key while newer requests join it", () => {
  expect(buildStream([request(2), request(1)], [], true)[0]!.key).toBe(buildStream([request(1)], [], true)[0]!.key);
});

it("folds the same uneventful log line", () => {
  expect(buildStream([], [line(3), line(2), line(1, { message: "other" })], true).map((e) => e.count)).toEqual([2, 1]);
});

it("gives equal log lines different keys", () => {
  const keys = buildStream([], [line(1), line(1)], false).map((e) => e.key);
  expect(new Set(keys).size).toBe(2);
});

it("filters by kind, by problem and by text, also inside rejections", () => {
  const rejected = buildStream([request(1, { rejected: 1, rejections: [{ reason: "unknown_channel", channel_id: "so2", count: 1, detail: "" }] })], [], true)[0]!;
  const info = buildStream([], [line(1, { fields: { sid: "ABC" } })], true)[0]!;
  expect([matchesStream(rejected, "problems", "SO2"), matchesStream(rejected, "log", ""), matchesStream(info, "problems", ""), matchesStream(info, "all", "sid=abc")]).toEqual([true, false, false, true]);
});

it("finds the request an agent's error is about", () => {
  expect(requestIdOf(line(1, { fields: { error: "uplink: status 401: unauthorized (request ab12)" } }))).toBe("ab12");
  expect(requestIdOf(line(1))).toBeNull();
});

it("counts by part of the range and leaves out what is outside it", () => {
  expect(activity([{ time: at(1), problem: false }, { time: at(10), problem: true }, { time: at(20), problem: false }], Date.parse(at(0)), Date.parse(at(10)), 2)).toEqual([{ ok: 1, problem: 0 }, { ok: 0, problem: 1 }]);
});

it("fills in the station, channel, unit and next sequence number, and no secret", () => {
  const s = snippet("curl", "ST01", { id: "tilt-x", unit: "urad" }, 42);
  for (const x of ['"station_id":"ST01"', '"channel_id":"tilt-x"', '"seq":42', '"unit":"urad"', "$DEVICE_TOKEN"]) expect(s).toContain(x);
});
