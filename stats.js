// The Stats tab (#app-s). The numbers come from stats/days.json, which the board workflow builds (scripts/stats.mjs).
(() => {
  const BOX = document.getElementById("app-s"), $ = (id) => document.getElementById("st-" + id);
  const REF = "r=andriy_shkinder";
  const DAY = 864e5;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const int = (v) => Math.round(v).toLocaleString("en-US");
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const ago = (t) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const brief = (t) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "now" : m < 60 ? `${m}m` : `${Math.round(m / 60)}h`; };
  const put = (id, html) => { $(id).innerHTML = html; $(id).classList.remove("sk"); };

  // XO's X pictures come without the part they all share; anything else is a full address
  const face = (w, size = "sm") => { const a = faceOf(w.a); return `<span class="av ${size}" style="background:${/^#[0-9a-f]{6}$/i.test(w.c) ? w.c : "#a293ff"}">${esc((w.u[0] || "?").toUpperCase())}${a ? `<img src="${esc(/^https?:/.test(a) ? a : "https://pbs.twimg.com/profile_images/" + a)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</span>`; };

  // a Pulse round's coin, from its name: "ETH Up or Down 15m"
  const coinOf = (t) => ((t || "").match(/^(ETH|SOL)\b/) || ["btc"])[0].toLowerCase();
  const coinPic = (t) => { const c = coinOf(t); return `<span class="pic ${c}">${c === "btc" ? "₿" : `<svg width="24" height="24" aria-hidden="true"><use href="#c-${c}"/></svg>`}</span>`; };

  let data = null;

  // how much a figure moved since yesterday's last reading
  function growth(k, money) {
    const now = data[k], was = (data.days || []).find((x) => x.d === iso(Date.parse(data.days[data.days.length - 1].d) - DAY));
    if (now == null || !was || was[k] == null || now === was[k]) return "";
    const d = now - was[k];
    return `<i class="${d < 0 ? "down" : ""}">${d < 0 ? "−" : "+"}${money ? "$" : ""}${int(Math.abs(d))} today</i>`;
  }

  function renderNumbers() {
    if (data.users) { put("users", int(data.users)); put("users-n", growth("users") || "idle ones included"); }
    if (data.usdc) { put("usdc", "$" + int(data.usdc)); put("usdc-n", growth("usdc", true) || `${int(data.holders)} addresses`); }
    if (data.staked) { const [usd, n] = data.staked; put("staked", "$" + int(usd)); put("staked-n", `by ${int(n)} ${n === 1 ? "person" : "people"}`); }
    if (data.streak !== undefined) { const [u, n, sum] = data.streak || []; put("streak", u ? `${n} days` : "–"); put("streak-n", u ? `<i>+$${int(sum)}</i>` : "nobody on a run"); $("streak-l").textContent = u ? `Winning streak · ${u}` : "Winning streak"; }
  }

  function renderStakes() {
    const from = now && now.stakes ? now.stakes : data && data.stakes; // the live list, or the workflow's while that isn't there
    if (!from) return;
    $("live").innerHTML = now && now.live && Date.now() - now.at < 3 * 6e4 ? '<span class="on">live</span> · last 24 hours' : "last 24 hours";
    const list = from.filter((x) => Date.now() - x.at < DAY), at = $("stakes").scrollTop; // a refresh must not jump the list back to the top
    $("stakes").innerHTML = list.length ? list.map((x) => {
      const href = x.b === "p" ? `https://app.xo.market/pulse/${coinOf(x.t)}/${/15m$/.test(x.t) ? 15 : 5}m?${REF}` : `https://app.xo.market/event/${encodeURIComponent(x.s)}?market=${x.id}&${REF}`;
      const pic = x.b === "p" ? coinPic(x.t) : x.i ? `<img class="pic" src="${esc(x.i)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="pic"></span>';
      const on = x.o ? `<span>${esc(x.o)}</span>${x.b === "m" ? `<i>at ${Math.round(x.px * 100)}¢</i>` : ""}` : "";
      // a match's side markets don't name the match: "Everton vs. Manchester City: Total Goals…"
      const [home, away] = (x.e || "").split(/ vs\.? /i), name = away && !(x.t.includes(home) || x.t.includes(away)) ? `${x.e}: ${x.t}` : x.t;
      return `<a class="win" href="${href}" target="_blank" rel="noopener">${pic}<span style="min-width:0"><span class="t">${esc(name)}</span><span class="by">${face(x)}<span>${esc(x.u)}</span><i title="${ago(x.at)}${x.z ? ", sold since" : ""}">· ${brief(x.at)}${x.z ? " · sold" : ""}</i></span></span><span class="stk"><b class="num">$${int(x.p)}</b><small class="num">${on}</small></span></a>`;
    }).join("") : '<div class="wins-empty">No stakes in the last 24 hours yet.</div>';
    $("stakes").scrollTop = at;
  }

  // ---------- traders as a group ----------
  let board = "all", weeks = "28";
  function renderTraders() {
    for (const [id, v] of [["tb", board], ["tw", weeks]]) {
      for (const b of $(id).querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === v));
      movePill($(id), '[aria-pressed="true"]');
    }
    const set = data && data.traders && data.traders[board], t = set && set[weeks];
    if (!t) return;
    const even = t.n - t.up - t.down;
    $("who").textContent = `${int(t.up)} of ${int(t.n)} traders made money${even ? `, ${int(even)} broke even` : ""}. Public profiles only, no bots.`;
    $("split").innerHTML = [["w", t.up], ["", even], ["l", t.down]].map(([c, n]) => (n ? `<i class="${c}" style="flex:${n}"></i>` : "")).join("");
    $("split").setAttribute("aria-label", `${int(t.up)} made money, ${int(t.down)} lost, ${int(even)} broke even`);
    $("won-n").textContent = int(t.up); $("lost-n").textContent = int(t.down);
    if (t.list) {
      // half a cent either way is even, as in the counts
      const row = ([i, v]) => {
        const [u, a, c] = data.traders.who[i], x = Math.abs(v);
        return `<a class="person" href="https://app.xo.market/profile/${encodeURIComponent(u)}?${REF}" target="_blank" rel="noopener" title="${esc(u)}">${face({ u, a, c }, "")}<span>${esc(u)}</span><b class="num${v < 0 ? " neg" : ""}">${v < 0 ? "−" : "+"}$${x >= 1000 ? int(x) : x.toFixed(2)}</b></a>`;
      };
      const fill = (id, rows, none) => {
        const key = `${board}|${weeks}`, box = $(id), at = box.dataset.key === key ? box.scrollTop : 0; // a refresh must not jump the list back to the top
        box.innerHTML = rows.map(row).join("") || `<p>${none}</p>`; box.dataset.key = key; box.scrollTop = at;
      };
      fill("won", t.list.filter((x) => x[1] > 0.005), "Nobody yet");
      fill("lost", t.list.filter((x) => x[1] < -0.005).reverse(), "Nobody");
    }
  }
  $("tb").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { board = b.dataset.v; renderTraders(); } });
  $("tw").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { weeks = b.dataset.v; renderTraders(); } });

  const showUpdated = () => { if (data) { const late = Date.now() - data.updatedAt > 30 * 6e4; $("upd").textContent = `updated ${ago(data.updatedAt)}${late ? " · some figures delayed" : ""}`; $("upd").classList.toggle("late", late); } };

  async function loadData() {
    const r = await fetch("/api/data?b=stats", { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    data = await r.json();
    Object.assign(FACES, data.faces);
    renderNumbers(); renderStakes(); renderTraders(); showUpdated();
  }
  // the stakes on their own, twice a minute (api/stakes.mjs adds the trades made since the workflow's last run)
  let now = null, askedAt = 0;
  async function loadStakes() {
    if (BOX.hidden || document.hidden || Date.now() - askedAt < 20e3) return;
    askedAt = Date.now();
    try {
      const r = await fetch("/api/stakes");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      now = await r.json();
    } catch (e) { console.log("stakes:", e.message); if (now && Date.now() - now.at > 10 * 6e4) now = null; }
    renderStakes();
  }
  setInterval(loadStakes, 3e4);
  document.addEventListener("visibilitychange", loadStakes);

  let loadedAt = 0;
  function load() {
    if (BOX.hidden || document.hidden || Date.now() - loadedAt < 20e3) return;
    loadedAt = Date.now();
    loadData().catch((e) => console.log("stats data:", e.message));
  }
  setInterval(load, 6e4);
  document.addEventListener("visibilitychange", load);
  window.addEventListener("resize", () => { if (BOX.hidden) return; for (const id of ["tb", "tw"]) movePill($(id), '[aria-pressed="true"]'); });
  window.StatsApp = { route() { load(); loadStakes(); renderTraders(); } };
})();
