// GitHub often delays or skips a board workflow's schedule. The page calls this when a data file looks old;
// with a GH_TOKEN env var (fine-grained: Actions read and write on maco-board, pulse-board and big-moves) it starts
// that repo's workflow again, at most once every 10 minutes. Without the token it does nothing.
// GET /api/nudge?b=maco|pulse|moves → { started }   (edge-cached 60 s, so visitors can't spam GitHub)
// the same three files as api/data.js (kept here too, so each function stands on its own)
const SOURCES = {
  maco: { repo: 'AndriyShk/maco-board' },
  pulse: { repo: 'AndriyShk/pulse-board' },
  moves: { repo: 'AndriyShk/big-moves' },
};

export default async function handler(req, res) {
  const q = req.query || {}, src = Object.keys(q).length === 1 && Object.hasOwn(SOURCES, q.b) ? SOURCES[q.b] : null;
  if (!src) return res.status(400).json({ started: false });
  res.setHeader('Cache-Control', 's-maxage=60');
  const token = process.env.GH_TOKEN;
  // why nothing started goes to the function log, never to the visitor
  if (!token) { console.log('nudge: GH_TOKEN is not set in this deployment'); return res.status(200).json({ started: false }); }
  const gh = (path, opt = {}) => fetch(`https://api.github.com/repos/${src.repo}${path}`, { ...opt, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'xomarket-board' }, signal: AbortSignal.timeout(4000) });
  try {
    const list = await gh('/actions/workflows/board.yml/runs?per_page=1');
    if (!list.ok) console.log(`nudge ${q.b}: listing runs answered ${list.status} (token needs Actions: read and write on ${src.repo})`);
    const runs = list.ok ? await list.json() : {};
    const last = runs.workflow_runs && runs.workflow_runs[0];
    if (last && Date.now() - Date.parse(last.created_at) < 10 * 6e4) return res.status(200).json({ started: false });
    const r = await gh('/actions/workflows/board.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
    if (!r.ok) console.log(`nudge ${q.b}: starting the workflow answered ${r.status}`);
    res.status(200).json({ started: r.ok });
  } catch (e) {
    console.error(`nudge ${q.b} failed`, e);
    res.status(200).json({ started: false });
  }
}
