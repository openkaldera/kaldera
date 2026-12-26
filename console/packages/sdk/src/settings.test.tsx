import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { SettingsConflict, settingsVersionSchema, useSaveSettings } from "./settings";

afterEach(() => vi.unstubAllGlobals());

it("tells who saved the settings first", async () => {
  const theirs = { version: 2, settings: {}, updated_by: "ana@example.org", updated_at: "2026-12-01T00:00:00Z" };
  const problem = { status: 409, code: "edit_conflict", detail: "someone else saved first", details: { current: theirs } };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(problem), { status: 409, headers: { "Content-Type": "application/problem+json" } })));
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useSaveSettings(), { wrapper });
  const mine = settingsVersionSchema.parse({ ...theirs, version: 1 });
  act(() => result.current.mutate({ version: 1, settings: mine.settings }));
  await waitFor(() => expect(result.current.error).toBeInstanceOf(SettingsConflict));
  expect((result.current.error as SettingsConflict).current).toMatchObject({ version: 2, updated_by: "ana@example.org" });
});
