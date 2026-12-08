// Builds data/moves/feed.json, the Big moves block's data: XO Market's big money moves.
//   stake: one trader putting a lot into one outcome of one market (their fills within GAP of each other add up)
//   sell:  the same, selling
//   win:   a big locked-in profit (a sale or a payout on markets and convictions, a settled Pulse round)
// Stakes and sells come from XO's public trade feeds. Wins are read from the two sister boards, which already
// work out every trader's profit: scripts/maco.mjs (markets, convictions) and scripts/pulse.mjs (Pulse), which run
// just before this in the same workflow, so XO is not asked for the same thing twice.
// Private profiles never appear, and neither do market-making bots.
// Usage: node scripts/moves.mjs   (Node 18+, no dependencies; run maco.mjs and pulse.mjs first for the wins)
import { writeFile, readFile, rename, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const API = "https://api-mainnet.xo.market/api";
const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const CONFIG = path("../config/moves.json");
const STATE = path("../data/moves/state.json");
const OUT = path("../data/moves/feed.json");
const DAY = 864e5, MIN = 6e4;
const GAP = 30 * MIN; // fills by the same trader in the same outcome this close together are one move
const SEED = 7 * DAY; // how far back a market is read the first time it is seen
const BOT_TRADES = 150; // more trades than this in one UTC day is a bot
const PRIVATE_EVERY = 6 * 36e5; // a whale's profile is checked for privacy this often
const SISTERS = { maco: path("../data/maco/state.json"), pulse: path("../data/pulse/state.json") }; // built just before, in the same run

class Abort extends Error {}

// XO allows 100 requests per 10 s; stay well under it
let slot = 0, requests = 0;
async function pace() {
  const now = Date.now();
  slot = Math.max(slot + 125, now);
  if (slot > now) await new Promise((ok) => setTimeout(ok, slot - now));
}
// anything that isn't data aborts the run, so an outage never turns into "nothing happened"
async function getJSON(url, tries = 5) {
  let last = "";
  for (let i = 0; i < tries; i++) {
    try {
      await pace();
      requests++;
      const r = await fetch(url, { headers: { "User-Agent": "xomarket-board" }, signal: AbortSignal.timeout(20000) });
      if (r.status === 404) return null;
      if (r.status === 403 || (r.ok && !(r.headers.get("content-type") || "").includes("json"))) throw new Abort(`Blocked by XO/Cloudflare (HTTP ${r.status})`);
      if (r.ok) return await r.json();
      last = `HTTP ${r.status}`;
      if (r.status === 429) { slot = Math.max(slot, Date.now() + 11000); continue; }
    } catch (e) {
      if (e instanceof Abort) throw e;
      last = e.message;
    }
    await new Promise((ok) => setTimeout(ok, 1500 * 2 ** i));
  }
  throw new Abort(`Giving up on ${url}: ${last}`);
}
const pool = async (items, n, fn) => {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
};
// XO opens a market at /event/<its event's slug>, which is not the market's own slug (that one gives XO's 404).
// The event's slug comes with a market's own record: asked once per market shown, then kept (`ev`, "" if XO has none).
async function eventSlugs(ids, ev) {
  const need = ids.filter((id) => !(id in ev)).slice(0, 150);
  await pool(need, 4, async (id) => {
    try { const d = await getJSON(`${API}/markets/${id}`, 2); const m = d && (d.data || d); ev[id] = (m && (m.rootEventSlug || m.eventSlug)) || ""; }
    catch (e) { if (e instanceof Abort && /^Blocked/.test(e.message)) throw e; } // not answered: asked again next run
  });
}
const r2 = (x) => Math.round(x * 100) / 100;
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const avatarOf = (url) => (url || "").replace("https://pbs.twimg.com/profile_images/", "");
async function write(file, value) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file + ".tmp", JSON.stringify(value));
  await rename(file + ".tmp", file);
}

const cfg = JSON.parse(await readFile(CONFIG, "utf8"));
const now = Date.now();
const keepFrom = now - (cfg.keepDays || 30) * DAY;
const EXCLUDE = new Set((cfg.exclude || []).map((u) => u.toLowerCase()));

