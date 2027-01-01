/**
 * Keeps one page working without a connection: a service worker, `sw.js`, that holds the page's own files of this
 * release and nothing else. The API and every other page always go to the network.
 */
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

type Manifest = Record<string, { file: string; css?: string[]; imports?: string[] }>;

/** The scripts and styles the given modules load at once; what they load later stays on the network. */
export function filesOf(manifest: Manifest, modules: string[]): string[] {
  const files = new Set<string>();
  const seen = new Set<string>();
  const visit = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const m = manifest[key];
    if (!m) throw new Error(`offline page: ${key} is not in the build`);
    files.add(`/${m.file}`);
    for (const c of m.css ?? []) files.add(`/${c}`);
    for (const i of m.imports ?? []) visit(i);
  };
  modules.forEach(visit);
  return [...files].sort();
}

/**
 * The page comes from this device first, so a weak signal or a public Wi-Fi's sign-in page cannot hold it up. Its HTML is
 * inside the worker: the HTML and the files it names are always of one release. Without a connection the console's
 * front page leads to it.
 */
export function workerSource(path: string, html: string, files: string[]): string {
  const release = createHash("sha256").update(JSON.stringify([path, html, files])).digest("hex").slice(0, 16);
  return `const CACHE = "offline-page-${release}";
const PAGE = ${JSON.stringify(path)};
const HTML = ${JSON.stringify(html)};
const FILES = ${JSON.stringify(files)};
// As the console's web server sends them (deploy/images/console/security-headers.conf).
const HEADERS = { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "frame-ancestors 'none'", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith("offline-page-") && k !== CACHE).map((k) => caches.delete(k)))));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (e.request.mode === "navigate") {
    if (url.pathname === PAGE) e.respondWith(new Response(HTML, { headers: HEADERS }));
    else if (url.pathname === "/") e.respondWith(fetch(e.request).catch(() => Response.redirect(PAGE)));
  } else if (FILES.includes(url.pathname)) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(url.pathname)).then((r) => r || fetch(e.request)));
  }
});
`;
}

/** `module` is the page's file, from the console's folder; `fonts` picks the fonts worth keeping from the styles. */
export function offlinePage({ path, module, fonts }: { path: string; module: string; fonts: RegExp }): Plugin {
  return {
    name: "offline-page",
    apply: "build",
    config: () => ({ build: { manifest: true } }),
    writeBundle({ dir }) {
      const out = dir ?? "dist";
      const manifest = JSON.parse(readFileSync(join(out, ".vite/manifest.json"), "utf8")) as Manifest;
      const files = filesOf(manifest, ["index.html", module]);
      const styles = files.filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(out, f), "utf8"));
      const urls = styles.flatMap((css) => [...css.matchAll(/url\(["']?(\/[^"')]+)["']?\)/g)].map((m) => m[1]!)).filter((u) => fonts.test(u));
      writeFileSync(join(out, "sw.js"), workerSource(path, readFileSync(join(out, "index.html"), "utf8"), [...new Set([...files, ...urls])]));
      rmSync(join(out, ".vite"), { recursive: true });
    },
  };
}
