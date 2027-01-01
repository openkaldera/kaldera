import { describe, expect, it, vi } from "vitest";
import { filesOf, workerSource } from "./offlinePage";

const manifest = {
  "index.html": { file: "assets/index-1.js", css: ["assets/index-1.css"], imports: ["_shared"] },
  "src/Field.tsx": { file: "assets/Field-1.js", imports: ["_shared", "index.html"] },
  "src/Other.tsx": { file: "assets/Other-1.js" },
  _shared: { file: "assets/shared-1.js" },
};

type Handler = (e: Record<string, unknown>) => void;

function start(fetch: (r: unknown) => Promise<Response>) {
  const on: Record<string, Handler> = {};
  const kept = new Map([["/assets/Field-1.js", new Response("kept")]]);
  const self = { location: { origin: "https://console.example" }, addEventListener: (n: string, h: Handler) => void (on[n] = h), skipWaiting: vi.fn() };
  const caches = { open: async () => ({ match: async (p: string) => kept.get(p) }) };
  new Function("self", "caches", "fetch", workerSource("/log/field", "<p>page</p>", ["/assets/Field-1.js"]))(self, caches, fetch);
  return (path: string, mode = "navigate", method = "GET") => {
    let answer: Promise<Response> | null = null;
    on.fetch!({ request: { url: `https://console.example${path}`, mode, method }, respondWith: (r: Response | Promise<Response>) => (answer = Promise.resolve(r)) });
    return answer as Promise<Response> | null;
  };
}

describe("the offline page's worker", () => {
  it("keeps what the page loads at once, and nothing else", () => {
    expect(filesOf(manifest, ["index.html", "src/Field.tsx"])).toEqual(["/assets/Field-1.js", "/assets/index-1.css", "/assets/index-1.js", "/assets/shared-1.js"]);
    expect(() => filesOf(manifest, ["src/Gone.tsx"])).toThrow(/not in the build/);
  });

  it("answers the page and its files from the device, and leaves everything else to the network", async () => {
    const ask = start(async () => {
      throw new Error("no signal");
    });
    expect(await (await ask("/log/field"))!.text()).toBe("<p>page</p>");
    expect(await (await ask("/assets/Field-1.js", "cors"))!.text()).toBe("kept");
    expect(ask("/api/obslog/v1/entries", "cors")).toBeNull();
    expect(ask("/api/obslog/v1/entries", "cors", "POST")).toBeNull();
    expect(ask("/network")).toBeNull();
  });

  it("is another worker when any of its files changes", () => {
    expect(workerSource("/a", "x", ["/1.js"])).not.toBe(workerSource("/a", "x", ["/2.js"]));
  });
});