// ---------- state ----------
// last: feed -> newest activity id read (feeds: "c" convictions, "m<id>" a market, "p<id>" a Pulse round)
// vol: market id -> volume when its feed was last read (a feed is read again only when this moves)
// agg: open runs of fills, key -> { id, usd, sh, at, t, n }
// moves: id -> move (see out below); users: key -> [name, avatar, verified, colour]
// markets: id -> [title, slug, image, board]; count: day -> { user: trades }; bots: user -> 1
// priv: user -> [private 0/1, checked ms]
let state = { last: {}, vol: {}, agg: {}, moves: {}, users: {}, markets: {}, count: {}, bots: {}, priv: {}, pscan: 0, ev: {} };
try { state = { ...state, ...JSON.parse(await readFile(STATE, "utf8")) }; } catch (e) { if (e.code !== "ENOENT") throw e; }

function meet(u) { // a trader seen in a feed: their key, or null for nobody / excluded
  if (!u || !u.username) return null;
  const key = u.username.toLowerCase();
  if (EXCLUDE.has(key)) return null;
  state.users[key] = [u.username, avatarOf(u.profilePictureUrl), u.verified ? 1 : 0, u.roosterColor || ""];
  return key;
}
const limit = (kind, b) => (cfg[kind === "win" ? "win" : "stake"] || {})[b] || 100;

// one fill: add it to its run, and the run becomes (or grows) a move once it is big enough
function fill(b, mid, a) {
  if (a.activityType !== "USER_TRADE") return;
  const key = meet(a.user);
  if (!key) return;
  const t = Date.parse(a.executedAt || a.createdAt), day = dayKey(t);
  const c = (state.count[day] ??= {});
  // market-making bots trade markets all day; busy Pulse traders split a stake into many fills, so Pulse is not counted
  if (b !== "p" && (c[key] = (c[key] || 0) + 1) > BOT_TRADES) state.bots[key] = 1;
  const side = a.positionType === "SELL" ? "sell" : "stake";
  const usd = Number(a.volumeInUSD) || 0, sh = Number(a.shareAmount) / 1e6 || 0;
  const o = (a.outcome && a.outcome.title) || "";
  const k = `${key}|${b}|${mid}|${a.outcome ? a.outcome.index : ""}|${side}`;
  let g = state.agg[k];
  if (!g || t - g.t > GAP || g.t - t > GAP) g = state.agg[k] = { id: `${side === "sell" ? "x" : "s"}:${b}:${mid}:${key}:${t}`, usd: 0, sh: 0, at: t, t, n: 0 };
  g.usd += usd; g.sh += sh; g.n++; g.at = Math.min(g.at, t); g.t = Math.max(g.t, t);
  const px = g.sh ? Math.round((g.usd / g.sh) * 1000) / 1000 : 0;
  // at 98¢ or more (or 2¢ or less) on average almost nothing is at stake: settling up, or money going round
  // between accounts (volume farming for a contest), never a big move
  if (g.usd >= limit(side, b) && px > 0.02 && px < 0.98) state.moves[g.id] = { id: g.id, k: side, b, u: key, mid: +mid, o, usd: r2(g.usd), px, n: g.n, at: g.at, t: g.t };
  else delete state.moves[g.id];
}

// read a feed newest first down to what was read last time (or SEED back, the first time)
async function readFeed(feed, url, b, midOf, maxPages = 20) {
  const last = state.last[feed] || 0;
  let newest = last;
  const got = [];
  outer: for (let page = 1; page <= maxPages; page++) {
    const d = await getJSON(`${url}${url.includes("?") ? "&" : "?"}page=${page}&take=50`);
    if (!d || !d.data || !d.data.length) break;
    for (const a of d.data) {
      if (a.id <= last) break outer;
      if (!last && Date.parse(a.executedAt || a.createdAt) < now - SEED) break outer;
      newest = Math.max(newest, a.id);
      got.push(a);
    }
    if (!d.meta || !d.meta.hasNextPage) break;
  }
  got.sort((x, y) => x.id - y.id).forEach((a) => fill(b, midOf(a), a));
  state.last[feed] = newest;
  return got.length;
}

// ---------- 1. markets: each open market's trade feed, read when its volume has moved ----------
const open = new Map();
for (let page = 1; page <= 60; page++) {
  const d = await getJSON(`${API}/markets?marketScope=onlyClob&statuses=ACTIVE&page=${page}&take=50`);
  if (!d || !d.data) throw new Abort("Market list came back empty");
  for (const m of d.data) if (m.type !== 3) open.set(m.id, m);
  if (!d.meta || !d.meta.hasNextPage) break;
}
const busy = [...open.values()].filter((m) => Number(m.totalVolumeInUSD || 0) !== state.vol[m.id]);
let fills = 0;
await pool(busy, 4, async (m) => {
  state.markets[m.id] = [m.title, m.slug, m.imageUrl || "", "m"];
  fills += await readFeed(`m${m.id}`, `${API}/markets/${m.id}/activity`, "m", () => m.id);
  state.vol[m.id] = Number(m.totalVolumeInUSD || 0);
});
console.log(`${open.size} open markets, ${busy.length} with new volume`);

