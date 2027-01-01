/** Field notes kept on this device until the log has them. Separate from the caches that signing out deletes. */
import { useEffect, useState } from "react";
import type { EntryInput } from "../api/schemas";

export type NotePhoto = { data: string; /** The photo's id in the log, once uploaded. */ id: string | null };
export type FieldNote = {
  /** Also the id the log knows the note by, so that sending it twice makes one entry. */
  id: string;
  author: string;
  state: "draft" | "waiting" | "refused" | "sent";
  input: EntryInput;
  photos: NotePhoto[];
  written_at: string;
  /** Handed to the log at least once, without an answer: it may be there already, so it can no longer be edited here. */
  tried: boolean;
  error: string;
  sent: { at: string; shift_id: string; late: boolean } | null;
};

export type NoteStore = {
  /** False when nothing outlives the page. */
  lasting: boolean;
  all: () => Promise<FieldNote[]>;
  put: (n: FieldNote) => Promise<void>;
  /** Changes a note in one step; `change` returns null to leave it. Gives the changed note, or null. */
  update: (id: string, change: (n: FieldNote) => FieldNote | null) => Promise<FieldNote | null>;
  remove: (id: string) => Promise<void>;
};

const DB = "field-notes";
const NOTES = "notes";

export class MemoryNotes implements NoteStore {
  lasting = false;
  private notes = new Map<string, FieldNote>();
  async all() {
    return structuredClone([...this.notes.values()]);
  }
  async put(n: FieldNote) {
    this.notes.set(n.id, structuredClone(n));
    changed();
  }
  async update(id: string, change: (n: FieldNote) => FieldNote | null) {
    const old = this.notes.get(id);
    const next = old ? change(structuredClone(old)) : null;
    if (next) await this.put(next);
    return next;
  }
  async remove(id: string) {
    this.notes.delete(id);
    changed();
  }
}

class DeviceNotes implements NoteStore {
  lasting = true;
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(NOTES, { keyPath: "id" });
      r.onsuccess = () => {
        r.result.onclose = () => (this.db = null);
        resolve(r.result);
      };
      r.onerror = () => reject(r.error ?? new Error("storage unavailable"));
    }).catch((e: unknown) => {
      this.db = null;
      throw e;
    });
    return this.db;
  }

  /** Resolves when the transaction is on disk, so a note shown as kept is kept. */
  private async run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore, give: (v: T) => void) => void, empty: T): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(NOTES, mode);
      let out = empty;
      tx.oncomplete = () => resolve(out);
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("storage unavailable"));
      work(tx.objectStore(NOTES), (v) => (out = v));
    });
  }

  all() {
    return this.run<FieldNote[]>("readonly", (s, give) => {
      const r = s.getAll();
      r.onsuccess = () => give(r.result as FieldNote[]);
    }, []);
  }
  async put(n: FieldNote) {
    await this.run<null>("readwrite", (s) => void s.put(n), null);
    changed();
  }
  async update(id: string, change: (n: FieldNote) => FieldNote | null) {
    const next = await this.run<FieldNote | null>("readwrite", (s, give) => {
      const r = s.get(id);
      r.onsuccess = () => {
        const n = r.result ? change(r.result as FieldNote) : null;
        if (!n) return;
        s.put(n);
        give(n);
      };
    }, null);
    if (next) changed();
    return next;
  }
  async remove(id: string) {
    await this.run<null>("readwrite", (s) => void s.delete(id), null);
    changed();
  }
}

export const notes: NoteStore = typeof indexedDB === "undefined" ? new MemoryNotes() : new DeviceNotes();

const listeners = new Set<() => void>();
const others = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(DB);
const tell = () => listeners.forEach((l) => l());
others?.addEventListener("message", tell);
function changed() {
  tell();
  others?.postMessage("changed");
}

/** Runs when a note changes, in this tab or another. */
export function onNotes(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Every note on this device, newest first; null while they are read. */
export function useNotes(): { notes: FieldNote[] | null; failed: boolean } {
  const [state, setState] = useState<{ notes: FieldNote[] | null; failed: boolean }>({ notes: null, failed: false });
  useEffect(() => {
    let on = true;
    const read = () =>
      notes.all().then(
        (all) => on && setState({ notes: all.sort((a, b) => b.written_at.localeCompare(a.written_at)), failed: false }),
        () => on && setState({ notes: [], failed: true }),
      );
    void read();
    const off = onNotes(() => void read());
    return () => {
      on = false;
      off();
    };
  }, []);
  return state;
}

export function newNoteId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
