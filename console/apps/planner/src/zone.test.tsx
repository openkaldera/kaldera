import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setZoneChoice } from "@openkaldera/i18n";
import { setToken } from "@openkaldera/sdk";
import { useToday } from "./shared/usePlanner";

let zone = "";
beforeEach(() => {
  setToken("test");
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-11-02T20:00:00Z") });
  vi.stubGlobal("fetch", async (input: string) =>
    String(input).startsWith("/api/iam/v1/settings") ? Response.json({ version: 1, settings: { defaults: { time_zone: zone } } }) : new Response("{}", { status: 404 }));
});
afterEach(() => {
  cleanup();
  setZoneChoice("volcano");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const render = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useToday(), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  return { result, settled: () => waitFor(() => expect(client.getQueryState(["iam", "settings"])?.status).toBe("success")) };
};

it("counts days in the observatory's zone, whatever zone times are shown in", async () => {
  zone = "Pacific/Auckland";
  setZoneChoice("utc");
  const { result, settled } = render();
  await settled();
  await waitFor(() => expect(result.current).toBe("2026-11-03"));
});

it("counts days in UTC when the observatory has no zone", async () => {
  zone = "";
  const { result, settled } = render();
  await settled();
  expect(result.current).toBe("2026-11-02");
});
