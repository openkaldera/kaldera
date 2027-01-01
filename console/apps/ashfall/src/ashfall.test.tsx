import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ShellContext, type ShellContextValue } from "@openkaldera/app-sdk";
import { setLocale } from "@openkaldera/i18n";
import { chanceClass, chanceText, readPlaces, typedNumber } from "@openkaldera/registry";
import { setToken } from "@openkaldera/sdk";
import { AshfallPage } from "./AshfallPage";
import { areaFrom, draftFromHeight, EMPTY, firstSlot, gridPoint, HEIGHT, HOUR, reachesEdge, readDraft, valueAt } from "./model";
import { loadText } from "./texts";
import { ashfallApi, run, scenario, volcano, type AshfallOptions } from "./test/fixtures";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
type Sent = { method: string; path: string; body: Record<string, unknown> };

function mount(at = "", { denied = [], ...o }: AshfallOptions & { denied?: string[] } = {}, me = "budi@office.example") {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const u = new URL(input, "http://x");
    if (u.pathname === "/api/iam/v1/me/permissions")
      return json({ results: u.searchParams.getAll("resource").flatMap((resource) => u.searchParams.getAll("permission").map((permission) => ({ resource, permission, allowed: !denied.includes(permission) }))) });
    if (init?.method && init.method !== "GET") sent.push({ method: init.method, path: u.pathname.replace("/api/ashfall/v1", ""), body: JSON.parse(String(init.body ?? "{}")) });
    return ashfallApi(input, init, o) ?? json({ detail: "not found" }, 404);
  }));
  const shell = { app: { id: "ashfall", basePath: "/ashfall" }, user: { subject: me, principal: `user:${me}` }, navigate: vi.fn(), notify: vi.fn() } as unknown as ShellContextValue;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShellContext.Provider value={shell}>
        <MemoryRouter initialEntries={[`/ashfall?volcano=volcano1${at}`]}><AshfallPage /></MemoryRouter>
      </ShellContext.Provider>
    </QueryClientProvider>,
  );
  return sent;
}

