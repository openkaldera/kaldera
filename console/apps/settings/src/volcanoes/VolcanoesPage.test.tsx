import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ShellContext, type ShellContextValue } from "@openkaldera/app-sdk";
import { setLocale } from "@openkaldera/i18n";
import { setToken } from "@openkaldera/sdk";
import type { VolcanoDoc } from "../api/volcanoSettings";
import { broken, changed, GROUPS, SECTIONS } from "./sections";
import { VolcanoesPage } from "./VolcanoesPage";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const DOC = { display_name: "Volcano One", timezone: "UTC", stations: ["XX.A"], location: { summit: { lat: 1, lon: 2, elevation_m: 3000 }, radius_km: 20 }, noise: { enabled: false } } as VolcanoDoc;
let puts: { doc: VolcanoDoc }[];
let scopes: string[];
let client: QueryClient;

beforeEach(() => {
  setToken("test");
  setLocale("en");
  puts = [];
  scopes = ["v1"];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const u = new URL(input, "http://x");
      if (u.pathname === "/api/iam/v1/me/permissions")
        return json({ results: u.searchParams.getAll("resource").flatMap((resource) => u.searchParams.getAll("permission").map((permission) => ({ resource, permission, allowed: true }))) });
      if (u.pathname === "/api/events/v1/settings") return json({ scopes: scopes.map((scope) => ({ scope, version: 1, updated_by: "r@x", updated_at: "2026-12-01T00:00:00Z", note: "", doc: scopes.length > 1 ? { ...DOC, display_name: `Volcano ${scope}` } : DOC })) });
      if (u.pathname === "/api/events/v1/settings/v1" && init?.method === "PUT") {
        puts.push(JSON.parse(String(init.body)));
        return json({ scope: "v1", version: 2, updated_by: "r@x", updated_at: "2026-12-02T00:00:00Z", note: "", doc: puts[0]!.doc });
      }
      return json({ detail: "not found" }, 404);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount(path = "/settings/volcanoes") {
  const shell = { app: { id: "settings", basePath: "/settings" }, user: { subject: "r@x", principal: "user:r@x" }, navigate: vi.fn(), notify: vi.fn() } as unknown as ShellContextValue;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ShellContext.Provider value={shell}>
        <MemoryRouter initialEntries={[path]}>
          <VolcanoesPage />
        </MemoryRouter>
      </ShellContext.Provider>
    </QueryClientProvider>,
  );
  return within(await screen.findByRole("navigation", { name: "Topics" }));
}

describe("volcano settings topics", () => {
  it("lists every topic once and gives each field one owner", () => {
    expect(GROUPS.flatMap((g) => g.items).sort()).toEqual(Object.keys(SECTIONS).sort());
    const owns = Object.values(SECTIONS).flatMap((s) => [...s.owns] as string[]);
    expect(new Set(owns).size).toBe(owns.length);
    expect(broken("velocity", ["location.vp_vs"])).toBe(true);
    expect(broken("place", ["location.vp_vs"])).toBe(false);
    expect(changed("picks", { location: { radius_km: 1 } } as VolcanoDoc, { location: { radius_km: 2 } } as VolcanoDoc)).toBe(false);
  });

  it("shows one topic at a time and saves edits from several together", async () => {
    const topics = await mount();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Volcano Two" } });
    expect(topics.getByRole("button", { name: /^Name and stations/ }).textContent).toContain("Changed");
    expect(topics.getByRole("button", { name: /^Velocity changes/ }).textContent).toContain("Off");
    fireEvent.click(topics.getByRole("button", { name: "Velocity model" }));
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    fireEvent.change(screen.getByDisplayValue("20"), { target: { value: "30" } });
    fireEvent.click(topics.getByRole("button", { name: /^Name and stations/ }));
    expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Volcano Two");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]!.doc).toMatchObject({ display_name: "Volcano Two", location: { radius_km: 30 } });
  });

  it("always shows the save bar, and asks before unsaved edits are lost to another volcano", async () => {
    scopes = ["v1", "v2"];
    await mount();
    const name = () => screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    const other = () => within(screen.getByRole("navigation", { name: "Volcanoes" })).getByRole("button", { name: "Volcano v2" });
    expect(screen.getByText("All changes saved")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.getAttribute("aria-disabled") === "true" || (save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(name(), { target: { value: "Edited" } });
    expect(screen.queryByText("All changes saved")).toBeNull();
    fireEvent.click(other());
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Keep editing" }));
    expect(name().value).toBe("Edited");
    fireEvent.click(other());
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(name().value).toBe("Volcano v2"));
    expect(screen.getByText("All changes saved")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("navigation", { name: "Volcanoes" })).getByRole("button", { name: "Volcano v1" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(name().value).toBe("Volcano v1");
  });

  it("keeps a hazard map being drawn when its volcano's settings are removed", async () => {
    scopes = ["v1", "v2"];
    await mount("/settings/volcanoes?section=hazards");
    fireEvent.change(await screen.findByLabelText("Map name"), { target: { value: "Drawn" } });
    scopes = ["v2"];
    await act(() => client.refetchQueries());
    expect(await screen.findByText(/settings of v1 were removed/)).toBeTruthy();
    expect((screen.getByLabelText("Map name") as HTMLInputElement).value).toBe("Drawn");
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Volcano One" })).toBeTruthy());
    expect(screen.queryByText(/settings of v1 were removed/)).toBeNull();
  });

  it("opens the topic in the address, and the first one for an unknown topic", async () => {
    let topics = await mount("/settings/volcanoes?section=noise");
    expect(topics.getByRole("button", { current: true }).textContent).toContain("Velocity changes");
    cleanup();
    topics = await mount("/settings/volcanoes?section=toString");
    expect(topics.getByRole("button", { current: true }).textContent).toContain("Name and stations");
  });
});
