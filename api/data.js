// Serves one of the board's data files straight from the `data` branch of the repo that builds it:
// Markets/Convictions/Contests from maco-board, Pulse from pulse-board, big moves from big-moves.
// raw.githubusercontent caches a file for 5 minutes whatever you ask for; the GitHub API does not, so the page
// reads through this function instead and sees a refresh within seconds.
// GET /api/data?b=maco|pulse|moves   (edge-cached 20 s, so GitHub is asked at most a few times a minute per file)
const SOURCES = {
  maco: { repo: 'AndriyShk/maco-board', file: 'days.json' },
  pulse: { repo: 'AndriyShk/pulse-board', file: 'days.json' },
  moves: { repo: 'AndriyShk/big-moves', file: 'feed.json' },
};

export default async function handler(req, res) {
  // exactly ?b=<known file>: anything else would be a fresh cache key, i.e. a way to make this function call GitHub on every request
  const q = req.query || {}, src = Object.keys(q).length === 1 && Object.hasOwn(SOURCES, q.b) ? SOURCES[q.b] : null;
  if (!src) return res.status(400).json({ error: 'unknown file' });
  const get = (token) => fetch(`https://api.github.com/repos/${src.repo}/contents/${src.file}?ref=data`, {
    headers: { accept: 'application/vnd.github.raw', 'user-agent': 'xomarket-board', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(6000),
  });
  try {
    // with GH_TOKEN the rate limit is 5000/h; without it (or if the token is refused) the public limit still works for a while
    let r = await get(process.env.GH_TOKEN);
    if (!r.ok && process.env.GH_TOKEN) { console.log(`data ${q.b}: GitHub answered ${r.status} with the token, retrying without`); r = await get(); }
    if (!r.ok) { console.log(`data ${q.b}: GitHub answered ${r.status}`); return res.status(502).json({ error: 'unavailable' }); }
    res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=60');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).send(await r.text());
  } catch (e) {
    console.error(`data ${q.b} failed`, e);
    res.status(502).json({ error: 'unavailable' });
  }
}
