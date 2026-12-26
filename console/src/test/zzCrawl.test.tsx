import http from "node:http";
import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { mockFor } from "../../packages/sdk/src/mockApi";
import { PAGES, respond } from "./zzCrawlPages";
it("serves", async () => {
  writeFileSync(process.env.CRAWL + "/pages.json", JSON.stringify(PAGES));
  const s = http.createServer(async (q, r) => {
    if (q.url === "/stop") { r.end(); s.close(); return; }
    try {
      const m = mockFor(q.url!.split("?")[0]!);
      const chunks: Buffer[] = [];
      for await (const c of q) chunks.push(c as Buffer);
      const x = m ? await m.handle(q.url!, { method: q.method, body: chunks.length ? Buffer.concat(chunks).toString() : undefined }) : respond(q.url!);
      const b = Buffer.from(await x.arrayBuffer());
      r.writeHead(x.status, { "Content-Type": x.headers.get("Content-Type") ?? "application/json" });
      r.end(b);
    } catch (e) { r.writeHead(404); r.end(String(e)); }
  }).listen(5198, "127.0.0.1");
  await new Promise((d) => s.on("close", d));
}, 3_600_000);
