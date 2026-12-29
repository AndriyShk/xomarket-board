// The Stats tab's numbers: how many accounts XO has, the USDC on XO's chain, the open markets, today's liquidity pools.
// Plus how traders do as a group (no names in it) and the biggest wins, from the boards' own day-by-day results.
// The rest comes from public pages of XO's API and its block explorer. XO keeps no history of these, so each run
// also updates today's row in `days`; that is what the growth figures are made of.
// Usage: node scripts/stats.mjs   → data/stats/days.json
import { mkdir, readFile, writeFile } from "node:fs/promises";

const API = "https://api-mainnet.xo.market/api", CHAIN = "https://explorer-mainnet.xo.market/api/v2";
const USDC = "0x80c12230ce677e6f304027a14780Edd2A829ab0c"; // Bridged USDC (XO)
const DIR = new URL("../data/stats/", import.meta.url), FILE = new URL("days.json", DIR);
const KEEP = 400; // days of history

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": "xomarket-board" }, signal: AbortSignal.timeout(20e3) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (i >= 2) throw new Error(`${url}: ${e.message}`); await sleep(1500 * (i + 1)); }
  }
}

const now = Date.now(), today = new Date(now).toISOString().slice(0, 10);
const board = async (f) => JSON.parse(await readFile(new URL(`../data/${f}.json`, import.meta.url), "utf8")); // the boards' files, built just before
let old = {};
try { old = JSON.parse(await readFile(FILE, "utf8")); } catch {} // the first run has none

// ---------- accounts ----------
// XO publishes no count. Ids go up by one, and a new account is called xouser<n>, n running just as evenly: the id of
// the newest one that search finds is the number of accounts ever made (idle ones and bots included).
// `find("668")` asks for xouser668NN. Search shows at most 50 names, enough to know whether that hundred has started.
async function find(prefix, rest) {
  const d = await getJSON(`${API}/search?q=xouser${prefix}&take=50`), re = new RegExp(`^xouser${prefix}\\d{${rest}}$`);
  await sleep(550); // search allows 120 requests a minute
  return ((d.data && d.data.profiles) || []).filter((p) => re.test(p.username)).map((p) => ({ id: Number(p.id), n: Number(p.username.slice(6)) }));
}
async function countAccounts(lastN) {
  const has = async (h) => (await find(h, 2)).length > 0;
  let lo = Math.floor((lastN || 60000) / 100), step = 1, hi;
  for (;;) { // ahead in growing steps until there is nothing, then halve the gap
    if (await has(lo + step)) { lo += step; step *= 2; } else { hi = lo + step; break; }
    if (step > 4096) throw new Error("accounts: no end in sight");
  }
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (await has(mid)) lo = mid; else hi = mid; }
  for (let d = 9; d >= 0; d--) {
    const top = (await find(`${lo}${d}`, 1)).sort((a, b) => b.n - a.n)[0];
    if (top) return top;
  }
  throw new Error("accounts: none found");
}

// ---------- liquidity pools ----------
// XO's list also has pools that are over; `active` says which still pay. Amounts are per day.
const num = (x) => (x == null ? null : Number(x));
export const slimPool = (p) => {
  const side = (s) => s && s.budgetTotal != null ? { on: !!s.active, day: num(s.dailyRate ?? s.dailyPool), total: num(s.budgetTotal), left: num(s.budgetRemaining), paid: num(s.distributed), from: s.programStartsAtMs, to: s.programEndsAtMs } : null;
  const m = p.market, r = p.usdc || p.cp || {};
  return { id: m.id, t: m.title, c: m.category, s: m.rootEventSlug || m.eventSlug || "", i: m.imageUrl || "", y: m.type, usdc: side(p.usdc), cp: side(p.cp), dist: num(r.maxDistanceCents), rest: num(r.minOrderRestSeconds), min: num(r.minOrderSizeShares) };
};

