// The Stats tab's numbers: how many accounts XO has, the USDC on XO's chain, the open markets, today's liquidity pools.
// Plus who is up and who is down (public profiles, no bots) and the day's biggest stakes, from what the boards collect.
// The rest comes from public pages of XO's API and its block explorer. XO keeps no history of these, so each run
// also updates today's row in `days`; that is what the growth figures are made of.
// Usage: node scripts/stats.mjs   → data/stats/days.json, data/stats/live.json
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { biggest, feed, isStake, kindName, position, row, shown, trade } from "./position.mjs";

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
// Per day = the whole budget over the program's days: XO's own daily figure for Pulse starts near zero at 00:00 UTC and climbs
const num = (x) => (x == null ? null : Number(x));
export const slimPool = (p) => {
  const side = (s) => s && s.budgetTotal != null ? { on: !!s.active, day: s.durationDays ? num(s.budgetTotal) / s.durationDays : num(s.dailyRate ?? s.dailyPool), total: num(s.budgetTotal), left: num(s.budgetRemaining), paid: num(s.distributed), from: s.programStartsAtMs, to: s.programEndsAtMs } : null;
  const m = p.market, r = p.usdc || p.cp || {};
  return { id: m.id, t: m.title, c: m.category, s: m.rootEventSlug || m.eventSlug || "", i: m.imageUrl || "", y: m.type, usdc: side(p.usdc), cp: side(p.cp), dist: num(r.maxDistanceCents), rest: num(r.minOrderRestSeconds), min: num(r.minOrderSizeShares) };
};

// ---------- traders as a group ----------
// The boards keep every day's results per trader (maco/state.json, pulse/state.json); private profiles, market makers and
// bots are already out of them. Whole days only. A result is what positions closed in the period made or lost.
const WEEKS = [7, 28, 56], EDGES = [-100, -10, -1, 1, 10, 100]; // EDGES: the steps of the results chart, in dollars
async function groupTraders() {
  const states = await Promise.all([board("maco/state"), board("pulse/state")]), [maco, pulse] = states.map((x) => x.days);
  // each board drops the private profiles it knows of; one board can know before the other
  const hidden = (u) => states.some((s) => { const x = s.users[u.toLowerCase()]; return x && (x.p || x.bot); });
  const who = [], index = new Map(); // everyone named: [name, avatar, colour]; the lists point into it
  const person = (k, u) => { if (!index.has(k)) { const x = states.map((s) => s.meta[u]).find(Boolean) || []; index.set(k, who.push([u, x[0] || "", x[2] || ""]) - 1); } return index.get(k); };
  const dayAt = (i) => new Date(Date.parse(today) - i * 864e5).toISOString().slice(0, 10); // 1 = yesterday
  const rowsOf = (d, b) => ((b === "p" ? pulse[d] : (maco[d] || {})[b]) || []).filter((r) => !hidden(r[0]));
  const collect = (boards, from, to) => { // username -> [result, days seen, name]
    const all = new Map();
    for (let i = from; i <= to; i++) {
      const seen = new Set();
      for (const b of boards) for (const r of rowsOf(dayAt(i), b)) { const k = r[0].toLowerCase(), a = all.get(k) || [0, 0, r[0]]; a[0] += r[1]; if (!seen.has(k)) { seen.add(k); a[1]++; } all.set(k, a); }
    }
    return all;
  };
  const res = {};
  for (const [name, boards] of Object.entries({ all: ["m", "c", "p"], m: ["m"], c: ["c"], p: ["p"] })) {
    res[name] = {
      daily: Array.from({ length: Math.max(...WEEKS) }, (_, i) => { const d = dayAt(Math.max(...WEEKS) - i); return [d, new Set(boards.flatMap((b) => rowsOf(d, b).map((r) => r[0].toLowerCase()))).size]; }),
    };
    for (const n of WEEKS) {
      const people = collect(boards, 1, n), all = [...people.values()], pnl = all.map((a) => a[0]).sort((a, b) => b - a), won = pnl.filter((x) => x > 0.005);
      const top = Math.max(1, Math.round(pnl.length / 10)), gains = won.reduce((s, x) => s + x, 0), mid = pnl.length >> 1;
      res[name][n] = {
        list: [...people].map(([k, a]) => [person(k, a[2]), Math.round(a[0] * 100) / 100]).sort((a, b) => b[1] - a[1]),
        n: pnl.length, before: 2 * n <= Math.max(...WEEKS) ? collect(boards, n + 1, 2 * n).size : null,
        up: won.length, down: pnl.filter((x) => x < -0.005).length,
        median: pnl.length ? Math.round((pnl.length % 2 ? pnl[mid] : (pnl[mid - 1] + pnl[mid]) / 2) * 100) / 100 : null,
        top, topShare: gains ? Math.round((pnl.slice(0, top).filter((x) => x > 0).reduce((s, x) => s + x, 0) / gains) * 1000) / 1000 : null,
        steps: EDGES.concat(Infinity).map((hi, i) => pnl.filter((x) => x < hi && x >= (i ? EDGES[i - 1] : -Infinity)).length),
        once: all.filter((a) => a[1] === 1).length,
      };
    }
  }
  res.who = who;
  return res;
}

