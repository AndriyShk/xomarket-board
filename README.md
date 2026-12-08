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

The data is still built by the three board repos, each on its own schedule, and published to their `data` branch:

| `?b=` | repo | file |
| --- | --- | --- |
| `maco` | AndriyShk/maco-board | `days.json` |
| `pulse` | AndriyShk/pulse-board | `days.json` |
| `moves` | AndriyShk/big-moves | `feed.json` |

`api/data.js` serves them (`/api/data?b=…`), `api/nudge.js` starts a repo's workflow again when its file gets old,
and `api/price.js` reads the live Pulse round's prices from XO's order book.

## Vercel

Framework: Other. Environment variable `GH_TOKEN`: a fine-grained token for maco-board, pulse-board and big-moves
with **Contents: read** and **Actions: read and write**.

## Local

```
node dev.mjs   # http://localhost:8776
```
