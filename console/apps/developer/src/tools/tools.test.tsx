import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ShellContext, type ShellContextValue } from "@openkaldera/app-sdk";
import { setLocale } from "@openkaldera/i18n";
import { setToken } from "@openkaldera/sdk";
import { toolsApi, type ToolsOptions } from "../test/fixtures";
import { toolsEn, toolsId } from "./messages";
import { groupPattern, stateOf, toggleType, wants } from "./model";
import { RequestsPage } from "./RequestsPage";
import { WebhooksPage } from "./WebhooksPage";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
type Sent = { method: string; path: string; body: Record<string, unknown> };

function mount(page: React.ReactNode, at = "", { denied = [], ...o }: ToolsOptions & { denied?: string[] } = {}) {
  const sent: Sent[] = [];
  const asked: URL[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const u = new URL(input, "http://x");
    if (u.pathname === "/api/iam/v1/me/permissions")
      return json({ results: u.searchParams.getAll("resource").flatMap((resource) => u.searchParams.getAll("permission").map((permission) => ({ resource, permission, allowed: !denied.includes(permission) }))) });
    if (init?.method && init.method !== "GET") sent.push({ method: init.method, path: u.pathname, body: JSON.parse(String(init.body ?? "{}")) });
    else asked.push(u);
    return toolsApi(input, init, o) ?? json({ detail: "not found" }, 404);
  }));
  const shell = { app: { id: "developer", basePath: "/developer" }, user: { subject: "ana", principal: "user:ana" }, navigate: vi.fn(), notify: vi.fn() } as unknown as ShellContextValue;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShellContext.Provider value={shell}><MemoryRouter initialEntries={[`/developer${at}`]}>{page}</MemoryRouter></ShellContext.Provider>
    </QueryClientProvider>,
  );
  return { sent, asked };
}

const requestsAsked = (asked: URL[]) => asked.filter((u) => u.pathname.endsWith("/logs/requests"));

beforeEach(() => { setLocale("en"); setToken("test"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("the tools' messages", () => {
  it("have the same parameters in both languages", () => {
    const params = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\s*[,}]/g)].map((m) => m[1]))].sort();
    for (const k of Object.keys(toolsEn) as (keyof typeof toolsEn)[]) expect([k, ...params(toolsId[k])]).toEqual([k, ...params(toolsEn[k])]);
  });
});

describe("requests", () => {
  it("shows a person's own requests and why one was refused", async () => {
    const { asked } = mount(<RequestsPage />, "", { denied: ["logs.lines.read"] });
    fireEvent.click(await screen.findByRole("button", { name: /\/v1\/picks/ }));
    expect(screen.getByText("events.picks.create is needed on the catalogue")).toBeTruthy();
    expect(screen.queryByLabelText("Requests of")).toBeNull();
    expect(requestsAsked(asked)[0]!.searchParams.has("caller")).toBe(false);
  });

  it("asks for everyone, and for one program only once its name is complete", async () => {
    const { asked } = mount(<RequestsPage />);
    fireEvent.change(await screen.findByLabelText("Requests of"), { target: { value: "all" } });
    await waitFor(() => expect(requestsAsked(asked).at(-1)!.searchParams.get("caller")).toBe("*"));
    fireEvent.change(screen.getByLabelText("Requests of"), { target: { value: "one" } });
    expect(await screen.findByText("Whose requests?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Caller"), { target: { value: "my-program" } });
    expect(screen.getByText("Write user: and an email address, or service: and a name")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Caller"), { target: { value: "service:my-program" } });
    await waitFor(() => expect(requestsAsked(asked).at(-1)!.searchParams.get("caller")).toBe("service:my-program"));
  });

  it("narrows to problems and to one request", async () => {
    mount(<RequestsPage />, "?outcome=problems");
    expect(await screen.findByRole("button", { name: /\/v1\/picks/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /\/v1\/events/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Request ID"), { target: { value: "req-no-2" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: /\/v1\/picks/ })).toBeNull());
  });
});

describe("webhooks", () => {
  it("adds an endpoint and shows its secret once", async () => {
    const { sent } = mount(<WebhooksPage />, "", { endpoints: [] });
    fireEvent.click(await screen.findByRole("button", { name: "Add endpoint" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add endpoint" }));
    expect(within(dialog).getByText("Write a full address, such as https://example.org/kaldera")).toBeTruthy();
    expect(sent).toEqual([]);
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Duty chat" } });
    fireEvent.change(within(dialog).getByLabelText("Address"), { target: { value: "https://example.org/hook" } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Event added" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add endpoint" }));
    expect(await screen.findByText("whsec_c2VjcmV0")).toBeTruthy();
    expect(sent[0]).toMatchObject({ method: "POST", path: "/api/webhooks/v1/endpoints", body: { types: ["id.kaldera.alarm.*", "id.kaldera.event.create"], volcanoes: [], min_severity: "" } });
  });

  it("says what is wrong with an endpoint and sends a test", async () => {
    const { sent } = mount(<WebhooksPage />);
    expect(await screen.findByText(/Turned off because the address answered 410 Gone/)).toBeTruthy();
    expect(screen.getByText(/status 502/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Actions for Duty chat" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Send a test" }));
    await waitFor(() => expect(sent[0]?.path).toBe("/api/webhooks/v1/endpoints/wh_duty/ping"));
  });

  it("shows the tries and the body of a delivery, and sends it again", async () => {
    const { sent } = mount(<WebhooksPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Event added/ }));
    expect(await screen.findByText("<html>Bad gateway</html>")).toBeTruthy();
    expect(document.body.textContent).toContain("SO2 flux above its threshold");
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(sent[0]?.path).toBe("/api/webhooks/v1/deliveries/dl_2/redeliver"));
  });

  it("lets a reader look but not change", async () => {
    mount(<WebhooksPage />, "", { denied: ["webhooks.endpoints.update", "webhooks.deliveries.send"] });
    fireEvent.click(await screen.findByRole("button", { name: "Actions for Duty chat" }));
    expect((await screen.findAllByRole("menuitem")).map((x) => x.textContent)).toEqual(["Show its deliveries"]);
    expect(screen.queryByRole("button", { name: "Add endpoint" })).toBeNull();
  });
});

describe("the model", () => {
  it("matches groups and single types", () => {
    expect(wants([groupPattern("alarms")], "id.kaldera.alarm.raised")).toBe(true);
    expect(wants(["id.kaldera.event.create"], "id.kaldera.event.created")).toBe(false);
    expect(toggleType(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleType(["a", "b"], "b", false)).toEqual(["a"]);
  });
  it("puts a stop before everything else", () => {
    expect(stateOf({ active: false, stopped: "gone", failing_since: "2026-01-01T00:00:00Z" })).toBe("stopped");
    expect(stateOf({ active: false, stopped: "", failing_since: null })).toBe("off");
    expect(stateOf({ active: true, stopped: "", failing_since: "2026-01-01T00:00:00Z" })).toBe("failing");
  });
});
