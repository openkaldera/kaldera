import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMemo, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setToken } from "./api";
import { useSaveSettingsDoc, useSettingsDocs, type SettingsEntry } from "./settingsDocs";
import { SettingsDraft, SettingsSaveBar } from "./SettingsPanels";
import { useSettingsScope } from "./settingsScope";

const BASE = "/api/x/v1/settings";
let server: SettingsEntry;
let scope = "v0";
let down: boolean;
let gone: boolean;
let others: SettingsEntry[];
let puts: { version: number; doc: string }[];
let client: QueryClient;
const save = (doc: string, who = "budi") => (server = { ...server, version: server.version + 1, doc, updated_by: who });
const other = (name: string): SettingsEntry => ({ scope: name, version: 1, doc: name, updated_by: "ana", updated_at: "2026-12-01T00:00:00Z", note: "" });
const remove = () => {
  server = { ...server, version: server.version + 1 };
  gone = true;
};
const refresh = () => act(() => client.refetchQueries({ queryKey: ["settings-docs", BASE] }));

function Page() {
  const docs = useSettingsDocs(BASE, 0);
  const { entry } = useSettingsScope(docs.data, null);
  if (docs.isPending) return null;
  if (docs.isLoadingError) return <p>broken</p>;
  return <SettingsDraft base={BASE} entry={entry}>{(e) => e && <Editor entry={e} />}</SettingsDraft>;
}
function Editor({ entry }: { entry: SettingsEntry }) {
  const saved = useMemo(() => String(entry.doc), [entry]);
  const [d, setD] = useState(saved);
  const put = useSaveSettingsDoc(BASE);
  return (
    <>
      <input aria-label="doc" value={d} onChange={(e) => setD(e.target.value)} />
      <SettingsSaveBar changes={d === saved ? 0 : 1} saving={put.isPending} can onSave={() => put.mutate({ scope, version: entry.version, doc: d })} onReset={() => setD(saved)} />
    </>
  );
}
const field = () => screen.getByLabelText("doc") as HTMLInputElement;
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(async () => {
  setToken("test");
  // Versions only grow on a server, so each test has a document of its own.
  scope = `v${Number(scope.slice(1)) + 1}`;
  server = { scope, version: 1, doc: "one", updated_by: "ana", updated_at: "2026-12-01T00:00:00Z", note: "" };
  down = false;
  gone = false;
  others = [];
  puts = [];
  vi.stubGlobal("fetch", async (_: string, init?: RequestInit) => {
    if (down) return Response.json({ detail: "down" }, { status: 503 });
    if (init?.method !== "PUT") return Response.json({ scopes: gone ? others : [server, ...others] });
    const b = JSON.parse(String(init.body)) as { version: number; doc: string };
    puts.push(b);
    if (b.version !== (gone ? 0 : server.version)) return Response.json({ detail: "conflict" }, { status: 409 });
    gone = false;
    return Response.json(save(b.doc, "me"));
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><Page /></QueryClientProvider>);
  await screen.findByLabelText("doc");
});
afterEach(() => (cleanup(), vi.unstubAllGlobals()));

it("follows a newer version when nothing is unsaved", async () => {
  save("two");
  await refresh();
  await waitFor(() => expect(field().value).toBe("two"));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps unsaved changes when someone else saves, and saves them over that version once told to", async () => {
  type("mine");
  save("theirs");
  await refresh();
  expect((await screen.findByRole("alert")).textContent).toContain("budi saved version 2");
  expect(field().value).toBe("mine");
  press("Save");
  expect(puts).toHaveLength(0);
  press("Keep my changes");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(field().value).toBe("mine");
  press("Save");
  await screen.findByText("All changes saved");
  expect(puts).toMatchObject([{ version: 2, doc: "mine" }]);
  expect(field().value).toBe("mine");
});

it("takes the newer version when asked", async () => {
  type("mine");
  save("theirs");
  await refresh();
  await screen.findByRole("alert");
  press(/^Discard mine/);
  await waitFor(() => expect(field().value).toBe("theirs"));
  expect(screen.getByText("All changes saved")).toBeTruthy();
});

it("shows the newer version at once when a save is refused for it", async () => {
  type("mine");
  save("theirs");
  press("Save");
  await screen.findByRole("alert");
  expect(field().value).toBe("mine");
});

it("keeps unsaved changes when a refresh fails", async () => {
  type("mine");
  down = true;
  await refresh();
  expect(field().value).toBe("mine");
});

it("keeps unsaved changes when someone else removes the settings, and adds them back once told to", async () => {
  others = [other("a-other")];
  type("mine");
  remove();
  await refresh();
  expect((await screen.findByRole("alert")).textContent).toContain("removed while you were editing");
  expect(field().value).toBe("mine");
  press("Keep my changes");
  expect(screen.queryByRole("alert")).toBeNull();
  press("Save");
  await screen.findByText("All changes saved");
  expect(puts).toMatchObject([{ version: 0, doc: "mine" }]);
  expect(field().value).toBe("mine");
});

it("goes to the settings that are left when the changes to removed ones are discarded", async () => {
  others = [other("a-other")];
  type("mine");
  remove();
  await refresh();
  fireEvent.click((await screen.findByRole("alert")).querySelector("button")!);
  await waitFor(() => expect(field().value).toBe("a-other"));
});

it("stays with unsaved changes when new settings sort first", async () => {
  type("mine");
  others = [other("a-other")];
  await refresh();
  expect(field().value).toBe("mine");
  expect(screen.queryByRole("alert")).toBeNull();
});