// ---------- the biggest stakes ----------
// The most one trader had on one outcome at once over the last 24 hours, even if they have sold since. Markets come from
// the traders' own feeds, because a buy that was a limit order is in no market's feed; convictions from the trades maco.mjs
// keeps (`fills`), Pulse from its settled rounds. Private profiles (their feeds are empty) and bots are left out.
// live.json carries what api/stakes.mjs needs to add the trades made since: the stakes with what is still held, and whom to ask.
const STAKES = 15, LIVE = 80, BUSY = 150; // more trades than BUSY in a day is a bot that isn't known as one yet
const ask = (path) => getJSON(API + path).catch((e) => { if (/HTTP 404/.test(e.message)) return null; throw e; }); // renamed or deleted
async function stakes() {
  const [maco, pulse] = await Promise.all([board("maco/state"), board("pulse/state")]), from = now - 864e5, week = now - 7 * 864e5;
  const all = [], busy = [], people = [], fills = (maco.fills || []).filter((f) => f[0] > from), who = new Set();
  let sum = 0;
  // whoever bought or sold in the last day, or had a result in the last week
  const recent = new Set(fills.map((f) => f[1]));
  for (const [k, u] of Object.entries(maco.users)) if (Object.values(u.ev || {}).some((e) => e[0] > week)) recent.add(k);
  const queue = [...recent].filter((k) => maco.users[k] && !maco.users[k].p && !maco.users[k].bot);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let k; (k = queue.shift()); ) {
      const u = maco.users[k], trades = await feed(ask, u.u, from);
      if (trades.length > BUSY) { busy.push(k); continue; }
      people.push({ u: u.u, a: u.a, c: u.c });
      const mine = new Map();
      for (const f of trades.reverse()) {
        const { t, buy, n, px } = f, key = `${f.a.marketId}|${f.o}`;
        if (!mine.has(key)) mine.set(key, row(u, f));
        trade(mine.get(key).x, t, buy, n, px);
        if (buy && px > 0.02 && px < 0.98) { sum += n * px; who.add(k); }
      }
      all.push(...mine.values());
    }
  }));
  const conv = new Map();
  for (const [t, k, b, id, o, usd, shares] of fills.filter((f) => f[2] === "c").sort((a, b) => a[0] - b[0])) {
    const u = maco.users[k], m = maco.markets[id] || {}, key = `${k}|${id}|${o}`, px = Math.abs(usd / shares);
    if (!u || u.p || u.bot || busy.includes(k)) continue;
    if (!conv.has(key)) conv.set(key, { u: u.u, a: u.a, c: u.c, b, id, o, t: m.t || "", i: m.i || "", s: (maco.ev || {})[id] || m.s || "", e: "", x: position() });
    trade(conv.get(key).x, t, usd > 0, Math.abs(shares), px);
    if (usd > 0 && px > 0.02 && px < 0.98) { sum += usd; who.add(k); }
  }
  all.push(...conv.values());
  for (const [k, s] of Object.entries(pulse.users)) if (!s.p) for (const [id, [sec, , stake, kind]] of Object.entries(s.r)) {
    if (sec * 1000 <= from || !(stake > 0)) continue;
    sum += stake; who.add(k);
    all.push({ u: s.u, a: s.a, c: s.c, b: "p", id: +id, o: "", t: kindName(kind), x: { ...position(), p: stake, px: 0.5, at: sec * 1000, q: 1, c: stake } });
  }
  const top = all.filter((r) => r.x.p >= 1 && isStake(r.x)).sort((a, b) => biggest(a.x, b.x)).slice(0, LIVE);
  await mkdir(DIR, { recursive: true });
  await writeFile(new URL("live.json", DIR), JSON.stringify({ at: now, stakes: top, people }));
  return { stakes: top.slice(0, STAKES).map(shown), staked: [Math.round(sum), who.size] };
}

