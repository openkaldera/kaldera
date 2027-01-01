import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ShellContext, type ShellContextValue } from "@openkaldera/app-sdk";
import { setLocale } from "@openkaldera/i18n";
import { setToken } from "@openkaldera/sdk";
import { across, changeLimit, chanceAt, chances, circle, draftOf, EMPTY, fromLocal, heights, outdated, readDraft, runArea, toLocal } from "./model";
import { TerrainPage } from "./TerrainPage";
import { growth, pack, run, scenario, SURVEYS, terrainApi, volcano, type TerrainOptions } from "./test/fixtures";
import { volumeText, withError } from "./texts";
import { terrainMessages, type TT } from "./messages";
import { format } from "@openkaldera/i18n";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
type Sent = { method: string; path: string; body: Record<string, unknown> };
const RIVERS = { rivers: [{ id: "west-river", display_name: "West River" }] };

function mount(at = "", { denied = [], ...o }: TerrainOptions & { denied?: string[] } = {}, me = "budi@office.example") {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const u = new URL(input, "http://x");
    if (u.pathname === "/api/iam/v1/me/permissions")
      return json({ results: u.searchParams.getAll("resource").flatMap((resource) => u.searchParams.getAll("permission").map((permission) => ({ resource, permission, allowed: !denied.includes(permission) }))) });
    if (u.pathname === "/api/lahar/v1/rivers") return json(RIVERS);
    if (init?.method && init.method !== "GET") sent.push({ method: init.method, path: `${u.pathname.replace("/api/terrain/v1", "")}${u.search}`, body: typeof init.body === "string" ? JSON.parse(init.body) : {} });
    return terrainApi(input, init, o) ?? json({ detail: "not found" }, 404);
  }));
  const shell = { app: { id: "terrain", basePath: "/terrain" }, user: { subject: me, principal: `user:${me}` }, navigate: vi.fn(), notify: vi.fn() } as unknown as ShellContextValue;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShellContext.Provider value={shell}><MemoryRouter initialEntries={[`/terrain?volcano=volcano1${at}`]}><TerrainPage /></MemoryRouter></ShellContext.Provider>
    </QueryClientProvider>,
  );
  return sent;
}