beforeEach(() => { setLocale("en"); setToken("test"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("the numbers", () => {
  it("never shows certainty a few dozen variations cannot give", () => {
    expect([0, 4, 5, 63, 96, 100].map(chanceText)).toEqual(["<5%", "<5%", "5%", "63%", ">95%", ">95%"]);
    expect([4, 5, 20, 79, 100].map(chanceClass)).toEqual([-1, 0, 1, 3, 4]);
  });
  it("writes a tiny load in the reader's language", () => {
    expect(loadText(0.02)).toBe("<0.1");
    setLocale("id");
    expect(loadText(0.02)).toBe("<0,1");
  });
  it("cuts the area where the value crosses, and joins whole squares in a row", () => {
    expect(areaFrom(Array(9).fill(9), 3, 5)).toEqual([[[0, 0], [2, 0], [2, 1], [0, 1]], [[0, 1], [2, 1], [2, 2], [0, 2]]]);
    expect(areaFrom([0, 10, 0, 10], 2, 5)).toEqual([[[0.5, 0], [1, 0], [1, 1], [0.5, 1]]]);
    expect(areaFrom([0, 0, 0, 0], 2, 5)).toEqual([]);
  });
  it("knows when the ash goes on beyond the grid", () => {
    expect(reachesEdge([0, 0, 0, 0, 90, 0, 0, 0, 0], 3, 5)).toBe(false);
    expect(reachesEdge([0, 0, 0, 0, 90, 5, 0, 0, 0], 3, 5)).toBe(true);
    expect(reachesEdge([0, 0, 0, 0, 90, 4, 0, 0, 0], 3, 5)).toBe(false);
  });
  it("puts the grid around the summit, south-west first, and reads it back", () => {
    const vent = { lat: -7.5, lon: 100 };
    const grid = { half_km: 80, side: 3 };
    expect(gridPoint(vent, grid, 1, 1)).toEqual(vent);
    const sw = gridPoint(vent, grid, 0, 0);
    expect(sw.lat).toBeLessThan(vent.lat);
    expect(sw.lon).toBeLessThan(vent.lon);
    const values = [0, 0, 0, 0, 50, 100, 0, 0, 0];
    expect(valueAt(values, vent, grid, vent)).toBeCloseTo(50);
    expect(valueAt(values, vent, grid, gridPoint(vent, grid, 1.5, 1))).toBeCloseTo(75);
    expect(valueAt(values, vent, grid, { lat: vent.lat, lon: 103 })).toBeNull();
  });
  it("opens the outlook on the slot of now, or the last one when all have passed", () => {
    const at = (h: number) => ({ start: new Date(h * HOUR).toISOString(), window_h: 6 });
    expect(firstSlot([at(12), at(0), at(6)], 7 * HOUR)).toBe(at(6).start);
    expect(firstSlot([at(0)], 99 * HOUR)).toBe(at(0).start);
    expect(firstSlot([], 0)).toBeNull();
  });
});

describe("eruption values", () => {
  it("refuses a number that may mean nine or nine thousand", () => {
    expect(["9000", "1,5", "0.125", "9,000", "9.000", "x", ""].map(typedNumber)).toEqual([9000, 1.5, 0.125, null, null, null, null]);
  });
  it("says what is wrong with each value, and sends a mass in kilograms", () => {
    const d = { ...EMPTY, colLo: "9000", colHi: "13000" };
    expect(readDraft(d, 2900).eruption).toEqual({ column_m: [9000, 13000], duration_h: [1, 3], mass_kg: null, grain: { median_phi: 1, sigma_phi: 2 } });
    expect(readDraft({ ...d, massKnown: true, massLo: "2", massHi: "5" }, 2900).eruption?.mass_kg).toEqual([2e9, 5e9]);
    expect(readDraft({ ...d, colLo: "3000", durLo: "4", massKnown: true, sigma: "9" }, 2900).problems).toEqual({ column: "low", duration: "order", mass: "number", sigma: "range" });
  });
  it("takes an observed height above the summit a fifth either way", () => {
    expect(draftFromHeight(5000, 2900)).toMatchObject({ colLo: "6900", colHi: "8900" });
    expect(draftFromHeight(100, 2900)).toMatchObject({ colLo: "3100", colHi: "3100" });
  });
});

describe("a list of places", () => {
  const old = [{ id: "v1", name: "Village 1", lat: 0, lon: 0, elevation_m: null }];
  it("keeps the id of a known name, gives new ones, and names the lines it cannot read", () => {
    const got = readPlaces([["Nama", "Lintang", "Bujur"], ["village 1", "-7,571", "100,453"], ["Désa Baru", "-7.5", "100"], ["Désa Baru", "-7.6", "100"], ["", "1", "2"], ["X", "99", "2"]], old, HEIGHT)!;
    expect(got.places.map((p) => [p.id, p.lat])).toEqual([["v1", -7.571], ["desa-baru", -7.5], ["desa-baru-2", -7.6]]);
    expect(got.bad).toEqual([5, 6]);
  });
  it("needs the columns' names", () => expect(readPlaces([["a", "b"], ["1", "2"]], [], HEIGHT)).toBeNull());
});

describe("the page", () => {
  it("shows each place's chance by time, the map and what the forecast rests on", async () => {
    mount();
    expect(await screen.findByRole("group", { name: /Chance of ash ≥ 1 kg\/m² around Volcano 1/ })).toBeTruthy();
    expect(screen.getByText("Guidance, not a warning")).toBeTruthy();
    expect(screen.getAllByText(/Not yet validated for this volcano/).length).toBe(2);
    expect(screen.getByText(/wind fetched .* when made, simulated/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Eruption between/ })).toHaveLength(12);
    const places = screen.getByRole("table", { name: "Places" });
    expect(within(places).getAllByRole("row")).toHaveLength(10);
    fireEvent.click(screen.getAllByRole("radio", { name: "≥ 10 kg/m²" })[0]!);
    expect(screen.getByRole("group", { name: /Chance of ash ≥ 10 kg\/m²/ })).toBeTruthy();
  });
  it("says the results are the last ones when the daily forecast is off", async () => {
    const { settings } = volcano();
    mount("", { volcano: { settings: { ...settings, outlook: { ...settings.outlook, enabled: false } } } });
    await screen.findByText("The daily forecast is off");
    screen.getAllByText("Chance of ash by place, if it erupts");
  });
  it("sends the person to the scenarios when none is approved", async () => {
    mount("", { outlook: false, scenarios: [scenario(0, { state: "draft" })] });
    fireEvent.click(await screen.findByRole("button", { name: "Open scenarios" }));
    expect(await screen.findByRole("button", { name: "Approve" })).toBeTruthy();
  });
  it("fills the form with the observed height and starts a forecast", async () => {
    const sent = mount("&new=1&height=5000");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/comes from the last observation/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Start forecast" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "POST", path: "/runs", body: { volcano: "volcano1", eruption: { column_m: [6900, 8900], mass_kg: null }, confirm_old_wind: false } });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("starts on an old wind only after a person confirms it", async () => {
    const sent = mount("&new=1&height=5000", { volcano: { wind: { ...volcano().wind, state: "stale" } } });
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Start forecast" }));
    expect(within(dialog).getByText(/Confirm it, or wait/)).toBeTruthy();
    expect(sent).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Use the old wind/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Start forecast" }));
    await waitFor(() => expect(sent[0]?.body.confirm_old_wind).toBe(true));
  });
  it("marks a result made with an old wind, and says why one failed", async () => {
    const r = run(1, Date.now(), 265, { id: "ar_old", kind: "eruption", wind: { ...volcano().wind, state: "stale" } });
    mount("&tab=eruptions", { runs: [r] });
    expect(await screen.findByText("Made with an old wind forecast")).toBeTruthy();
    cleanup();
    mount("&tab=eruptions", { runs: [{ ...r, status: "failed", error: "the model stopped", places: [] }] });
    expect(await screen.findByText("the model stopped")).toBeTruthy();
  });
  it("lets nobody approve their own change", async () => {
    const draft = scenario(0, { state: "draft", version: 3, approved_at: null });
    const sent = mount("&tab=scenarios", { scenarios: [draft] }, "ana@office.example");
    fireEvent.click(await screen.findByRole("button", { name: /^Approve/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    cleanup();
    const other = mount("&tab=scenarios", { scenarios: [draft] });
    fireEvent.click(await screen.findByRole("button", { name: /^Approve/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(other).toEqual([{ method: "POST", path: "/scenarios/as_small/approve", body: { version: 3 } }]));
    expect(sent).toHaveLength(0);
  });
  it("saves the settings with the version they were read at", async () => {
    const sent = mount("&tab=settings");
    const levels = await screen.findByLabelText("Load levels, kg/m²");
    fireEvent.change(levels, { target: { value: "10; 1" } });
    expect(screen.getByRole("button", { name: "Save settings" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(levels, { target: { value: "0,5; 5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(sent[0]).toMatchObject({ path: "/volcanoes/volcano1/settings", body: { version: 1, settings: { levels: [0.5, 5], half_km: 80 } } }));
  });
  it("offers only what the person may do", async () => {
    mount("&tab=scenarios", { denied: ["ashfall.runs.create", "ashfall.scenarios.update", "ashfall.scenarios.approve"] });
    expect(await screen.findByText("Medium")).toBeTruthy();
    for (const name of ["Forecast an eruption", "New scenario", "Edit", "Approve", "Archive"]) expect(screen.queryByRole("button", { name })).toBeNull();
    cleanup();
    mount("", { denied: ["ashfall.runs.read"] });
    expect(await screen.findByText("You cannot see ash fall forecasts")).toBeTruthy();
  });
});
