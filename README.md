# XO Board

XO Market's community boards on one site: **Markets**, **Convictions**, **Pulse** and **Contests**, each with its
day's race, top 3 and leaderboard, plus a **Big moves** block (the week's big stakes, sales and wins on that board).

Live: https://xomarket-board.vercel.app

## Pages

- `index.html` (`/`): Markets, Convictions and the list of every XO contest (`#convictions`, `#contest`, `#contest/<slug>`).
- `pulse.html` (`/pulse`): Pulse's live round and daily board; a Pulse contest's board is `/pulse#contest/<slug>`.
- `moves.js` + `moves.css`: the Big moves block both pages carry under their top 3.

Both pages share the same top bar; Pulse is a link from `/` and Markets/Convictions/Contests are links from `/pulse`.

## Data

Everything is built here, by one workflow (`.github/workflows/board.yml`) that starts itself again every 5 minutes
and publishes to the `data` branch as one force-pushed commit:

| `?b=` | built by | file on `data` |
| --- | --- | --- |
| `maco` | `scripts/maco.mjs` (config `config/maco.json`), every ~10 min | `maco/days.json` (+ `maco/state.json`) |
| `pulse` | `scripts/pulse.mjs` (config `config/pulse.json`), every run | `pulse/days.json` (+ `pulse/state.json`) |
| `moves` | `scripts/moves.mjs` (config `config/moves.json`), every run, after the two | `moves/feed.json` |

`moves/state.json` is never published (it holds trades by profiles not yet checked for privacy): it stays in the
Actions cache. `api/data.js` serves the files (`/api/data?b=…`), `api/nudge.js` starts the workflow again when the
data gets old, and `api/price.js` reads the live Pulse round's prices from XO's order book.

A full rebuild of the Maco or Pulse window is thousands of requests, which Cloudflare blocks from GitHub's servers:
run it at home (`FULL=1 node scripts/maco.mjs`) and publish the result.

## Vercel

Framework: Other. Environment variable `GH_TOKEN`: a fine-grained token for this repo only, with
**Contents: read** and **Actions: read and write**.

## Local

```
node dev.mjs                 # http://localhost:8776, data from the live data branch
node scripts/pulse.mjs       # build into data/ (then maco.mjs, moves.mjs)
```
