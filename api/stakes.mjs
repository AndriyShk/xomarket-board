// Biggest stakes, live: the list the board workflow built a few minutes ago (stats/live.json) plus the trades made since.
// XO has no feed of all trades and lets its market list be asked for only 30 times a minute, so the people who traded
// lately are asked for their newest trades, one small request each. Someone new comes in with the workflow's next run.
// GET /api/stakes → { at, live, stakes }   (edge-cached 30 s: XO is asked at most twice a minute, however many people watch)
// .mjs: Vercel turns a .js function into CommonJS, which then can't load position.mjs
import { biggest, feed, isStake, row, shown, trade } from '../scripts/position.mjs';

const REPO = 'AndriyShk/xomarket-board', XO = 'https://api-mainnet.xo.market/api';
const SHOW = 15, AT_ONCE = 6;

async function xo(path) {
  const r = await fetch(XO + path, { headers: { 'user-agent': 'xomarket-board' }, signal: AbortSignal.timeout(5000) });
  if (r.status === 404) return null; // renamed or deleted
  if (!r.ok) throw new Error(`XO answered ${r.status}`);
  return r.json();
}
async function base() {
  const get = (token) => fetch(`https://api.github.com/repos/${REPO}/contents/stats/live.json?ref=data`, {
    headers: { accept: 'application/vnd.github.raw', 'user-agent': 'xomarket-board', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(6000),
  });
  let r = await get(process.env.GH_TOKEN);
  if (!r.ok && process.env.GH_TOKEN) r = await get();
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  return r.json();
}

export default async function handler(req, res) {
  if (Object.keys(req.query || {}).length) return res.status(400).json({ error: 'no parameters' }); // each would be a fresh cache key
  try {
    const b = await base(), now = Date.now(), rows = new Map(b.stakes.map((r) => [`${r.u}|${r.id}|${r.o}`, r]));
    const since = b.at - 6e4; // a minute's overlap: XO lists a trade a little after it is made
    const queue = [...b.people];
    let failed = 0, stop = false;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (queue.length && !stop) {
        const u = queue.shift();
        try {
          for (const f of (await feed(xo, u.u, since, 10, 5)).reverse()) {
            const key = `${u.u}|${f.a.marketId}|${f.o}`;
            if (!rows.has(key)) rows.set(key, row(u, f));
            const x = rows.get(key).x;
            if (f.t > x.last || x.fresh) { if (!x.last) x.fresh = true; trade(x, f.t, f.buy, f.n, f.px); } // the rest is in the list already
          }
        } catch (e) {
          if (++failed === 1) console.log(`stakes: ${e.message}`);
          if (/ 429$/.test(e.message) || failed > 5) stop = true; // XO is busy: leave it alone until the next time
        }
      }
    }));
    const live = !stop, top = [...rows.values()].filter((r) => now - r.x.at < 864e5 && r.x.p >= 1 && isStake(r.x)).sort((p, q) => biggest(p.x, q.x)).slice(0, SHOW).map(shown);
    res.setHeader('Cache-Control', live ? 's-maxage=30, stale-while-revalidate=30' : 's-maxage=60');
    res.status(200).json({ at: live ? now : b.at, live, stakes: top });
  } catch (e) {
    console.error('stakes failed', e);
    res.setHeader('Cache-Control', 's-maxage=30');
    res.status(502).json({ error: 'unavailable' });
  }
}
