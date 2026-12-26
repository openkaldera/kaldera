import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLocale } from "@openkaldera/i18n";
import { setToken } from "@openkaldera/sdk";
import demo from "../../../src/test/fixtures/demo.json";
import { answers } from "./test/fixtures";
import { Volcanoes } from "./Volcanoes";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
type V = { level?: string | null; since?: string; erupting?: boolean; fail?: number };

function mount(volcanoes: Record<string, V>, recordFails = 0) {
  const network = (demo as unknown as Record<string, { volcanoes: object[] }>)["/api/registry/v1/network"]!;
  const erupting = answers("erupting", Date.now())["/api/events/v1/eruptions"];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const u = new URL(input, "http://x");
      const v = volcanoes[u.searchParams.get("volcano") ?? ""];
      if (u.pathname === "/api/registry/v1/network") return json({ ...network, volcanoes: Object.keys(volcanoes).map((id) => ({ ...network.volcanoes[0], id, display_name: id })) });
      if (u.pathname === "/api/events/v1/activity-levels") return v?.fail ? json({}, v.fail) : json({ current: v?.level ? { level: v.level, since: v.since ?? "2020-03-01T00:00:00Z" } : null, history: [] });
      if (u.pathname === "/api/events/v1/eruptions") return recordFails ? json({}, recordFails) : json(v?.erupting ? erupting : { current: null, eruptions: [], proposals: [] });
      return json({ volcanoes: [] });
    }),
  );
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}>
      <MemoryRouter>
        <Volcanoes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const titles = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

beforeEach(() => {
  setToken("test");
  setLocale("en");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("puts the highest level first and counts the calm ones, however long the list", async () => {
  mount({ a: { level: "normal" }, b: { level: "normal" }, c: { level: "waspada" }, d: { level: "normal" }, e: { level: "normal" }, f: { level: "siaga" }, g: { level: "normal" }, h: { level: "awas" } });
  expect(await screen.findByText("5 volcanoes at Level I Normal", undefined, { timeout: 5000 })).toBeTruthy();
  expect(titles()).toEqual(["h, Level IV Awas", "f, Level III Siaga", "c, Level II Waspada"]);
});

it("says nothing of an eruption at Siaga when none is declared, and names the year of an old level", async () => {
  const { container } = mount({ a: { level: "siaga" } });
  await screen.findByText("a, Level III Siaga", undefined, { timeout: 5000 });
  expect(screen.getByText(/^Since 1 Mar 2020 /)).toBeTruthy();
  expect(container.textContent).not.toMatch(/erupti/i);
});

it("tells a declared eruption as a record", async () => {
  mount({ a: { level: "siaga", erupting: true } });
  expect(await screen.findByText(/Eruption declared, began .*, not ended\.$/, undefined, { timeout: 5000 })).toBeTruthy();
});

it("never counts a level it could not read as normal", async () => {
  mount({ a: { level: "normal" }, b: { level: "normal" }, c: { level: "normal" }, d: { level: "normal" }, e: { fail: 500 }, f: { level: null } });
  expect(await screen.findByText("The alert level cannot be read now.", undefined, { timeout: 5000 })).toBeTruthy();
  expect(screen.getByText("4 volcanoes at Level I Normal")).toBeTruthy();
  expect(screen.getByText("1 volcano with no level set")).toBeTruthy();
});

it("is not there for someone who may read neither", async () => {
  const { container } = mount({ a: { fail: 403 } }, 403);
  await vi.waitFor(() => expect(container.textContent).toBe(""), { timeout: 5000 });
});
