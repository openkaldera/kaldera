/** What the Field notes page needs without a signal: who writes, and the posts. Refreshed each time it opens with one. */
import { z } from "zod";

const KEY = "kal.field.prepared";

const preparedSchema = z.object({
  person: z.string().min(1),
  posts: z.array(z.object({ id: z.string(), display_name: z.string(), timezone: z.string() })).min(1),
});
export type Prepared = z.infer<typeof preparedSchema>;

export function readPrepared(): Prepared | null {
  try {
    const p = preparedSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    return p.success ? p.data : null;
  } catch {
    return null;
  }
}

export function writePrepared(p: Prepared): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable: the page says it is not ready */
  }
}

/** Keeps the page itself on this device. False where the browser or this build cannot. */
export async function keepPage(): Promise<boolean> {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return false;
  try {
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    await navigator.storage?.persist?.();
    return true;
  } catch {
    return false;
  }
}

export async function pageKept(): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  return !!(await navigator.serviceWorker.getRegistration("/").catch(() => undefined))?.active;
}
