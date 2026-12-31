import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ShellContext, type ShellContextValue } from "@openkaldera/app-sdk";
import { setLocale } from "@openkaldera/i18n";
import { setToken } from "@openkaldera/sdk";
import demo from "../../../src/test/fixtures/demo.json";
import type { Forecast, Level } from "./api";
import { compass, flightLevel, HOUR, rainAfter, speedClass, windAt } from "./model";
import { hours, weatherApi } from "./test/fixtures";
import { WeatherPage } from "./WeatherPage";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

function mount({ allowed = true, over = {}, configured = true }: { allowed?: boolean; over?: Partial<Forecast>; configured?: boolean } = {}) {
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const u = new URL(input, "http://x");
    if (u.pathname === "/api/iam/v1/me/permissions")
      return json({ results: u.searchParams.getAll("resource").flatMap((resource) => u.searchParams.getAll("permission").map((permission) => ({ resource, permission, allowed }))) });
    if (u.pathname === "/api/registry/v1/network") return json((demo as Record<string, unknown>)["/api/registry/v1/network"]);
    return weatherApi(input, over, configured) ?? json({ detail: "not found" }, 404);
  }));
  const shell = { app: { id: "weather", basePath: "/weather" }, user: { subject: "a@example.org", principal: "user:a@example.org" }, navigate: vi.fn(), notify: vi.fn() } as unknown as ShellContextValue;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShellContext.Provider value={shell}>
        <MemoryRouter initialEntries={["/weather?volcano=volcano1"]}><WeatherPage /></MemoryRouter>
      </ShellContext.Provider>
    </QueryClientProvider>,
  );
}

beforeEach(() => { setLocale("en"); setToken("test"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const level = (height_m: number, speed_ms: number, direction_deg: number): Level => ({ pressure_hpa: 1, height_m, speed_ms, direction_deg, temperature_c: null });

describe("wind", () => {
  it("blows to the opposite of where it comes from, and is averaged as a vector", () => {
    expect(windAt([level(1000, 10, 90)], 500)).toEqual({ speed: 10, toward: 270 });
    const north = windAt([level(0, 10, 350), level(1000, 10, 10)], 500)!;
    expect(north.toward).toBeCloseTo(180);
    expect(north.speed).toBeCloseTo(9.85, 2);
    expect(windAt([level(1000, 10, 90)], 1001)).toBeNull();
    expect(windAt([], 10)).toBeNull();
  });
  it("names directions, speeds and flight levels", () => {
    expect([0, 44, 90, 337, 338, 360].map(compass)).toEqual(["n", "ne", "e", "nw", "n", "n"]);
    expect([0, 4.9, 5, 29, 80].map(speedClass)).toEqual([0, 0, 1, 3, 4]);
    expect([110, 3048, 12192, 31000].map(flightLevel)).toEqual(["FL000", "FL100", "FL400", null]);
  });
  it("sums rain only when the forecast reaches that far", () => {
    const from = Date.UTC(2026, 0, 1);
    expect(rainAfter(hours(from, 25), from, 24 * HOUR)).toBe(14);
    expect(rainAfter(hours(from, 10), from, 24 * HOUR)).toBeNull();
  });
});

describe("the page", () => {
  it("shows the wind now, and the levels of the time chosen with the keyboard", async () => {
    mount();
    const grid = await screen.findByRole("slider", { name: /Wind by height over Volcano 1/ });
    expect(screen.getByText("Wind at the summit, now")).toBeTruthy();
    expect(screen.getByText("toward W")).toBeTruthy();
    expect(screen.getByText("Simulated weather, for demonstration only")).toBeTruthy();
    const before = screen.getByRole("heading", { name: /^Wind at / }).textContent;
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(screen.getByRole("heading", { name: /^Wind at / }).textContent).not.toBe(before);
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(16);
  });
  it("says when the forecast is old and why the last fetch failed", async () => {
    mount({ over: { state: "stale", problem: "the source answered 503", source: "online", attribution: "Credit", attribution_url: "https://example.org/" } });
    expect(await screen.findByText("This forecast is old")).toBeTruthy();
    expect(screen.getByText(/the source answered 503/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Credit" }).getAttribute("href")).toBe("https://example.org/");
  });
  it("says when no source is set, when nothing was fetched and when the person may not see it", async () => {
    mount({ configured: false });
    expect(await screen.findByText("No weather source is set")).toBeTruthy();
    cleanup();
    mount({ over: { state: "none", fetched_at: null, problem: "the source cannot be reached" } });
    expect(await screen.findByText(/the source cannot be reached/)).toBeTruthy();
    cleanup();
    mount({ allowed: false });
    expect(await screen.findByText("You cannot see the weather")).toBeTruthy();
  });
});
