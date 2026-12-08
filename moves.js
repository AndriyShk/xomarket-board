// Big moves: the big stakes, sales and wins of the open board (Markets, Convictions or Pulse) over the last 7 days.
// The data is big-moves' feed (AndriyShk/big-moves, branch `data`), read through /api/data?b=moves.
// The page tells this block which board is open with a global bmBoard() ("m" | "c" | "p" | null) and calls
// BigMoves.render() when it switches. It borrows the page's own avatar(), VER, movePill() and noMotion().
(() => {
  const REF_Q = "?r=andriy_shkinder";
  const RAW = "https://raw.githubusercontent.com/AndriyShk/big-moves/data/feed.json";
  const WEEK = 7 * 864e5, PAGE = 6, MORE = 10;
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = (x, sign) => {
    const a = Math.abs(x), s = a >= 1e6 ? (a / 1e6).toFixed(2) + "M" : a >= 1e4 ? (a / 1e3).toFixed(1) + "k" : a >= 100 ? Math.round(a).toLocaleString("en-US") : a.toFixed(2);
    return (sign && x > 0.004 ? "+" : "") + "$" + s;
  };
  const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 6e4)); return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
  const KIND = { stake: "Stake", sell: "Sale", win: "Win", flip: "Flip" };
  const WHERE = { m: "markets", c: "convictions", p: "Pulse rounds" };
  const VIEWS = {
    stake: { label: "Stakes", keep: (m) => m.k !== "win", val: (m) => m.usd, sign: false, sum: "Moved", none: "No big stakes" },
    win: { label: "Wins", keep: (m) => m.k === "win", val: (m) => m.pnl, sign: true, sum: "Profit", none: "No big wins" },
  };

  let D = null, ALL = [], kind = "stake", shown = PAGE, lastKey = "", lastBoard = null, staleSince = 0;

  // a buy and a sale of about the same size, by one trader, in one outcome, close together: one round trip
  // (often volume farming for a contest), shown as one move rather than as a big stake and a big sale
  function pairFlips(moves) {
    const out = [], used = new Set(), sells = moves.filter((m) => m.k === "sell");
    for (const m of moves) {
      if (m.k !== "stake") continue;
      const s = sells.find((x) => !used.has(x.id) && x.u === m.u && x.b === m.b && x.mid === m.mid && x.o === m.o
        && x.at <= m.t + 36e5 && m.at <= x.t + 36e5 && Math.abs(x.usd - m.usd) <= 0.15 * Math.max(x.usd, m.usd));
      if (s) { used.add(s.id); used.add(m.id); out.push({ ...m, id: m.id + "+", k: "flip", buy: m.usd, sold: s.usd, usd: Math.max(m.usd, s.usd), n: m.n + s.n, at: Math.min(m.at, s.at), t: Math.max(m.t, s.t) }); }
    }
    for (const m of moves) if (!used.has(m.id)) out.push(m);
    return out.sort((a, b) => b.t - a.t);
  }
  const userOf = (key) => { const u = D.users[key] || [key, "", 0, ""]; return { key, u: u[0], a: u[1], v: u[2], c: u[3] }; };
  const mktOf = (m) => { const k = D.markets[m.mid] || ["", "", "", m.b]; return { title: k[0] || (m.b === "p" ? "BTC Up or Down · 5m" : "A market"), slug: k[1], img: k[2] }; };
  const linkOf = (m) => { if (m.b === "p") return "https://app.xo.market/pulse" + REF_Q; const k = mktOf(m); return k.slug ? `https://app.xo.market/event/${encodeURIComponent(k.slug)}${REF_Q}` : "https://app.xo.market/" + REF_Q; };
  const pic = (m) => m.b === "p" ? `<span class="bm-pic btc" aria-hidden="true">₿</span>` : mktOf(m).img ? `<img class="bm-pic" src="${esc(mktOf(m).img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="bm-pic" aria-hidden="true"></span>`;
  // what happened, in a few words: "UP @ 69¢ · 3 fills", "bought $120, sold $118", "paid out YES"
  function what(m) {
    const o = m.o ? esc(m.o) : "";
    if (m.k === "win") return `${m.via === "payout" ? "paid out" : m.via === "round" ? "won a round" : "sold"}${o ? ` ${o}` : ""}${m.cost > 0 ? ` · on ${usd(m.cost)}` : ""}`;
    if (m.k === "flip") return `${o ? o + " · " : ""}bought ${usd(m.buy)}, sold ${usd(m.sold)}`;
    return `${m.k === "sell" ? "sold " : ""}${o}${m.px ? ` @ ${Math.round(m.px * 100)}¢` : ""}${m.n > 1 ? ` · ${m.n} fills` : ""}`;
  }
  const board = () => (typeof bmBoard === "function" ? bmBoard() : null);

  function render() {
    const box = el("bm");
    if (!box) return;
    const b = board();
    if (!D || !b) { box.classList.add("bm-off"); return; }
    const t0 = Date.now() - WEEK, mine = ALL.filter((m) => m.b === b && m.t > t0);
    const lists = { stake: mine.filter(VIEWS.stake.keep), win: mine.filter(VIEWS.win.keep) };
    // nothing big on this board all week: the block steps aside rather than sit empty
    box.classList.toggle("bm-off", !lists.stake.length && !lists.win.length);
    if (!lists.stake.length && !lists.win.length) return;
    // another board: back to its stakes (its wins, if it has only wins) and the first rows
    if (b !== lastBoard) { kind = lists.stake.length || !lists.win.length ? "stake" : "win"; shown = PAGE; lastBoard = b; }
    const key = b + kind;
    const V = VIEWS[kind], list = lists[kind], lim = D.limits && D.limits[kind] && D.limits[kind][b];

    el("bm-sub").textContent = `Last 7 days on ${WHERE[b]}${lim ? ` · ${kind === "win" ? "wins" : "moves"} from $${lim}` : ""}`;
    for (const x of el("bm-seg").querySelectorAll("[data-k]")) {
      x.setAttribute("aria-pressed", String(x.dataset.k === kind));
      x.innerHTML = `${VIEWS[x.dataset.k].label} <span>${lists[x.dataset.k].length}</span>`;
    }
    if (typeof movePill === "function") movePill(el("bm-seg"), '[aria-pressed="true"]');
    const tg = el("bm-tg");
    if (D.telegram && /^https:\/\/t\.me\//.test(D.telegram)) { tg.href = D.telegram; tg.hidden = false; } else tg.hidden = true;

    const top = list.reduce((a, m) => (!a || V.val(m) > V.val(a) ? m : a), null), tu = top && userOf(top.u);
    const total = list.reduce((a, m) => a + V.val(m), 0), people = new Set(list.map((m) => m.u)).size;
    el("bm-sum").innerHTML = list.length ? `
      <div><small>${people === 1 ? "Trader" : "Traders"}</small><b class="num">${people.toLocaleString("en-US")}</b></div>
      <div><small>${V.sum}</small><b class="num ${kind === "win" ? "pos" : ""}">${usd(total, V.sign)}</b></div>
      <div><small>Biggest</small><b class="num"><span class="${kind === "win" ? "pos" : ""}">${usd(V.val(top), V.sign)}</span><span class="nm">${esc(tu.u)}</span></b></div>` : "";
    el("bm-sum").hidden = !list.length;

    if (!list.length) {
      el("bm-list").innerHTML = `<div class="bm-empty">${V.none} on ${WHERE[b]} this week yet.</div>`;
      el("bm-more").hidden = true;
      lastKey = key;
      return;
    }
    const page = list.slice(0, shown);
    const avatarOf = (u) => (typeof avatar === "function" ? avatar(u, "sm") : "");
    el("bm-list").innerHTML = page.map((m) => {
      const u = userOf(m.u), k = mktOf(m);
      return `<a class="bm-row" data-id="${esc(m.id)}" href="${esc(linkOf(m))}" target="_blank" rel="noopener" title="${esc(k.title)}">
        ${pic(m)}
        <span style="min-width:0"><span class="bm-t">${esc(k.title)}</span>
          <span class="bm-by">${avatarOf(u)}<span class="nm">${esc(u.u)}</span>${u.v && typeof VER === "string" ? VER : ""}<span class="tk ${m.k}">${KIND[m.k]}</span><span class="d">${what(m)}</span></span></span>
        <span class="bm-end"><b class="num ${kind === "win" ? "pos" : ""}">${usd(V.val(m), V.sign)}</b><small>${ago(m.t)}</small></span>
      </a>`;
    }).join("");
    const left = list.length - shown;
    el("bm-more").hidden = left <= 0;
    el("bm-more").innerHTML = left > 0 ? `<button class="btn" type="button">Show ${Math.min(MORE, left)} more of ${left}</button>` : "";
    // a new board or a new switch: the rows arrive one after another, like the leaderboard's
    if (key !== lastKey && !(typeof noMotion === "function" && noMotion()) && !document.hidden)
      [...el("bm-list").children].forEach((r, i) => r.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: Math.min(i, 10) * 30, easing: "ease-out", fill: "backwards" }));
    lastKey = key;
  }

  async function load() {
    const get = (u) => fetch(u, { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
    const d = await get("/api/data?b=moves").catch(() => get(RAW)).catch(() => null);
    if (!d || !Array.isArray(d.moves)) return;
    // the feed refreshes every ~5 minutes; older than 15 asks big-moves' workflow to run again
    if (!local && Date.now() - d.updatedAt > 15 * 6e4) { if (!staleSince) { staleSince = Date.now(); fetch("/api/nudge?b=moves").catch(() => {}); } }
    else staleSince = 0;
    if (D && d.updatedAt <= D.updatedAt) return render();
    D = d; ALL = pairFlips(d.moves);
    render();
  }

  document.addEventListener("click", (e) => {
    const s = e.target.closest("#bm-seg [data-k]");
    if (s && s.dataset.k !== kind) { kind = s.dataset.k; shown = PAGE; lastKey = ""; render(); }
    if (e.target.closest("#bm-more button")) { shown += MORE; render(); }
  });
  addEventListener("resize", () => { if (D && typeof movePill === "function") movePill(el("bm-seg"), '[aria-pressed="true"]'); });
  window.BigMoves = { render };
  load();
  setInterval(load, 6e4);
})();