// ---------- 2. convictions: one feed for all of them ----------
fills += await readFeed("c", `${API}/markets/activities?marketScope=onlyConviction`, "c", (a) => {
  if (a.market) state.markets[a.market.id] = [a.market.title || "", a.market.slug || "", a.market.imageUrl || "", "c"];
  if (a.market && a.market.eventSlug) state.ev[a.market.id] = a.market.eventSlug;
  return a.market ? a.market.id : 0;
}, 40);

// ---------- 3. Pulse: the rounds since the last run ----------
{
  const rounds = [];
  for (let page = 1; page <= 12; page++) {
    const d = await getJSON(`${API}/markets?marketScope=onlyClobPulse&page=${page}&take=50`);
    if (!d || !d.data || !d.data.length) break;
    rounds.push(...d.data);
    // a page is shuffled inside, so stop only once all of it is older than the last scan (or the seed)
    if (d.data.every((m) => Date.parse(m.createdAt) < Math.max(state.pscan - 20 * MIN, now - SEED)) || !d.meta || !d.meta.hasNextPage) break;
  }
  const todo = rounds.filter((m) => Number(m.totalVolumeInUSD || 0) > 0 && Number(m.totalVolumeInUSD) !== state.vol[m.id]);
  await pool(todo, 4, async (m) => {
    state.markets[m.id] = [`BTC 5m round · ${new Date(Date.parse(m.expiresAt) - 5 * MIN).toISOString().slice(11, 16)} UTC`, "", "", "p"];
    fills += await readFeed(`p${m.id}`, `${API}/markets/${m.id}/activity`, "p", () => m.id, 10);
    state.vol[m.id] = Number(m.totalVolumeInUSD || 0);
  });
  state.pscan = now;
  console.log(`${rounds.length} Pulse rounds listed, ${todo.length} read`);
}

// ---------- 4. wins, from the sister boards ----------
async function sister(file) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return null; }
}
const [maco, pulse] = await Promise.all([sister(SISTERS.maco), sister(SISTERS.pulse)]);
const hidden = new Set(); // private on a sister board: everything of theirs goes
const winTypes = { SELL: "sold", REDEEM: "payout" };
if (maco) {
  for (const [key, s] of Object.entries(maco.users || {})) {
    if (s.bot) state.bots[key] = 1;
    if (s.p) { hidden.add(key); continue; }
    if (s.bot || EXCLUDE.has(key) || !s.ev) continue;
    const runs = {};
    for (const [id, [ms, b, mid, pnl, stake]] of Object.entries(s.ev)) {
      const type = id.split("|")[2];
      const g = (runs[`${b}|${mid}|${type}|${dayKey(ms)}`] ??= { b, mid, type, pnl: 0, stake: 0, n: 0, at: ms, t: ms, o: "" });
      g.pnl += pnl; g.stake += stake; g.n++; g.at = Math.min(g.at, ms); g.t = Math.max(g.t, ms);
      const m = /(?:Sold|Redeemed) [\d.]+ (.+?) shares/.exec(id);
      if (m) g.o = m[1];
    }
    for (const [rk, g] of Object.entries(runs)) {
      if (g.pnl < limit("win", g.b)) continue;
      const id = `w:${g.b}:${g.mid}:${key}:${rk.split("|").slice(2).join(":")}`;
      state.moves[id] = { id, k: "win", via: winTypes[g.type] || "sold", b: g.b, u: key, mid: g.mid, o: g.o, usd: r2(g.stake + g.pnl), pnl: r2(g.pnl), cost: r2(g.stake), n: g.n, at: g.at, t: g.t };
      state.users[key] = [s.u, s.a || "", s.v || 0, s.c || ""];
      const mk = maco.markets && maco.markets[g.mid];
      if (mk) state.markets[g.mid] = [mk.t, mk.s, mk.i || "", g.b];
      if (maco.ev && maco.ev[g.mid]) state.ev[g.mid] = maco.ev[g.mid];
    }
  }
} else console.log("Maco Board's data could not be read: its wins wait for the next run");
if (pulse) {
  for (const [key, s] of Object.entries(pulse.users || {})) {
    if (s.p) { hidden.add(key); continue; }
    if (EXCLUDE.has(key)) continue;
    for (const [rid, [exp, pnl, stake]] of Object.entries(s.r || {})) {
      if (pnl < limit("win", "p")) continue;
      const id = `w:p:${rid}:${key}`;
      state.moves[id] = { id, k: "win", via: "round", b: "p", u: key, mid: +rid, o: "", usd: r2(stake + pnl), pnl: r2(pnl), cost: r2(stake), n: 1, at: exp * 1000, t: exp * 1000 };
      state.users[key] = [s.u, s.a || "", s.v || 0, s.c || ""];
      state.markets[rid] ??= [`BTC 5m round · ${new Date(exp * 1000 - 5 * MIN).toISOString().slice(11, 16)} UTC`, "", "", "p"];
    }
  }
} else console.log("Pulse Board's data could not be read: its wins wait for the next run");

