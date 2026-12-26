import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ShellContext, type ShellContextValue } from "@openkaldera/app-sdk";
import { forgetAppTokens, setToken } from "@openkaldera/sdk";
import { ageGroup, ConversationsPage } from "./ConversationsPage";
import { answerText, followUps } from "./chat/followUps";
import { mentionAt } from "./chat/Mentions";
import type { Segment } from "./live";
import { setPins } from "./pins";
import { assistantApi, OVERNIGHT } from "./test/fixtures";

const calls: { url: string; method: string; body: { text?: string; context?: unknown } | undefined }[] = [];
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
const site = (code: string, name: string) => ({ id: `s-${code}`, kind: "station", display_name: name, network_code: "XX", code, placement: { kind: "redacted" }, classification: "public", planned_only: false });
const NETWORK = {
  organization: { id: "o", display_name: "Observatory" },
  volcanoes: [{ id: "volcano1", display_name: "Volcano 1", gvp_number: "", country: "", type: "", placement: { kind: "redacted" }, classification: "public" }],
  sites: [site("ST01", "Summit"), site("ST02", "South flank")],
};
let denied = false;

beforeEach(() => {
  calls.length = 0;
  denied = false;
  setToken("test-token");
  forgetAppTokens();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? "GET";
      calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
      if (url === "/api/registry/v1/network") return json(NETWORK);
      if (denied && !url.includes("assistant")) return json({ detail: "forbidden" }, 403);
      if (url.startsWith("/api/events/v1/activity-levels")) return json({ current: { level: "waspada" } });
      if (url.startsWith("/api/events/v1/events?")) return json({ events: [], total: 23 });
      if (url === "/api/assistant/v1/conversations" && method === "POST") return json({ ...OVERNIGHT, id: "cv-new", turns: undefined }, 201);
      return assistantApi(url) ?? json({ detail: "not found" }, 404);
    }),
  );
});
afterEach(() => {
  cleanup();
  setPins("cv-views", []);
  vi.unstubAllGlobals();
});

const shell = { app: { id: "assistant", basePath: "/assistant" }, navigate: vi.fn(), notify: vi.fn() } as unknown as ShellContextValue;
function open(path: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShellContext.Provider value={shell}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/assistant" element={<ConversationsPage />} />
            <Route path="/assistant/c/:id" element={<ConversationsPage />} />
          </Routes>
        </MemoryRouter>
      </ShellContext.Provider>
    </QueryClientProvider>,
  );
}

describe("a new conversation", () => {
  it("shows the volcano's state, and a fact asks its question about that volcano", async () => {
    open("/assistant");
    const facts = await screen.findByRole("list", { name: "Volcano 1 now" });
    expect(await within(facts).findByText("Level II · Waspada")).toBeTruthy();
    fireEvent.click(await within(facts).findByRole("button", { name: /23 events in 24 hours/ }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith("/turns"))?.body).toMatchObject({ text: "What happened at Volcano 1 in the last 24 hours?", context: { app: "assistant", volcano: "volcano1" } }));
  });

  it("leaves out what the person may not read", async () => {
    denied = true;
    open("/assistant");
    expect(await screen.findByText("What would you like to know about Volcano 1?")).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.url.includes("activity-levels"))).toBe(true));
    expect(screen.queryByRole("list", { name: "Volcano 1 now" })).toBeNull();
  });

  it("names a station with @, by keyboard, without sending", async () => {
    open("/assistant");
    const box = (await screen.findByRole("textbox", { name: "Question" })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "RSAM at @sou", selectionStart: 12 } });
    expect((await screen.findByRole("option")).textContent).toBe("ST02South flank");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("RSAM at ST02 ");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(calls.some((c) => c.method === "POST" && c.url.includes("/api/assistant/"))).toBe(false);
  });
});

describe("an open conversation", () => {
  it("keeps a view beside the chat and gives it back", async () => {
    open("/assistant/c/cv-views");
    fireEvent.click(await screen.findByRole("button", { name: "Keep RSAM ST01 and event rate beside the chat" }));
    const board = screen.getByRole("region", { name: /Pinned/ });
    expect(within(board).getByRole("region", { name: "Chart: RSAM ST01 and event rate" })).toBeTruthy();
    expect(screen.getAllByRole("region", { name: "Chart: RSAM ST01 and event rate" })).toHaveLength(1);
    fireEvent.click(within(board).getByRole("button", { name: "Unpin RSAM ST01 and event rate" }));
    expect(screen.queryByRole("region", { name: /Pinned/ })).toBeNull();
  });

  it("asks a follow-up, and brings back the last question with the up arrow", async () => {
    open("/assistant/c/cv-overnight");
    const next = await screen.findByRole("list", { name: "Ask next" });
    const box = screen.getByRole("textbox", { name: "Question" }) as HTMLTextAreaElement;
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(box.value).toBe("What happened overnight?");
    fireEvent.click(within(next).getByRole("button", { name: "Show similar past events" }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith("/cv-overnight/turns"))?.body?.text).toBe("Show similar past events"));
    expect(box.value).toBe("What happened overnight?");
  });
});

describe("parts", () => {
  it("finds the mention at the caret only", () => {
    expect(mentionAt("RSAM at @ST0 now", 12)).toEqual({ from: 8, word: "ST0" });
    expect(mentionAt("RSAM at @ST0 now", 16)).toBeNull();
    expect(mentionAt("a@example.org", 13)).toBeNull();
  });

  it("suggests what fits the answer", () => {
    const block = (kind: string) => ({ kind: "block", block: { kind, id: kind } }) as unknown as Segment;
    expect(followUps([block("event_list")])).toEqual(["followMap", "followLog"]);
    expect(followUps([block("chart"), block("event_list"), block("map")])).toEqual(["followCompare", "followStations", "followLog"]);
    expect(followUps([block("draft")])).not.toContain("followLog");
    expect(followUps([])).toEqual([]);
  });

  it("copies an answer with numbered, linked sources", () => {
    const text = answerText([{ kind: "text", text: "RSAM rose [c1]. Quiet [c9].", live: false }], [{ handle: "c1", label: "RSAM", href: "/rsam?station=ST01" }], "Sources", "https://obs.example");
    expect(text).toBe("RSAM rose [1]. Quiet.\n\nSources:\n[1] RSAM: https://obs.example/rsam?station=ST01");
  });

  it("groups conversations by age", () => {
    const now = new Date(2026, 11, 26, 12).getTime();
    expect([new Date(2026, 11, 26, 1), new Date(2026, 11, 21), new Date(2026, 10, 1)].map((d) => ageGroup(d.toISOString(), now))).toEqual(["groupToday", "groupWeek", "groupOlder"]);
  });
});
