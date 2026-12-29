// Local preview on http://localhost:8776. Serves the pages like Vercel does (every page is index.html) and answers the
// API the way production does: /api/data?b=maco|pulse|stats from the live data branches (or data/<b>.json when
// offline; data/<b>.local.json wins over both, to try figures that aren't live yet), /api/stakes by running api/stakes.mjs, /api/price straight from XO's order book, /api/nudge as a no-op.
// Usage: node dev.mjs
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { extname, join, normalize } from "node:path";
import stakes from "./api/stakes.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT) || 8776;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const RAW = { maco: "maco/days.json", pulse: "pulse/days.json", stats: "stats/days.json" }; // paths on the data branch

// data/live.local.json stands in for the branch's stats/live.json, the same way
const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const own = String(u).includes("/contents/stats/live.json") && await readFile(join(ROOT, "data", "live.local.json"), "utf8").catch(() => null);
  return own ? new Response(own) : real(u, o);
};

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const json = (code, body) => res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(typeof body === "string" ? body : JSON.stringify(body));
  if (url.pathname === "/api/data") {
    const b = url.searchParams.get("b");
    if (!RAW[b]) return json(400, { error: "unknown file" });
    const own = await readFile(join(ROOT, "data", b + ".local.json"), "utf8").catch(() => null);
    if (own) return json(200, own);
    try {
      const r = await fetch(`https://raw.githubusercontent.com/AndriyShk/xomarket-board/data/${RAW[b]}?t=${Date.now()}`);
      if (!r.ok) throw new Error(r.status);
      const text = await r.text();
      writeFile(join(ROOT, "data", b + ".json"), text).catch(() => {});
      return json(200, text);
    } catch { return readFile(join(ROOT, "data", b + ".json"), "utf8").then((t) => json(200, t), () => json(502, { error: "unavailable" })); }
  }
  if (url.pathname === "/api/stakes") {
    const out = { code: 200, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { json(this.code, b); } };
    return stakes({ query: Object.fromEntries(url.searchParams) }, out);
  }
  if (url.pathname === "/api/nudge") return json(200, { started: false });
  if (url.pathname === "/api/price") {
    const ask = (t) => fetch(`https://orderbooks.xo.market/price?token_id=${t}&side=SELL`).then((r) => r.json()).then((j) => Number(j.price));
    try { const [up, down] = await Promise.all([ask(url.searchParams.get("up")), ask(url.searchParams.get("down"))]); return json(200, { up, down }); }
    catch { return json(502, { error: "unavailable" }); }
  }
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  // the same addresses as vercel.json
  if (path === "/") { res.writeHead(307, { Location: "/markets" + url.search }).end(); return; }
  if (/^\/(markets|convictions|stats|contests(\/[\w-]+)?)\/?$/.test(path)) path = "/index.html";
  else if (/^\/pulse(\/contests\/[\w-]+)?\/?$/.test(path)) path = "/index.html";
  const file = join(ROOT, path.endsWith("/") ? path + "index.html" : path);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" }).end(body);
  } catch { res.writeHead(404).end("Not found"); }
}).listen(PORT, () => console.log(`XO Board on http://localhost:${PORT}`));