// ---------- 5. who may be shown ----------
// a whale's own profile says whether it is private; asked once per PRIVATE_EVERY (wins come checked by the sisters)
const whales = [...new Set(Object.values(state.moves).filter((m) => m.k !== "win").map((m) => m.u))]
  .filter((u) => !state.bots[u] && !hidden.has(u) && now - ((state.priv[u] || [])[1] || 0) > PRIVATE_EVERY);
await pool(whales, 3, async (u) => {
  const p = await getJSON(`${API}/profiles/${encodeURIComponent(state.users[u] ? state.users[u][0] : u)}`, 3).catch((e) => { if (e instanceof Abort && /Blocked/.test(e.message)) throw e; return undefined; });
  if (p === undefined) return; // a hiccup: ask again next run
  state.priv[u] = [!p || p.isPrivate ? 1 : 0, now];
});
const shown = (m) => !state.bots[m.u] && !hidden.has(m.u) && !EXCLUDE.has(m.u) && (m.k === "win" || (state.priv[m.u] && !state.priv[m.u][0]));
for (const [id, m] of Object.entries(state.moves)) if (m.t < keepFrom || state.bots[m.u] || hidden.has(m.u) || (state.priv[m.u] && state.priv[m.u][0] && m.k !== "win")) delete state.moves[id];

// ---------- 6. tidy up ----------
for (const [k, g] of Object.entries(state.agg)) if (now - g.t > 2 * GAP) delete state.agg[k];
for (const d of Object.keys(state.count)) if (d < dayKey(now - DAY)) delete state.count[d];
for (const f of Object.keys(state.last)) if (f[0] === "p" && !state.vol[f.slice(1)]) delete state.last[f];
const liveRounds = new Set(Object.values(state.moves).map((m) => String(m.mid)));
for (const [id, mk] of Object.entries(state.markets)) if (mk[3] === "p" && !liveRounds.has(id) && !Object.values(state.agg).some((g) => g.id.includes(`:p:${id}:`))) delete state.markets[id];
for (const id of Object.keys(state.vol)) if (!open.has(+id) && !state.markets[id]) delete state.vol[id];
for (const [u, [, t]] of Object.entries(state.priv)) if (now - t > 7 * DAY) delete state.priv[u];

// ---------- 7. the feed ----------
const moves = Object.values(state.moves).filter(shown).sort((a, b) => b.t - a.t).slice(0, 1500);
const usedU = new Set(moves.map((m) => m.u)), usedM = new Set(moves.map((m) => String(m.mid)));
state.ev ??= {};
await eventSlugs([...usedM].filter((id) => state.markets[id] && state.markets[id][3] !== "p"), state.ev);
for (const id of Object.keys(state.ev)) if (!state.markets[id]) delete state.ev[id];
const out = {
  updatedAt: now,
  limits: { stake: cfg.stake, win: cfg.win },
  moves: moves.map(({ id, ...m }) => ({ id, ...m })),
  users: Object.fromEntries(Object.entries(state.users).filter(([k]) => usedU.has(k))),
  markets: Object.fromEntries(Object.entries(state.markets).filter(([k]) => usedM.has(k)).map(([k, m]) => [k, state.ev[k] ? [m[0], state.ev[k], ...m.slice(2)] : m])),
};

delete state.sent; delete state.tg; // left by the Telegram alerts of earlier versions

await write(STATE, state);
await write(OUT, out);
const n = (k) => moves.filter((m) => m.k === k).length;
console.log(`Done: ${moves.length} moves (${n("stake")} stakes, ${n("sell")} sales, ${n("win")} wins), ${fills} new fills, ${Object.keys(state.bots).length} bots, ${requests} requests`);
