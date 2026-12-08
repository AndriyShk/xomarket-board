// GitHub often delays or skips the board workflow's schedule (it also starts itself again every 5 minutes, but a
// chain can break). The page calls this when a data file looks old; with a GH_TOKEN env var (fine-grained, this repo
// only: Contents read, Actions read and write) it starts the workflow again, at most once every 10 minutes.
// Without the token it does nothing.
// GET /api/nudge?b=maco|pulse|moves → { started }   (edge-cached 60 s per file, so visitors can't spam GitHub)
const REPO = 'AndriyShk/xomarket-board';
const FILES = new Set(['maco', 'pulse', 'moves']); // one workflow builds all three

export default async function handler(req, res) {
  const q = req.query || {};
  if (Object.keys(q).length !== 1 || !FILES.has(q.b)) return res.status(400).json({ started: false });
  res.setHeader('Cache-Control', 's-maxage=60');
  const token = process.env.GH_TOKEN;
  // why nothing started goes to the function log, never to the visitor
  if (!token) { console.log('nudge: GH_TOKEN is not set in this deployment'); return res.status(200).json({ started: false }); }
  const gh = (path, opt = {}) => fetch(`https://api.github.com/repos/${REPO}${path}`, { ...opt, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'xomarket-board' }, signal: AbortSignal.timeout(4000) });
  try {
    const list = await gh('/actions/workflows/board.yml/runs?per_page=1');
    if (!list.ok) console.log(`nudge: listing runs answered ${list.status} (token needs Actions: read and write on ${REPO})`);
    const runs = list.ok ? await list.json() : {};
    const last = runs.workflow_runs && runs.workflow_runs[0];
    if (last && Date.now() - Date.parse(last.created_at) < 10 * 6e4) return res.status(200).json({ started: false });
    const r = await gh('/actions/workflows/board.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
    if (!r.ok) console.log(`nudge: starting the workflow answered ${r.status}`);
    res.status(200).json({ started: r.ok });
  } catch (e) {
    console.error('nudge failed', e);
    res.status(200).json({ started: false });
  }
}