beforeEach(() => { setLocale("en"); setToken("test"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const t = ((k: keyof typeof terrainMessages.en, v?: Record<string, string | number>) => format(terrainMessages, k, v)) as TT;

describe("the numbers", () => {
  const c = { lat: -7.5, lon: 100 };
  it("goes to metres and back", () => {
    const [e, n] = toLocal(c, fromLocal(c, 1200, -800));
    expect(e).toBeCloseTo(1200, 3);
    expect(n).toBeCloseTo(-800, 3);
  });
  it("reads the chance at a point, and nothing beyond the map", () => {
    const m = { e0_m: -100, n0_m: -100, step_m: 100, cols: 3, rows: 3, flow: btoa(String.fromCharCode(0, 0, 0, 0, 0, 40, 0, 0, 0)), surge: null };
    expect(chanceAt(m, chances(m.flow), c, fromLocal(c, 90, 10))).toBe(40);
    expect(chanceAt(m, chances(m.flow), c, fromLocal(c, 300, 0))).toBe(0);
    const a = runArea(m, c);
    expect(toLocal(c, { lon: a.east, lat: a.north })[0]).toBeCloseTo(150, 3);
  });
  it("unpacks heights and keeps what is unknown", () => {
    const v = heights({ values: pack([null, 10, 20], 10, 20), low: 10, high: 20 });
    expect([Number.isNaN(v[0]!), v[1], v[2]]).toEqual([true, 10, 20]);
    expect(changeLimit(Float32Array.from([NaN, -3, 2]))).toBe(3);
    expect(changeLimit(Float32Array.from([0.1]))).toBe(0.5);
  });
  it("draws a circle and a line across it", () => {
    const ring = circle(c, 100);
    const [x, y] = toLocal(c, { lon: ring[6]![0], lat: ring[6]![1] });
    expect(Math.hypot(x, y)).toBeCloseTo(100, 0);
    const [a, b] = across(ring, "we");
    expect(a[1]).toBeCloseTo(b[1]);
    expect(toLocal(c, { lon: b[0], lat: b[1] })[0]).toBeCloseTo(166.7, 0);
  });
  it("rounds a volume to the size of its error", () => {
    expect(withError(t, 842_310, 4200)).toBe("0.842 ± 0.005 million m³");
    expect(withError(t, 8423, 420)).toBe("8,400 ± 500 m³");
    expect(volumeText(t, 9000)).toBe("9,000 m³");
  });
});

describe("a scenario's values", () => {
  it("reads back what it wrote", () => {
    const { flow } = run();
    expect(readDraft(draftOf(flow)).flow).toEqual(flow);
  });
  it("says what is missing", () => {
    expect(readDraft(EMPTY).problems).toEqual({ volume: "number", azimuth: "number" });
    expect(readDraft({ ...EMPTY, kind: "lahar", from: "river", volLo: "2", volHi: "1" }).problems).toEqual({ volume: "order", river: "required" });
  });
  it("gives a lahar no ash cloud", () => {
    expect(readDraft({ ...EMPTY, kind: "lahar", volLo: "1", volHi: "1", azimuth: "0", cloud: true }).flow?.surge).toBeNull();
  });
  it("is outdated once the settings or the map change", () => {
    const sum = run().summary!;
    expect(outdated(volcano(), sum)).toBe(false);
    expect(outdated(volcano({ settings_version: 4 }), sum)).toBe(false);
    expect(outdated(volcano({ flow_settings: "b2" }), sum)).toBe(true);
    expect(outdated(volcano({ ground_map: "sv_other" }), sum)).toBe(true);
    expect(outdated(volcano({ ground_map: null }), { ...sum, ground: { ...sum.ground, source: "tiles" } })).toBe(false);
  });
});

describe("flow paths", () => {
  it("lists valleys and places with their chance, and says it is no warning", async () => {
    mount();
    const places = await screen.findByRole("region", { name: "Places" });
    expect(within(places).getAllByRole("rowheader").map((x) => x.firstChild?.textContent)).toEqual(["Village 6", "Village 1", "South City"]);
    expect(within(places).getByText("Off the map")).toBeTruthy();
    expect(screen.getByText("Guidance, not a warning")).toBeTruthy();
    expect(within(places).getByText("1–6 min")).toBeTruthy();
  });
  it("sends a new scenario once it is complete", async () => {
    const sent = mount();
    fireEvent.click(await screen.findByRole("button", { name: "New scenario" }));
    const d = await screen.findByRole("dialog");
    fireEvent.click(within(d).getByRole("button", { name: "Save draft" }));
    expect(sent).toEqual([]);
    fireEvent.change(within(d).getByLabelText("Name"), { target: { value: "Small collapse" } });
    fireEvent.change(within(d).getByLabelText("Volume, million m³: Lowest"), { target: { value: "0.5" } });
    fireEvent.change(within(d).getByLabelText("Volume, million m³: Highest"), { target: { value: "2" } });
    fireEvent.change(within(d).getByLabelText("Direction, degrees"), { target: { value: "225" } });
    fireEvent.change(within(d).getByLabelText("Why these values"), { target: { value: "Past flows" } });
    fireEvent.click(within(d).getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "POST", path: "/scenarios", body: { volcano: "volcano1", flow: { volume_m3: [500_000, 2_000_000], start: { azimuth_deg: 225 } } } });
  });
  it("does not let people approve their own", async () => {
    mount("&scenario=fs_2", {}, "ana@office.example");
    expect((await screen.findByRole("button", { name: "Approve" })).getAttribute("aria-disabled")).toBe("true");
  });
  it("asks to compute again when the settings changed", async () => {
    const sent = mount("", { volcanoes: [volcano({ flow_settings: "b2" })] });
    expect(await screen.findByText("Something changed since this was computed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Compute again" }));
    await waitFor(() => expect(sent[0]?.path).toBe("/scenarios/fs_1/run"));
  });
  it("says why a run failed", async () => {
    mount("", { scenarios: [scenario({ run: { ...scenario().run!, status: "failed", error: "no elevation map covers the summit", summary: null } })] });
    expect(await screen.findByText("no elevation map covers the summit")).toBeTruthy();
  });
});

describe("dome growth", () => {
  it("shows the volume, its error and the rate", async () => {
    mount("&tab=dome");
    expect(await screen.findByText("0.842 ± 0.005 million m³")).toBeTruthy();
    expect(screen.getByText("19,000 m³ a day")).toBeTruthy();
    expect(await screen.findByText(/was moved 0.4 m east/)).toBeTruthy();
  });
  it("draws the change only once its map has arrived", async () => {
    const sizes: number[][] = [];
    const ctx = { createImageData: (w: number, h: number) => { if (!w || !h) throw new Error("IndexSizeError"); sizes.push([w, h]); return { data: new Uint8ClampedArray(w * h * 4) }; }, putImageData: () => {}, canvas: { toDataURL: () => "data:image/png;base64,AA==" } };
    const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    mount("&tab=dome");
    await waitFor(() => expect(document.querySelector("image")?.getAttribute("href")).toMatch(/^data:/));
    expect(sizes[0]).toEqual([16, 16]);
    spy.mockRestore();
  });
  it("asks for the outline before it counts", async () => {
    const sent = mount("&tab=dome", { growth: growth({ outline: false }), volcanoes: [volcano({ settings: { ...volcano().settings, dome: { ...volcano().settings.dome, outline: [] } } })] });
    fireEvent.click(await screen.findByRole("button", { name: "Draw the outline" }));
    const d = await screen.findByRole("dialog");
    fireEvent.click(within(d).getByRole("button", { name: "Use circle" }));
    fireEvent.click(within(d).getByRole("button", { name: "Save outline" }));
    await waitFor(() => expect(sent[0]?.path).toBe("/volcanoes/volcano1/settings"));
    expect((sent[0]!.body.settings as { dome: { outline: unknown[] } }).dome.outline).toHaveLength(24);
  });
});

describe("elevation maps", () => {
  it("uploads a file with what is known about it", async () => {
    const sent = mount("&tab=maps");
    fireEvent.click(await screen.findByRole("button", { name: "Upload a map" }));
    const d = await screen.findByRole("dialog");
    fireEvent.change(within(d).getByLabelText("GeoTIFF file"), { target: { files: [new File(["II"], "flight-4.tif", { type: "image/tiff" })] } });
    fireEvent.change(d.querySelector("input[type=datetime-local]")!, { target: { value: "2026-05-01T08:30" } });
    const accuracy = [...d.querySelectorAll<HTMLInputElement>("input[inputmode=decimal]")].at(-1)!;
    fireEvent.change(accuracy, { target: { value: "0.2" } });
    fireEvent.click(within(d).getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    const q = new URLSearchParams(sent[0]!.path.split("?")[1]);
    expect([q.get("title"), q.get("kind"), q.get("accuracy_m"), q.get("file_name")]).toEqual(["flight-4", "dome", "0.2", "flight-4.tif"]);
  });
  it("keeps the files of others from a reader", async () => {
    mount("&tab=maps", { denied: ["terrain.surveys.update", "terrain.surveys.delete"] });
    expect(await screen.findByText(SURVEYS[3]!.title)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
  });
});
