// Keeps a daily record of what every open market was priced at, and who won once it closed: XO keeps no such history.
// It is there to answer, later on, how often a market priced at 70% really comes true. Nothing on the site shows it yet.
// Markets only: convictions aren't priced by an order book, and Pulse rounds last five minutes.
// Usage: node scripts/prices.mjs   → data/stats/prices.json (does nothing if the last pass was under an hour ago)
//
// days: every UTC day recorded (as days since 1970)
// markets: id -> { c: category, e: closing time (s), p: [[day, price, spread], …], r, at, g }
//   p      first outcome's price and the gap between the best bid and ask, both in tenths of a cent (735 = 73.5¢);
//          a day is left out when nothing changed: the last entry still holds. spread null = one side of the book is empty.
//          The price is the middle of the book, so with a wide spread it means little.
//   r      1 the first outcome won, 0 it lost, -1 closed without a winner; missing while it is open. at: when (s)
//   g      its event, so that markets which decide each other can be told apart from independent ones
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";

const API = "https://api-mainnet.xo.market/api", BOOKS = "https://orderbooks.xo.market";
const DIR = new URL("../data/stats/", import.meta.url), FILE = new URL("prices.json", DIR), TMP = new URL("prices.json.tmp", DIR);
const EVERY = 55 * 6e4, CLOSED_MAX = 150; // closed markets looked up per pass
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url, body) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { "user-agent": "xomarket-board", ...(body && { "content-type": "application/json" }) }, signal: AbortSignal.timeout(20e3) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (i >= 2) throw new Error(`${url}: ${e.message}`); await sleep(1500 * (i + 1)); }
  }
}

// a record that can't be read stops the run here, before anything could be written over it
let rec = { at: 0, days: [], markets: {} };
try { rec = JSON.parse(await readFile(FILE, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
const now = Date.now(), day = Math.floor(now / 864e5);
if (now - rec.at < EVERY && rec.days.includes(day)) { console.log("Prices: recorded less than an hour ago"); process.exit(0); }

// ---------- what is open, and at what price ----------
const open = new Map();
for (let page = 1; page <= 100; page++) {
  const d = await getJSON(`${API}/markets?marketScope=onlyClob&statuses=ACTIVE&page=${page}&take=50`);
  if (!Array.isArray(d.data)) throw new Error("the market list came back empty");
  for (const m of d.data) if (m.type !== 3 && m.outcomes && m.outcomes.length === 2) open.set(String(m.id), m);
  if (!d.meta || !d.meta.hasNextPage) break;
  await sleep(120);
}
if (!open.size) throw new Error("no open markets");
// the first pass of a day records every market; later ones only those not seen before
const fresh = [...open].filter(([id]) => !rec.days.includes(day) || !rec.markets[id]);
const first = (m) => m.outcomes.find((o) => o.index === 0) || m.outcomes[0];
let changed = 0;
for (let i = 0; i < fresh.length; i += 100) {
  const part = fresh.slice(i, i + 100), gaps = await getJSON(`${BOOKS}/spreads`, part.map(([, m]) => ({ token_id: first(m).outcomeTokenId })));
  for (const [id, m] of part) {
    const k = (rec.markets[id] ??= { p: [] }), gap = gaps[first(m).outcomeTokenId];
    k.c = (m.categoryPath && m.categoryPath[0] && m.categoryPath[0].name) || "OTHER";
    k.e = Math.floor(Date.parse(m.expiresAt) / 1000);
    const price = Math.round(Number(first(m).currentPrice) / 1000), spread = Number(gap) > 0 ? Math.round(Number(gap) * 1000) : null, last = k.p[k.p.length - 1];
    if (!last || last[1] !== price || last[2] !== spread) { k.p.push([day, price, spread]); changed++; }
  }
  await sleep(120);
}
if (!rec.days.includes(day)) rec.days.push(day);

// ---------- who won ----------
// a market that has left the open list is looked up by itself; one that is only paused stays as it is
let done = 0;
const gone = Object.entries(rec.markets).filter(([id, k]) => k.r == null && !open.has(id)).sort((a, b) => a[1].e - b[1].e).slice(0, CLOSED_MAX);
for (const [id, k] of gone) {
  let m; try { m = await getJSON(`${API}/markets/${id}`); m = m.data || m; } catch (e) { console.log(`market ${id} skipped: ${e.message}`); continue; }
  if (m.status === "CLOSED" || m.status === "RESOLVED") {
    const at = Date.parse(m.resolvedAt), won = m.winningOutcome;
    if (won || now - at > 3 * 864e5) { k.r = won ? (won.index === 0 ? 1 : 0) : -1; k.at = Math.floor((at || now) / 1000); k.g = m.rootEventSlug || m.eventSlug || ""; done++; }
  }
  await sleep(120);
}

rec.at = now;
await mkdir(DIR, { recursive: true });
await writeFile(TMP, JSON.stringify(rec));
await rename(TMP, FILE);
const all = Object.values(rec.markets);
console.log(`Prices: ${open.size} open markets, ${fresh.length} read, ${changed} new prices, ${done} of ${gone.length} closed ones settled; ${rec.days.length} days on record, ${all.filter((k) => k.r === 0 || k.r === 1).length} markets with a winner, ${Math.round((Date.now() - now) / 1000)} s`);
