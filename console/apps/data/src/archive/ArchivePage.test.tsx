import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { ArchivePage } from "./ArchivePage";

const channels = ["HHE", "HHN", "HHZ"];
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
const scroll = vi.fn(() => Promise.resolve());

beforeEach(() => {
  // Chrome returns a promise here, which an effect must not return.
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: scroll });
  vi.stubGlobal("fetch", (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input, "http://localhost");
    if (url.pathname.endsWith("/v1/streams"))
      return Promise.resolve(json({ streams: channels.map((channel) => ({ sid: `FDSN:XX_ST01_00_${channel.split("").join("_")}`, network: "XX", station: "ST01", location: "00", channel, kind: "waveform", sample_rate: 100, sensor: "", downloadable: true })) }));
    if (url.pathname.endsWith("/availability/1/query")) {
      const at = (k: string) => `${url.searchParams.get(k)!.replace(/Z$/, "")}Z`;
      return Promise.resolve(json({ datasources: channels.map((channel) => ({ network: "XX", station: "ST01", location: "00", channel, samplerate: 100, timespans: [[at("starttime"), at("endtime")]] })) }));
    }
    return Promise.resolve(new Response("{}", { status: 404 }));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

it("opens the preview under the selected stream's row, in view, and closes it", async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ArchivePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const row = (await screen.findByText("XX.ST01.00.HHN")).closest("tr")!;
  const bar = within(row).getByRole("button");
  expect(bar.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(bar);
  const preview = screen.getByRole("region", { name: /XX\.ST01\.00\.HHN/ });
  expect(row.nextElementSibling!.contains(preview)).toBe(true);
  expect(bar.getAttribute("aria-expanded")).toBe("true");
  expect(scroll).toHaveBeenCalled();
  fireEvent.click(within(preview).getByRole("button", { name: "Close preview" }));
  expect(row.nextElementSibling!.textContent).toContain("XX.ST01.00.HHZ");
});