// ---------- traders as a group ----------
// The boards keep every day's results per trader (maco/state.json, pulse/state.json); private profiles, market makers and
// bots are already out of them. Whole days only. A result is what positions closed in the period made or lost.
const WEEKS = [7, 28, 56], EDGES = [-100, -10, -1, 1, 10, 100]; // EDGES: the steps of the results chart, in dollars
async function groupTraders() {
  const [maco, pulse] = (await Promise.all([board("maco/state"), board("pulse/state")])).map((x) => x.days);
  const dayAt = (i) => new Date(Date.parse(today) - i * 864e5).toISOString().slice(0, 10); // 1 = yesterday
  const rowsOf = (d, b) => (b === "p" ? pulse[d] : (maco[d] || {})[b]) || [];
  const collect = (boards, from, to) => { // username -> [result, days seen]
    const all = new Map();
    for (let i = from; i <= to; i++) {
      const seen = new Set();
      for (const b of boards) for (const r of rowsOf(dayAt(i), b)) { const k = r[0].toLowerCase(), a = all.get(k) || [0, 0]; a[0] += r[1]; if (!seen.has(k)) { seen.add(k); a[1]++; } all.set(k, a); }
    }
    return all;
  };
  const res = {};
  for (const [name, boards] of Object.entries({ all: ["m", "c", "p"], m: ["m"], c: ["c"], p: ["p"] })) {
    res[name] = {
      daily: Array.from({ length: Math.max(...WEEKS) }, (_, i) => { const d = dayAt(Math.max(...WEEKS) - i); return [d, new Set(boards.flatMap((b) => rowsOf(d, b).map((r) => r[0].toLowerCase()))).size]; }),
    };
    for (const n of WEEKS) {
      const all = [...collect(boards, 1, n).values()], pnl = all.map((a) => a[0]).sort((a, b) => b - a), won = pnl.filter((x) => x > 0.005);
      const top = Math.max(1, Math.round(pnl.length / 10)), gains = won.reduce((s, x) => s + x, 0), mid = pnl.length >> 1;
      res[name][n] = {
        n: pnl.length, before: 2 * n <= Math.max(...WEEKS) ? collect(boards, n + 1, 2 * n).size : null,
        up: won.length, down: pnl.filter((x) => x < -0.005).length,
        median: pnl.length ? Math.round((pnl.length % 2 ? pnl[mid] : (pnl[mid - 1] + pnl[mid]) / 2) * 100) / 100 : null,
        top, topShare: gains ? Math.round((pnl.slice(0, top).filter((x) => x > 0).reduce((s, x) => s + x, 0) / gains) * 1000) / 1000 : null,
        steps: EDGES.concat(Infinity).map((hi, i) => pnl.filter((x) => x < hi && x >= (i ? EDGES[i - 1] : -Infinity)).length),
        once: all.filter((a) => a[1] === 1).length,
      };
    }
  }
  return res;
}

// ---------- the biggest wins ----------
// What one trader locked in on one market (or Pulse round) in one day; the boards list the same traders by name.
// Rebuilt every time, so a profile that has gone private drops out here as it does there.
const WINS = 15, WIN_DAYS = 56;
async function biggestWins() {
  const [maco, pulse] = await Promise.all([board("maco/state"), board("pulse/state")]), from = new Date(Date.parse(today) - (WIN_DAYS - 1) * 864e5).toISOString().slice(0, 10), all = [];
  for (const [d, x] of Object.entries(maco.days)) for (const b of ["m", "c"]) for (const r of x[b] || []) all.push({ u: r[0], d, b, p: r[6], id: r[7] });
  for (const [d, rows] of Object.entries(pulse.days)) for (const r of rows) all.push({ u: r[0], d, b: "p", p: r[7] });
  const top = all.filter((w) => w.d >= from && w.p > 0).sort((a, b) => b.p - a.p).slice(0, WINS), known = new Map((old.wins || []).filter((w) => w.id && w.s).map((w) => [w.id, w]));
  for (const w of top) {
    [w.a, w.v, w.c] = (w.b === "p" ? pulse : maco).meta[w.u] || ["", 0, ""];
    if (w.b === "p") { w.t = "BTC 5min Pulse"; continue; }
    const k = known.get(w.id) || await getJSON(`${API}/markets/${w.id}`).then((m) => { m = m.data || m; return { t: m.title, i: m.imageUrl || "", s: m.rootEventSlug || m.eventSlug || "" }; });
    w.t = k.t; w.i = k.i; w.s = k.s;
  }
  return top;
}