// ---------- who is on a run ----------
// The longest run still going: days traded in a row that each made $1 or more, the last of them within a week.
async function bestStreak() {
  const states = await Promise.all([board("maco/state"), board("pulse/state")]), [maco, pulse] = states.map((x) => x.days), days = new Map();
  const hidden = (u) => states.some((s) => { const x = s.users[u.toLowerCase()]; return x && (x.p || x.bot); });
  for (const d of new Set([...Object.keys(maco), ...Object.keys(pulse)])) {
    if (d >= today) continue; // today isn't over
    for (const r of [...((maco[d] || {}).m || []), ...((maco[d] || {}).c || []), ...(pulse[d] || [])]) { if (hidden(r[0])) continue; const x = days.get(r[0]) || {}; x[d] = (x[d] || 0) + r[1]; days.set(r[0], x); }
  }
  const week = new Date(Date.parse(today) - 7 * 864e5).toISOString().slice(0, 10);
  let best = null;
  for (const [u, x] of days) {
    const seen = Object.keys(x).sort().reverse();
    if (seen[0] < week) continue;
    let n = 0, sum = 0;
    for (const d of seen) { if (x[d] < 1) break; n++; sum += x[d]; }
    if (n > 1 && (!best || n > best[1] || (n === best[1] && sum > best[2]))) best = [u, n, Math.round(sum * 100) / 100];
  }
  return best;
}

// each source on its own: one that fails keeps its last figures, the rest still update
const out = { ...old };
for (const k of ["tx", "txTotal", "wins"]) delete out[k]; // shown at first, then dropped
const part = async (name, fn) => { try { await fn(); } catch (e) { console.log(`${name} skipped: ${e.message}`); } };
await Promise.all([
  part("accounts", async () => { const a = await countAccounts(old.lastN); out.users = Math.max(a.id, old.users || 0); out.lastN = Math.max(a.n, old.lastN || 0); }),
  part("usdc", async () => { const t = await getJSON(`${CHAIN}/tokens/${USDC}`); out.usdc = Math.round(Number(t.total_supply) / 10 ** Number(t.decimals)); out.holders = Number(t.holders_count); }),
  part("markets", async () => { const d = await board("maco/days"); out.open = [d.m.open, d.c.open, d.m.events || null]; }),
  part("stakes", async () => { Object.assign(out, await stakes()); }),
  part("streak", async () => { out.streak = await bestStreak(); }),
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
console.log(`Stats: ${out.users} accounts, $${out.usdc} USDC on ${out.holders} addresses, ${(out.open || [0])[0]} open markets, ${(out.stakes || []).length} biggest stakes, ${(out.pools || []).filter((p) => (p.usdc && p.usdc.on) || (p.cp && p.cp.on)).length} of ${(out.pools || []).length} pools live ($${sum("usdc")} and ${sum("cp")} CP a day), ${Math.round((Date.now() - now) / 1000)} s`);
