import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ShellContext, type ShellContextValue } from "@openkaldera/app-sdk";
import { setLocale } from "@openkaldera/i18n";
import { setToken } from "@openkaldera/sdk";
import { MessageBell } from "./MessageBell";
import { csvRows, draftOf, EMPTY, newExpectation, newStep, readDraft, summaryOf } from "./model";
import { RunPage } from "./runs/RunPage";
import { RunsPage } from "./runs/RunsPage";
import { ScenarioPage } from "./scenarios/ScenarioPage";
import { ScenariosPage } from "./scenarios/ScenariosPage";
import { done, exercisesApi, forTeam, live, scenario, status, type ExercisesOptions } from "./test/fixtures";

const json = (v: unknown, code = 200) => new Response(JSON.stringify(v), { status: code, headers: { "Content-Type": "application/json" } });
const CONTROL = ["exercises.runs.control", "exercises.scenarios.read", "exercises.scenarios.update"];
const NETWORK = { organization: { id: "office", display_name: "Office" }, volcanoes: [{ id: "volcano1", display_name: "Volcano One", gvp_number: "", country: "", type: "", placement: { kind: "geo", lat: -7.5, lon: 100.4 }, classification: "public" }] };
type Sent = { method: string; path: string; body: Record<string, unknown> };

function mount(path: string, { denied = [], ...o }: ExercisesOptions & { denied?: string[] } = {}) {
  const sent: Sent[] = [];
  const notify = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const u = new URL(input, "http://x");
    if (u.pathname === "/api/iam/v1/me/permissions")
      return json({ results: u.searchParams.getAll("resource").flatMap((resource) => u.searchParams.getAll("permission").map((permission) => ({ resource, permission, allowed: !denied.includes(permission) }))) });
    if (u.pathname === "/api/registry/v1/network") return json(NETWORK);
    if (init?.method && init.method !== "GET") sent.push({ method: init.method, path: u.pathname.replace("/api/exercises/v1", ""), body: typeof init.body === "string" ? JSON.parse(init.body) : {} });
    return exercisesApi(input, init, o) ?? json({ detail: "not found" }, 404);
  }));
  const shell = { app: { id: "exercises", basePath: "/exercises" }, user: { subject: "rudi@office.example", principal: "user:rudi@office.example" }, navigate: vi.fn(), notify } as unknown as ShellContextValue;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShellContext.Provider value={shell}>
        <MemoryRouter initialEntries={[path]}>
          <MessageBell />
          <Routes>
            <Route path="/exercises" element={<RunsPage />} />
            <Route path="/exercises/runs/:id" element={<RunPage />} />
            <Route path="/exercises/scenarios" element={<ScenariosPage />} />
            <Route path="/exercises/scenarios/:id" element={<ScenarioPage />} />
            <Route path="/elsewhere" element={<p>elsewhere</p>} />
          </Routes>
        </MemoryRouter>
      </ShellContext.Provider>
    </QueryClientProvider>,
  );
  return { sent, notify };
}