// each source on its own: one that fails keeps its last figures, the rest still update
const out = { ...old };
delete out.tx; delete out.txTotal; // shown at first, then dropped
const part = async (name, fn) => { try { await fn(); } catch (e) { console.log(`${name} skipped: ${e.message}`); } };
await Promise.all([
  part("accounts", async () => { const a = await countAccounts(old.lastN); out.users = Math.max(a.id, old.users || 0); out.lastN = Math.max(a.n, old.lastN || 0); }),
  part("usdc", async () => { const t = await getJSON(`${CHAIN}/tokens/${USDC}`); out.usdc = Math.round(Number(t.total_supply) / 10 ** Number(t.decimals)); out.holders = Number(t.holders_count); }),
  part("markets", async () => { const d = await board("maco/days"); out.open = [d.m.open, d.c.open]; }),
  part("wins", async () => { out.wins = await biggestWins(); }),
  part("traders", async () => { out.traders = await groupTraders(); }),
  part("pools", async () => {
    const d = await getJSON(`${API}/public/liquidity-rewards/earning-pools`);
    const was = old.pools || [], got = d.data.map((p) => ({ ...slimPool(p), seen: now }));
    // Pulse's pool drops off XO's list for some seconds between two rounds: the one seen last stands in for it
    if (!got.some((p) => p.y === 3)) got.unshift(...was.filter((p) => p.y === 3 && now - p.seen < 30 * 6e4));
    // several markets of one event can share its title: which option the pool is on ("APPLE") comes with the event
    const names = old.names || {};
    for (const p of got) {
      if (p.y !== 3 && p.s && names[p.id] == null) {
        const e = (await getJSON(`${API}/v1/events/slug/${encodeURIComponent(p.s)}`)).data || {};
        for (const x of [...(e.markets || []), ...(e.subEvents || []).flatMap((s) => s.markets || [])]) if (x.market.id === p.id) names[p.id] = (e.markets || []).length > 1 || (e.subEvents || []).length ? x.groupTitle || "" : "";
        names[p.id] ??= "";
      }
    }
    out.names = Object.fromEntries(got.filter((p) => names[p.id] != null).map((p) => [p.id, names[p.id]]));
    out.pools = got;
  }),
]);
const sum = (k) => Math.round((out.pools || []).reduce((s, p) => s + (p[k] && p[k].on ? p[k].day || 0 : 0), 0) * 100) / 100;
const days = new Map((old.days || []).map((x) => [x.d, x]));
days.set(today, { d: today, users: out.users, usdc: out.usdc, holders: out.holders, poolUsdc: sum("usdc"), poolCp: sum("cp") });
out.days = [...days.values()].sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-KEEP);
out.updatedAt = Date.now();
await mkdir(DIR, { recursive: true });
await writeFile(FILE, JSON.stringify(out));
console.log(`Stats: ${out.users} accounts, $${out.usdc} USDC on ${out.holders} addresses, ${(out.open || [0])[0]} open markets, ${(out.wins || []).length} biggest wins, ${(out.pools || []).filter((p) => (p.usdc && p.usdc.on) || (p.cp && p.cp.on)).length} of ${(out.pools || []).length} pools live ($${sum("usdc")} and ${sum("cp")} CP a day), ${Math.round((Date.now() - now) / 1000)} s`);
