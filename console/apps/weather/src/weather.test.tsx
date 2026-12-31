import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ShellContext, type ShellContextValue } from "@openkaldera/app-sdk";
import { setLocale } from "@openkaldera/i18n";
import { setToken } from "@openkaldera/sdk";
import demo from "../../../src/test/fixtures/demo.json";
import type { Forecast, Level } from "./api";
import { compass, flightLevel, HOUR, rainAfter, speedClass, windAt } from "./model";
import { axisTicks, compare, forecastAir, measuredAir, rainBins, turnBetween } from "./measured";
import { hours, readings, station, weatherApi } from "./test/fixtures";
import { WeatherPage } from "./WeatherPage";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

function mount({ allowed = true, over = {}, configured = true, query = "", without = "" }: { allowed?: boolean; over?: Partial<Forecast>; configured?: boolean; query?: string; without?: string } = {}) {
  const writes: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const u = new URL(input, "http://x");
    if (u.pathname === "/api/iam/v1/me/permissions")
      return json({ results: u.searchParams.getAll("resource").flatMap((resource) => u.searchParams.getAll("permission").map((permission) => ({ resource, permission, allowed: allowed && permission !== without }))) });
    if (init?.method && init.method !== "GET") {
      writes.push({ method: init.method, path: u.pathname, body: init.body ? JSON.parse(String(init.body)) : null });
      return init.method === "DELETE" ? new Response(null, { status: 204 }) : json(station({ id: "ws-new", display_name: "Ridge" }), 201);
    }
    if (u.pathname === "/api/registry/v1/network") return json((demo as Record<string, unknown>)["/api/registry/v1/network"]);
    return weatherApi(input, over, configured) ?? json({ detail: "not found" }, 404);
  }));
  const shell = { app: { id: "weather", basePath: "/weather" }, user: { subject: "a@example.org", principal: "user:a@example.org" }, navigate: vi.fn(), notify: vi.fn() } as unknown as ShellContextValue;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShellContext.Provider value={shell}>
        <MemoryRouter initialEntries={[`/weather?volcano=volcano1${query}`]}><WeatherPage /></MemoryRouter>
      </ShellContext.Provider>
    </QueryClientProvider>,
  );
  return writes;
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

describe("measured against forecast", () => {
  const at = Date.UTC(2026, 0, 2);
  it("reads the forecast at the station's height", () => {
    const h = { ...hours(at, 1)[0]!, levels: [level(1000, 10, 90), level(2000, 20, 90)] };
    expect(forecastAir(h, 1500, 2500)).toEqual({ speed: 15, toward: 270, temperature: 20.5 });
    expect(forecastAir(h, null, 2500)).toEqual({ speed: 3, toward: 280, temperature: 14 });
  });
  it("needs two thirds of an hour of readings", () => {
    expect(measuredAir(readings(at, at + HOUR), at + HOUR / 2)).toEqual({ speed: 4, toward: expect.closeTo(270), temperature: 18.5 });
    expect(measuredAir(readings(at, at + HOUR / 2), at + HOUR / 2).speed).toBeNull();
  });
  it("puts a forecast hour's rain in the hour before it", () => {
    const wet = hours(at + HOUR, 1).map((h) => ({ ...h, rain_mm: 2 }));
    expect(rainBins(readings(at, at + HOUR).map((r) => ({ ...r, rain_mm: 0.5 })), wet, at, at + 2 * HOUR, 1)).toEqual([{ from: at, measured: 3, forecast: 2 }, { from: at + HOUR, measured: null, forecast: null }]);
  });
  it("compares only the hours that have both", () => {
    const c = compare(readings(at, at + 12 * HOUR), hours(at, 24), null, null);
    expect(c.speed).toEqual({ measured: 4, forecast: 3, hours: 11 });
    expect(c.temperature).toEqual({ measured: 18.5, forecast: 14, hours: 11 });
    expect(c.rain!.hours).toBe(12);
    expect(c.rain!.measured).toBeCloseTo(9.6);
    expect(turnBetween(c.toward!.measured, c.toward!.forecast)).toBeCloseTo(10);
    expect(compare([], hours(at, 24), null, null)).toEqual({ speed: null, toward: null, temperature: null, rain: null });
  });
  it("turns the short way and chooses round axis values", () => {
    expect([turnBetween(350, 10), turnBetween(10, 350)]).toEqual([20, -20]);
    expect(axisTicks(0, 7.5)).toEqual([0, 5, 10]);
    expect(axisTicks(100, 100).length).toBeGreaterThan(1);
  });
});

describe("the measured tab", () => {
  it("lists the stations, draws the chosen one and says what is wrong with it", async () => {
    mount({ query: "&tab=measured" });
    const list = await screen.findByRole("table", { name: "Weather stations" });
    expect(within(list).getAllByRole("row")).toHaveLength(3);
    expect(within(list).getByText(/^Late: /)).toBeTruthy();
    expect(await screen.findByRole("img", { name: "Measured and forecast wind speed at Post Bravo" })).toBeTruthy();
    expect(await screen.findByRole("table", { name: "Forecast against measured" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Humidity" }));
    expect(screen.getByRole("img", { name: "Humidity at Post Bravo" })).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "Summit east" }));
    expect(await screen.findByText(/which is not one for rain/)).toBeTruthy();
    expect(await screen.findByRole("img", { name: "Measured and forecast wind speed at Summit east" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Humidity at/ })).toBeNull();
  });
  it("adds a station with the channels it names", async () => {
    const writes = mount({ query: "&tab=measured" });
    fireEvent.click(await screen.findByRole("button", { name: "Add station" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Name at least one channel.")).toBeTruthy();
    expect(writes).toEqual([]);
    const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
    fill("Station", " Ridge ");
    fill("Telemetry station", "WX03");
    fill("Latitude", "-7.5");
    fill("Longitude", "100.4");
    fill("Rain", "rain-total");
    fireEvent.click(screen.getByRole("switch", { name: "The rain channel is a running total" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({ method: "POST", path: "/api/weather/v1/stations", body: { display_name: "Ridge", volcano: "volcano1", station: "WX03", site_id: null, lat: -7.5, lon: 100.4, elevation_m: null, channels: { rain: "rain-total" }, rain_total: true, active: true } });
  });
  it("only reads for those who may not change stations", async () => {
    mount({ query: "&tab=measured", without: "weather.stations.update" });
    await screen.findByRole("table", { name: "Weather stations" });
    expect(screen.queryByRole("button", { name: "Add station" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit Post Bravo" })).toBeNull();
  });
});
