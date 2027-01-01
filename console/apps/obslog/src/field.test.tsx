import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLocale } from "@openkaldera/i18n";
import { SessionProvider, setToken } from "@openkaldera/sdk";
import { MemoryNotes, notes, type FieldNote } from "./field/outbox";
import { FieldPage } from "./field/FieldPage";
import { writePrepared } from "./field/prepared";
import { sendWaiting } from "./field/send";
import { blank } from "./log/EntryFields";

const ME = "ana@kaldera.local";
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const note = (over: Partial<FieldNote> = {}): FieldNote => ({
  id: "0123456789abcdef", author: ME, state: "waiting", input: blank("post-1"), photos: [{ data: "AAAA", id: null }], written_at: "2026-12-05T01:00:00.000Z", tried: false, error: "", sent: null, ...over,
});

/** The log as the notes meet it: `entry` answers the POST of an observation. */
function log(entry: (body: Record<string, unknown>) => Response) {
  const calls: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/iam/v1/me") return json({ principal: `user:${ME}`, subject: ME, kind: "user" });
    if (path.endsWith("/entry-photos")) return json({ id: "photo-1" }, 201);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    bodies.push(body);
    return entry(body);
  }));
  return { calls, bodies };
}

beforeEach(() => {
  setToken("test");
  setLocale("en");
  localStorage.clear();
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  for (const n of await notes.all()) await notes.remove(n.id);
});

describe("sending field notes", () => {
  it("sends the photos, then the note, and keeps no photo of a sent one", async () => {
    const store = new MemoryNotes();
    await store.put(note());
    const { calls, bodies } = log(() => json({ id: "obs-1", shift_id: "sh-1", late: true }, 201));
    expect(await sendWaiting(store)).toEqual({ outcome: "sent", arrived: true });
    expect(calls).toEqual(["GET /api/iam/v1/me", "POST /api/obslog/v1/entry-photos", "POST /api/obslog/v1/entries"]);
    expect(bodies[0]).toMatchObject({ client_id: "0123456789abcdef", written_at: "2026-12-05T01:00:00.000Z", photos: ["photo-1"], post_id: "post-1" });
    expect((await store.all())[0]).toMatchObject({ state: "sent", photos: [], sent: { shift_id: "sh-1", late: true } });
  });

  it("keeps a note whose answer was lost, and sends the same one again without its photos", async () => {
    const store = new MemoryNotes();
    await store.put(note());
    log(() => {
      throw new TypeError("network");
    });
    expect((await sendWaiting(store)).outcome).toBe("unreachable");
    expect((await store.all())[0]).toMatchObject({ state: "waiting", tried: true });
    const { calls, bodies } = log(() => json({ id: "obs-1", shift_id: "sh-1" }));
    await sendWaiting(store);
    expect(calls).not.toContain("POST /api/obslog/v1/entry-photos");
    expect(bodies[0]).toMatchObject({ client_id: "0123456789abcdef" });
  });

  it("tells the log's refusal from a gateway's page", async () => {
    const store = new MemoryNotes();
    await store.put(note());
    log(() => new Response("<html>Sign in to this Wi-Fi</html>", { status: 403 }));
    expect((await sendWaiting(store)).outcome).toBe("unreachable");
    expect((await store.all())[0]!.state).toBe("waiting");
    log(() => json({ code: "invalid_field", detail: "the post is not active" }, 400));
    await sendWaiting(store);
    expect((await store.all())[0]).toMatchObject({ state: "refused", tried: false, error: "the post is not active" });
  });

  it("never sends another person's note, nor anything without a session", async () => {
    const store = new MemoryNotes();
    await store.put(note({ author: "budi@kaldera.local" }));
    const { bodies } = log(() => json({ id: "obs-1", shift_id: "sh-1" }));
    await sendWaiting(store);
    sessionStorage.clear();
    await store.put(note());
    expect((await sendWaiting(store)).outcome).toBe("signed-out");
    expect(bodies).toEqual([]);
  });

  it("forgets a sent note after a day", async () => {
    const store = new MemoryNotes();
    await store.put(note({ state: "sent", photos: [], sent: { at: "2026-12-05T02:00:00.000Z", shift_id: "sh-1", late: false } }));
    await sendWaiting(store, Date.parse("2026-12-06T01:00:00Z"));
    expect(await store.all()).toHaveLength(1);
    await sendWaiting(store, Date.parse("2026-12-06T03:00:00Z"));
    expect(await store.all()).toHaveLength(0);
  });
});

describe("the field notes page", () => {
  const open = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SessionProvider>
          <MemoryRouter>
            <FieldPage />
          </MemoryRouter>
        </SessionProvider>
      </QueryClientProvider>,
    );

  it("asks to be prepared when this device has never been", async () => {
    sessionStorage.clear();
    open();
    expect(await screen.findByText("Prepare this phone first")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save note" })).toBeNull();
  });

  it("rests while nobody touches it", async () => {
    sessionStorage.clear();
    writePrepared({ person: ME, posts: [{ id: "post-1", display_name: "Post 1", timezone: "UTC" }] });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    open();
    await screen.findByLabelText("Notes");
    await new Promise((r) => setTimeout(r, 300));
    expect(error.mock.calls.filter(([m]) => String(m).includes("Maximum update depth"))).toEqual([]);
    error.mockRestore();
  });

  it("keeps a note without a session, which can still be changed until it is sent", async () => {
    sessionStorage.clear();
    writePrepared({ person: ME, posts: [{ id: "post-1", display_name: "Post 1", timezone: "UTC" }] });
    open();
    fireEvent.change(await screen.findByLabelText("Notes"), { target: { value: "Ash on the leaves" } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(await screen.findByText("Waiting")).toBeTruthy();
    expect(screen.getByText("Sign in to send the waiting notes.")).toBeTruthy();
    expect((await notes.all())[0]).toMatchObject({ author: ME, state: "waiting", input: { post_id: "post-1", notes: "Ash on the leaves" } });
    fireEvent.click(screen.getByRole("button", { name: /^Edit: Post 1/ }));
    await waitFor(() => expect((screen.getByLabelText("Notes") as HTMLTextAreaElement).value).toBe("Ash on the leaves"));
    expect((await notes.all())[0]!.state).toBe("draft");
  });
});
