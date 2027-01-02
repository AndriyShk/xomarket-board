// Finds profile pictures that no longer exist: on X a picture's address dies when its owner changes it, and the boards
// keep the address they saw last. Each picture is looked at once a day; for a dead one XO is asked for the trader's
// current picture. The result goes into the data files as `faces`: { address: new address, or "" for the letter }.
// Usage: node scripts/faces.mjs   after the other scripts; keeps its record in data/stats/faces.json
import { readFile, writeFile } from "node:fs/promises";

const API = "https://api-mainnet.xo.market/api", X = "https://pbs.twimg.com/profile_images/", DAY = 864e5, MAX = 150;
const DIR = new URL("../data/", import.meta.url), KEPT = new URL("stats/faces.json", DIR);
const read = (u) => readFile(u, "utf8").then(JSON.parse).catch(() => null);
const short = (a) => (a || "").replace(X, ""), full = (a) => (/^https?:/.test(a) ? a : X + a);
const pool = async (items, n, fn) => { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); })); };

const files = ["maco/days.json", "pulse/days.json", "stats/days.json"].map((f) => new URL(f, DIR));
const data = await Promise.all(files.map(read)), live = await read(new URL("stats/live.json", DIR));
const owner = new Map(); // address -> whose it is
(function walk(o) {
  if (!o || typeof o !== "object") return;
  const u = o.username || o.u, a = o.profilePictureUrl || o.a;
  if (typeof u === "string" && typeof a === "string" && a) owner.set(short(a), u);
  for (const v of Object.values(o)) walk(v);
})([data, live]);
for (const d of data) for (const [u, m] of Object.entries((d && d.users) || {})) if (m && typeof m[0] === "string" && m[0]) owner.set(short(m[0]), u);

const kept = (await read(KEPT)) || {}, now = Date.now(); // address -> [when it was looked at, null if it's there, else what stands in for it]
for (const a of Object.keys(kept)) if (!owner.has(a)) delete kept[a];
const there = async (a) => { // true, false, or null when it can't be told
  try { const r = await fetch(full(a), { method: "HEAD", signal: AbortSignal.timeout(8000) }); return r.ok ? true : r.status === 404 || r.status === 410 ? false : null; } catch { return null; }
};
const due = [...owner.keys()].filter((a) => kept[a] && now - kept[a][0] > DAY).sort((a, b) => kept[a][0] - kept[b][0]).slice(0, MAX);
const todo = [...[...owner.keys()].filter((a) => !kept[a]), ...due];
await pool(todo, 12, async (a) => {
  const ok = await there(a);
  if (ok === null) return; // asked again next run
  if (ok) { kept[a] = [now, null]; return; }
  let next = "";
  try {
    const r = await fetch(`${API}/profiles/${encodeURIComponent(owner.get(a))}`, { signal: AbortSignal.timeout(8000) });
    const p = r.ok ? await r.json() : null, pic = short(p && p.profilePictureUrl);
    if (pic && pic !== a && (await there(pic))) next = pic;
  } catch {} // the letter until tomorrow
  kept[a] = [now, next];
});
const faces = Object.fromEntries(Object.entries(kept).filter(([, v]) => v[1] !== null).map(([a, v]) => [a, v[1]]));
await Promise.all(files.map((f, i) => data[i] && writeFile(f, JSON.stringify({ ...data[i], faces }))));
await writeFile(KEPT, JSON.stringify(kept));
console.log(`Faces: ${owner.size} pictures, ${todo.length} looked at, ${Object.keys(faces).length} gone (${Object.values(faces).filter(Boolean).length} with a new one)`);