beforeEach(() => { setLocale("en"); setToken("test"); localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("the model", () => {
  it("sums up what was noticed and what was decided in time", () => {
    expect(summaryOf(done())).toEqual({ signs: 2, noticed: 1, typical: 360, decisions: 3, inTime: 1, missed: 2 });
  });
  it("keeps a scenario as it was through the editor", () => {
    const x = scenario();
    expect(readDraft(draftOf(x)).input).toMatchObject({ title: x.title, steps: x.steps, expectations: x.expectations, replay_from: null });
  });
  it("names what is missing, and gives new items ids of their own", () => {
    expect(readDraft(EMPTY).problems).toEqual({ title: "required", steps: "nothing" });
    const a = newStep(EMPTY);
    const d = { ...EMPTY, title: "x", steps: [{ ...a, title: "x", size: "40", at_min: "90" }] };
    expect(newStep(d).id).not.toBe(a.id);
    expect(newExpectation(d).after_step).toBe(a.id);
    expect(readDraft(d).problems).toEqual({ [`${a.id}.size`]: [1, 20], [`${a.id}.at_min`]: [0, 60] });
  });
  it("writes one row for each sign, decision, message and note", () => {
    const rows = csvRows(done());
    expect(rows.slice(1).map((r) => r[0])).toEqual(["sign", "news", "sign", "decision", "decision", "decision", "message", "note"]);
    expect(rows[1]!.slice(6, 9)).toEqual([140, done().steps[0]!.noticed_at, 360]);
    expect(new Set(rows.map((r) => r.length)).size).toBe(1);
  });
});

describe("the pages", () => {
  it("starts an exercise with the chosen scenario", async () => {
    const { sent } = mount("/exercises", { runs: [done()], status: status({ running: null }) });
    fireEvent.click(await screen.findByRole("button", { name: "Start an exercise" }));
    const box = await screen.findByRole("dialog");
    await waitFor(() => expect(within(box).getByRole("option", { name: "Our own scenario" })).toBeTruthy());
    expect(within(box).queryByRole("option", { name: /Kegelisahan/ })).toBeNull();
    fireEvent.change(within(box).getByLabelText("Scenario"), { target: { value: "dome-unrest-en" } });
    fireEvent.change(within(box).getByLabelText("Title"), { target: { value: "Night exercise" } });
    fireEvent.click(within(box).getByRole("button", { name: "Start" }));
    await waitFor(() => expect(sent).toEqual([{ method: "POST", path: "/runs", body: { title: "Night exercise", scenario_id: "dome-unrest-en", volcano: "volcano1" } }]));
  });

  it("warns before the start when the copy cannot play an exercise", async () => {
    const st = status({ running: null });
    mount("/exercises", { runs: [], status: { ...st, standing_alarms: ["VT swarm: Volcano 1"], feed: { streams: 0, sent_to: null, error: "" }, sources: st.sources.map((x) => (x.id === "gas" ? { ...x, configured: false } : x)) } });
    expect(await screen.findByText(/No channels receive signals/)).toBeTruthy();
    expect(screen.getByText(/Not connected: gas/)).toBeTruthy();
    expect(screen.getByText(/VT swarm: Volcano 1\. While one stands/)).toBeTruthy();
  });

  it("shows those who take part the messages only", async () => {
    mount("/exercises/runs/ex_live", { denied: CONTROL, runs: [forTeam(live())] });
    expect(await screen.findByText("People felt earthquakes. What is happening?")).toBeTruthy();
    expect(screen.queryByText("Signs and news")).toBeNull();
    expect(screen.queryByText("Explosion")).toBeNull();
    expect(screen.queryByRole("button", { name: "End the exercise" })).toBeNull();
  });

  it("lets the controller begin a step early, judge a decision and send a message", async () => {
    const { sent } = mount("/exercises/runs/ex_live");
    fireEvent.click(await screen.findByRole("button", { name: "Actions for Explosion" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Begin now" }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ method: "POST", path: "/runs/ex_live/steps/boom", body: { action: "start" } }));
    fireEvent.click(screen.getByRole("button", { name: "Judge: The district gets an answer" }));
    fireEvent.change(await screen.findByLabelText("Who"), { target: { value: "Ana" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: "/runs/ex_live/expectations/answer", body: { status: "done", by: "Ana" } }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Send a message" }));
    fireEvent.change(await screen.findByLabelText("From"), { target: { value: "Mayor" } });
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "Shall we close the school?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: "/runs/ex_live/messages", body: { from: "Mayor", text: "Shall we close the school?" } }));
  });

  it("reports when each sign was noticed and how long each decision took", async () => {
    mount("/exercises/runs/ex_done", { denied: CONTROL });
    const signs = within(await screen.findByRole("table", { name: "Signs and news" }));
    expect(signs.getByRole("row", { name: /Swarm of deep earthquakes.*2 min.*6 min.*by ana@office.example/ })).toBeTruthy();
    expect(signs.getByRole("row", { name: /Explosion.*No alarm.*Not noticed/ })).toBeTruthy();
    const decisions = within(screen.getByRole("table", { name: "Decisions" }));
    expect(decisions.getByRole("row", { name: /raised to level 2.*39 min.*Waspada \(II\), by budi@office.example.*Late/ })).toBeTruthy();
    expect(decisions.getByRole("row", { name: /gets an answer.*Nobody called back.*Missed/ })).toBeTruthy();
    expect(screen.getByText("Agree who answers the district.")).toBeTruthy();
  });

  it("copies a scenario of the platform to change it", async () => {
    const { sent } = mount("/exercises/scenarios/new?copy=dome-unrest-en");
    expect(await screen.findByDisplayValue("Unrest that ends in an explosion (copy)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add a step" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Some fields need attention.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Untitled" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "POST", path: "/scenarios", body: { title: "Unrest that ends in an explosion (copy)", steps: scenario().steps } });
    expect(sent[0]!.body).not.toHaveProperty("version");
  });

  it("shows a scenario of the platform without a way to change it", async () => {
    mount("/exercises/scenarios/dome-unrest-en");
    expect(await screen.findByText(/comes with the platform/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.getByDisplayValue("Unrest that ends in an explosion").matches(":disabled")).toBe(true);
  });

  it("brings each message to whatever page is open, once", async () => {
    const first = mount("/elsewhere", { denied: CONTROL });
    await waitFor(() => expect(first.notify).toHaveBeenCalledWith({ type: "warning", header: "Message from District office", content: "People felt earthquakes. What is happening?" }));
    expect(first.notify).toHaveBeenCalledTimes(1);
    cleanup();
    const again = mount("/elsewhere", { denied: CONTROL });
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes("/runs/ex_live"))).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(again.notify).not.toHaveBeenCalled();
  });
});
