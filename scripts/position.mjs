// Pulse rounds, by their slug: "btc-5min-pulse-7980" until the end of 2026, "eth-up-or-down-15m-4704" since
export const isPulse = (slug) => /-(\d+min-pulse|up-or-down-\d+[mh])-\d+$/.test(slug || "");
// which rounds: "BTC5", "ETH15"… from "ETH Up or Down 15m" or "BTC 5min Pulse"
export const kindOf = (title) => { const m = (title || "").match(/^(\w+) (?:Up or Down )?(\d+) ?m(?:in Pulse)?$/i); return m ? m[1].toUpperCase() + m[2] : ""; };
export const kindName = (k) => (k || "BTC5").replace(/^(\D+)(\d+)$/, "$1 Up or Down $2m");

// What one trader has on one outcome, trade by trade, oldest first. Used by scripts/stats.mjs and api/stakes.mjs.
// { q, c: shares held and what they cost, p: the most that was on it at once, px: the average price then, at: when that was reached,
//   last: the newest trade counted }. Buying and selling the same $35 all day is a $35 stake, not $560.
export const position = () => ({ q: 0, c: 0, p: 0, px: 0, at: 0, last: 0 });
export function trade(x, t, bought, shares, price) {
  if (!(shares > 0)) return;
  x.last = Math.max(x.last, t);
  if (bought) {
    x.q += shares; x.c += shares * price;
    if (x.c > x.p + 0.01) { x.p = x.c; x.px = x.c / x.q; x.at = t; }
  } else if (x.q > 0) { // shares from before the 24 hours can be sold too: those aren't in q
    const n = Math.min(x.q, shares);
    x.c -= (x.c / x.q) * n; x.q -= n;
  }
}
// At 98¢ or more (2¢ or less) next to nothing is at stake: that is settling up, not a bet.
export const isStake = (x) => x.px > 0.02 && x.px < 0.98;
export const biggest = (a, b) => b.p - a.p || b.at - a.at;
// a row as the page gets it; z: sold since (next to nothing of it is left)
export const shown = ({ x, ...r }) => ({ ...r, p: Math.round(x.p * 100) / 100, px: Math.round(x.px * 1000) / 1000, at: x.at, ...(x.c < x.p * 0.05 ? { z: 1 } : {}) });

// A trader's own feed of buys and sells on markets, newest first, down to `from`; a limit order's fills are in it, which no
// market's feed has. A private profile's feed is empty. `get(path)` asks XO's API and gives null for a 404.
export async function feed(get, name, from, take = 100, pages = 6) {
  const out = [];
  for (let page = 1; page <= pages; page++) {
    const d = await get(`/profiles/${encodeURIComponent(name)}/activities?marketScope=onlyClob&sortBy=executedAt&sortOrder=DESC&page=${page}&take=${take}`);
    for (const a of (d && d.data) || []) {
      const t = Date.parse(a.date), m = (a.description || "").match(/^(Bought|Sold) ([\d.]+) (.+?) shares @ \$([\d.]+)/);
      if (t <= from) return out;
      if (m && !isPulse(a.slug)) out.push({ t, a, buy: m[1] === "Bought", o: m[3], n: Number(m[2]), px: Number(m[4]) });
    }
    if (!d || !d.meta || !d.meta.hasNextPage) break;
  }
  return out;
}
// u: { u, a, c } = name, avatar, colour
export const row = (u, { a, o }) => {
  const e = a.event || {};
  return { u: u.u, a: u.a, c: u.c, b: "m", id: +a.marketId, o, t: a.marketTitle, i: a.picture || "", s: e.rootEventSlug || a.slug || "", e: e.rootEventTitle || "", x: position() };
};
