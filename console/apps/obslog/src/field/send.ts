/** Sends waiting field notes to the log, one at a time, oldest first. A note leaves the device only once the log has answered. */
import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { announceSessionExpired, apiFetch, ApiError, getToken, meSchema } from "@openkaldera/sdk";
import { ok } from "../api/hooks";
import { BASE } from "../api/schemas";
import { notes as deviceNotes, type FieldNote, type NoteStore } from "./outbox";

export type Outcome = "idle" | "sending" | "sent" | "unreachable" | "signed-out";

const EVERY = 60_000;
const KEEP_SENT = 24 * 3_600_000;
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const answer = z.object({ shift_id: z.string(), late: z.boolean().catch(false) });

let outcome: Outcome = "idle";
const watchers = new Set<() => void>();
function setOutcome(o: Outcome) {
  outcome = o;
  watchers.forEach((w) => w());
}
/** How the last attempt went. */
export const useOutcome = () =>
  useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => void watchers.delete(w);
    },
    () => outcome,
  );

/** The log's own refusal of a request. A gateway or a public Wi-Fi's sign-in page answers without a code. */
const isRefusal = (e: unknown): e is ApiError => e instanceof ApiError && !!e.code && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;

async function sendOne(store: NoteStore, note: FieldNote): Promise<void> {
  const whileWaiting = (change: (n: FieldNote) => FieldNote) => store.update(note.id, (n) => (n.state === "waiting" ? change(n) : null));
  const photos: string[] = [];
  for (const [i, p] of note.photos.entries()) {
    const id = p.id ?? (await apiFetch(`${BASE}/entry-photos`, z.object({ id: z.string() }), post({ data: p.data }))).id;
    photos.push(id);
    if (!p.id && !(await whileWaiting((n) => ({ ...n, photos: n.photos.map((x, k) => (k === i ? { ...x, id } : x)) })))) return;
  }
  // Opened for editing, or deleted, since the list was read.
  if (!(await whileWaiting((n) => ({ ...n, tried: true })))) return;
  const entry = await apiFetch(`${BASE}/entries`, answer, post({ ...note.input, photos, client_id: note.id, written_at: note.written_at }));
  await whileWaiting((n) => ({ ...n, state: "sent", photos: [], error: "", sent: { at: new Date().toISOString(), shift_id: entry.shift_id, late: entry.late } }));
}

/** Returns how it went, and whether any note arrived. */
export async function sendWaiting(store: NoteStore = deviceNotes, now = Date.now()): Promise<{ outcome: Outcome; arrived: boolean }> {
  const all = await store.all();
  for (const n of all) if (n.sent && now - Date.parse(n.sent.at) > KEEP_SENT) await store.remove(n.id);
  const waiting = all.filter((n) => n.state === "waiting").sort((a, b) => a.written_at.localeCompare(b.written_at));
  if (waiting.length === 0) return { outcome: "idle", arrived: false };
  if (!getToken()) return { outcome: "signed-out", arrived: false };
  let arrived = false;
  try {
    const me = (await apiFetch("/api/iam/v1/me", meSchema)).subject;
    for (const n of waiting.filter((x) => x.author === me)) {
      try {
        await sendOne(store, n);
        arrived = true;
      } catch (e) {
        if (!isRefusal(e) || e.status === 401) throw e;
        await store.update(n.id, (x) => ({ ...x, state: "refused", tried: false, error: e.message }));
      }
    }
    return { outcome: "sent", arrived };
  } catch (e) {
    if (isRefusal(e) && e.status === 401) {
      announceSessionExpired();
      return { outcome: "signed-out", arrived };
    }
    return { outcome: "unreachable", arrived };
  }
}

let running: Promise<boolean> | null = null;
let again = false;

/** One attempt at a time, across tabs too. Resolves to whether any note arrived. */
export function sendNow(): Promise<boolean> {
  again = true;
  running ??= (async () => {
    const attempt = async () => {
      let arrived = false;
      while (again) {
        again = false;
        setOutcome("sending");
        const r = await sendWaiting().catch(() => ({ outcome: "unreachable" as const, arrived: false }));
        setOutcome(r.outcome);
        arrived ||= r.arrived;
      }
      return arrived;
    };
    if (!navigator.locks) return attempt();
    return navigator.locks.request("field-notes", { ifAvailable: true }, (lock) => (lock ? attempt() : false));
  })().finally(() => (running = null));
  return running;
}

/** Keeps trying while mounted: now, when the signal returns, when the page is looked at again, and every minute. */
export function useSender(): void {
  const qc = useQueryClient();
  useEffect(() => {
    const run = () => void sendNow().then((arrived) => (arrived ? qc.invalidateQueries({ queryKey: ok.all }) : undefined), () => undefined);
    const seen = () => document.visibilityState === "visible" && run();
    run();
    const timer = setInterval(run, EVERY);
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [qc]);
}

/** Runs behind every page of the console while someone is signed in. */
export function FieldSender() {
  useSender();
  return null;
}
