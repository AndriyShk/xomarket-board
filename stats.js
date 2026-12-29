// The Stats tab (#app-s). The numbers come from stats/days.json, which the board workflow builds (scripts/stats.mjs);
// the pools change by the minute, so while the tab is open they are also read straight from XO.
(() => {
  const BOX = document.getElementById("app-s"), $ = (id) => document.getElementById("st-" + id);
  const POOLS = "https://api-mainnet.xo.market/api/public/liquidity-rewards/earning-pools", REF = "r=andriy_shkinder";
  const DAY = 864e5, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const int = (v) => Math.round(v).toLocaleString("en-US");
  const dec = (v) => v.toLocaleString("en-US", v >= 1000 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = (d) => { const x = new Date(typeof d === "string" ? d + "T00:00:00Z" : d); return `${MON[x.getUTCMonth()]} ${x.getUTCDate()}`; };
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const ago = (t) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const amt = (k, v, f = dec) => `<span class="amt"><img class="coin" src="/icons/${k === "cp" ? "cp.svg" : "usdc.png"}" alt="${k === "cp" ? "CP" : "USDC"}" title="${k === "cp" ? "CP" : "USDC"}" width="16" height="16">${f(v)}</span>`;
  const put = (id, html) => { $(id).innerHTML = html; $(id).classList.remove("sk"); };

  // XO's X pictures come without the part they all share; anything else is a full address
  const face = (w) => `<span class="av sm" style="background:${/^#[0-9a-f]{6}$/i.test(w.c) ? w.c : "#a293ff"}">${esc((w.u[0] || "?").toUpperCase())}${w.a ? `<img src="${esc(/^https?:/.test(w.a) ? w.a : "https://pbs.twimg.com/profile_images/" + w.a)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</span>`;

  let data = null, pools = null, poolsAt = 0, tab = "live";

  // Per day = the whole budget over the program's days: XO's own daily figure for Pulse starts near zero at 00:00 UTC and climbs
  // XO's pool in the few fields shown here (scripts/stats.mjs writes the same ones)
  const num = (x) => (x == null ? null : Number(x));
  const side = (s) => (s && s.budgetTotal != null ? { on: !!s.active, day: s.durationDays ? num(s.budgetTotal) / s.durationDays : num(s.dailyRate ?? s.dailyPool), total: num(s.budgetTotal), left: num(s.budgetRemaining), paid: num(s.distributed), from: s.programStartsAtMs, to: s.programEndsAtMs } : null);
  const slim = (p) => {
    const m = p.market, r = p.usdc || p.cp || {};
    return { id: m.id, t: m.title, c: m.category, s: m.rootEventSlug || m.eventSlug || "", i: m.imageUrl || "", y: m.type, usdc: side(p.usdc), cp: side(p.cp), dist: num(r.maxDistanceCents), rest: num(r.minOrderRestSeconds), min: num(r.minOrderSizeShares) };
  };
  const isLive = (p) => !!((p.usdc && p.usdc.on) || (p.cp && p.cp.on));
  const perDay = (p, k) => (p[k] && p[k].on ? p[k].day || 0 : 0);
  const total = (list, k) => list.reduce((s, p) => s + perDay(p, k), 0);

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
    if (data.open) { const [m, c, events] = data.open; $("open-l").textContent = events ? "Open events" : "Open markets"; put("open", int(events || m)); put("open-n", events ? `${int(m)} markets in them` : `and ${int(c)} convictions`); }
  }

  function renderStakes() {
    if (!data.stakes) return;
    const list = data.stakes.filter((x) => Date.now() - x.at < DAY), at = $("stakes").scrollTop; // a refresh must not jump the list back to the top
    $("stakes").innerHTML = list.length ? list.map((x) => {
      const href = x.b === "p" ? `https://app.xo.market/pulse?${REF}` : `https://app.xo.market/event/${encodeURIComponent(x.s)}?market=${x.id}&${REF}`;
      const pic = x.b === "p" ? '<span class="pic btc">₿</span>' : x.i ? `<img class="pic" src="${esc(x.i)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="pic"></span>';
      const on = x.o ? `${esc(x.o)}${x.b === "m" ? ` at ${Math.round(x.px * 100)}¢` : ""}` : "";
      // a match's side markets don't name the match: "Everton vs. Manchester City: Total Goals…"
      const [home, away] = (x.e || "").split(/ vs\.? /i), name = away && !(x.t.includes(home) || x.t.includes(away)) ? `${x.e}: ${x.t}` : x.t;
      return `<a class="win" href="${href}" target="_blank" rel="noopener">${pic}<span style="min-width:0"><span class="t">${esc(name)}</span><span class="by">${face(x)}<span>${esc(x.u)} · ${ago(x.at)}</span></span></span><span class="stk"><b class="num">$${int(x.p)}</b><small class="num">${on}</small></span></a>`;
    }).join("") : '<div class="wins-empty">No stakes in the last 24 hours yet.</div>';
    $("stakes").scrollTop = at;
  }

  // one bar a day, the busiest one with its number; the day under the pointer is read out in the headline
  function bars(show) {
    const box = $("aplot"), top = Math.max(1, ...show.map((x) => x[1])), peak = show.findIndex((x) => x[1] === top), avg = show.reduce((s, x) => s + x[1], 0) / show.length;
    box.innerHTML = show.map((x, i) => `<div class="bar1" data-i="${i}">${i === peak ? `<span class="num">${int(top)}</span>` : ""}<i style="height:${((x[1] / top) * 100).toFixed(1)}%"></i></div>`).join("");
    box.setAttribute("aria-label", `Traders by day, ${day(show[0][0])} to ${day(show[show.length - 1][0])}: from ${int(Math.min(...show.map((x) => x[1])))} to ${int(top)}, ${int(avg)} on average`);
    $("ax0").textContent = day(show[0][0]); $("ax1").textContent = day(show[show.length - 1][0]);
    const read = (i) => {
      const x = i == null ? null : show[i], n = int(x ? x[1] : avg);
      put("av", n);
      $("ad").textContent = `trader${n === "1" ? "" : "s"} ${x ? `on ${day(x[0])}` : "a day on average"}`;
      box.classList.toggle("on", !!x);
      for (const b of box.querySelectorAll(".bar1")) b.classList.toggle("on", !!x && +b.dataset.i === i);
    };
    read(null);
    box.onpointermove = box.onpointerdown = (e) => {
      const r = box.getBoundingClientRect();
      read(Math.min(show.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * show.length))));
    };
    box.onpointerleave = () => read(null);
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
    $("who").textContent = `${int(t.n)} ${t.n === 1 ? "person" : "people"} closed a position · public profiles only, no bots`;
    const even = t.n - t.up - t.down;
    put("w-up", `${int(t.up)} of ${int(t.n)}`); $("w-say").textContent = `traders made money${even ? `, ${int(even)} broke even` : ""}`;
    $("split").innerHTML = [["w", t.up], ["", even], ["l", t.down]].map(([c, n]) => (n ? `<i class="${c}" style="flex:${n}"></i>` : "")).join("");
    $("split").setAttribute("aria-label", `${int(t.up)} made money, ${int(t.down)} lost, ${int(even)} broke even`);
    $("won-n").textContent = int(t.up); $("lost-n").textContent = int(t.down);
    if (t.list) {
      // half a cent either way is even, as in the counts
      const row = ([i, v]) => {
        const [u, a, c] = data.traders.who[i], x = Math.abs(v);
        return `<a class="person" href="https://app.xo.market/profile/${encodeURIComponent(u)}?${REF}" target="_blank" rel="noopener" title="${esc(u)}">${face({ u, a, c })}<span>${esc(u)}</span><b class="num${v < 0 ? " neg" : ""}">${v < 0 ? "−" : "+"}$${x >= 1000 ? int(x) : x.toFixed(2)}</b></a>`;
      };
      const fill = (id, rows, none) => {
        const key = `${board}|${weeks}`, box = $(id), at = box.dataset.key === key ? box.scrollTop : 0; // a refresh must not jump the list back to the top
        box.innerHTML = rows.map(row).join("") || `<p>${none}</p>`; box.dataset.key = key; box.scrollTop = at;
      };
      fill("won", t.list.filter((x) => x[1] > 0.005), "Nobody yet");
      fill("lost", t.list.filter((x) => x[1] < -0.005).reverse(), "Nobody");
    }
    bars(set.daily.slice(-weeks));
  }
  $("tb").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { board = b.dataset.v; renderTraders(); } });
  $("tw").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { weeks = b.dataset.v; renderTraders(); } });

  function renderPools() {
    if (!pools) return;
    const live = pools.filter(isLive).sort((a, b) => perDay(b, "usdc") - perDay(a, "usdc") || perDay(b, "cp") - perDay(a, "cp"));
    const paid = (p, k) => (p[k] ? p[k].paid ?? p[k].total - p[k].left : 0);
    const done = pools.filter((p) => !isLive(p) && (p.usdc || p.cp)).sort((a, b) => paid(b, "usdc") - paid(a, "usdc"));
    const u = total(live, "usdc"), c = total(live, "cp");
    put("lr", (u ? amt("usdc", u, u < 10 ? dec : int) : "") + (c ? amt("cp", c, c < 10 ? dec : int) : "") || "None");
    put("lr-n", live.length ? `${live.length} live pool${live.length > 1 ? "s" : ""}` : "no live pools now");
    $("tabs").innerHTML = [["live", "Live", live.length], ["done", "Ended", done.length]].map(([id, name, n]) => `<button class="tab" role="tab" data-t="${id}" aria-selected="${tab === id}">${name} · ${n}</button>`).join("");
    movePill($("tabs"), '[aria-selected="true"]');
    const pic = (p) => (p.y === 3 ? '<span class="pic btc">₿</span>' : p.i ? `<img class="pic" src="${esc(p.i)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="pic">💧</span>');
    const cat = (p) => p.c.charAt(0) + p.c.slice(1).toLowerCase();
    const head = (p) => {
      let opt = data && data.names && data.names[p.id];
      if (opt && p.t.toLowerCase().includes(opt.toLowerCase())) opt = ""; // the title already says it
      return `${pic(p)}<span class="pt"><b>${esc(p.t)}</b><small>${opt ? `${esc(opt)} · ` : ""}${esc(cat(p))}</small></span>`;
    };
    const href = (p) => (p.y === 3 ? `https://app.xo.market/pulse?${REF}` : `https://app.xo.market/event/${encodeURIComponent(p.s)}?market=${p.id}&${REF}`);
    const cell = (label, html, c = "") => `<span class="pc num ${c}"><span class="lb">${label}</span><span>${html}</span></span>`;
    const both = (p, f) => ["usdc", "cp"].map((k) => { const v = f(p, k); return v ? amt(k, v) : ""; }).join("") || "—";
    const list = tab === "live" ? live : done;
    $("pools").innerHTML = !list.length ? `<div class="empty"><b>No ${tab === "live" ? "live" : "ended"} pools</b>${tab === "live" ? "New pools appear here when XO opens them." : ""}</div>`
      : tab === "live" ? `<div class="prow ph"><span></span><span>Market</span><span>Paid a day</span><span>Left in the pool</span><span>Runs until</span><span>Orders that count</span></div>` + list.map((p) => {
        const ends = [p.usdc, p.cp].filter((s) => s && s.on && s.to).map((s) => s.to);
        return `<a class="prow" href="${href(p)}" target="_blank" rel="noopener">${head(p)}${cell("Paid a day", both(p, perDay))}${cell("Left in the pool", both(p, (q, k) => (q[k] && q[k].on ? q[k].left : 0)))}${cell("Runs until", ends.length ? day(Math.max(...ends)) : "—", "sm")}${cell("Orders that count", `${p.min}+ shares, within ${p.dist}¢,<br>kept ${p.rest} s or longer`, "sm")}</a>`;
      }).join("")
      : `<div class="prow done ph"><span></span><span>Market</span><span>Paid out</span><span>Started</span></div>` + list.map((p) => `<a class="prow done" href="${href(p)}" target="_blank" rel="noopener">${head(p)}${cell("Paid out", both(p, paid))}${cell("Started", day((p.usdc || p.cp).from), "sm")}</a>`).join("");
  }
  $("tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b && b.dataset.t !== tab) { tab = b.dataset.t; renderPools(); } });

  const showUpdated = () => { if (data) { const late = Date.now() - data.updatedAt > 30 * 6e4; $("upd").textContent = `Updated ${ago(Math.max(data.updatedAt, poolsAt))}${late ? " · some figures delayed" : ""}`; $("upd").classList.toggle("late", late); } };

  async function loadData() {
    const r = await fetch("/api/data?b=stats", { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    data = await r.json();
    if (!pools) pools = data.pools || null;
    renderNumbers(); renderStakes(); renderTraders(); renderPools(); showUpdated();
  }
  async function loadPools() {
    const r = await fetch(POOLS, { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const got = (await r.json()).data.map(slim);
    // Pulse's pool drops off XO's list for some seconds between two rounds: keep the one shown until it is back
    if (!got.some((p) => p.y === 3)) got.unshift(...(pools || []).filter((p) => p.y === 3 && Date.now() - (p.seen || 0) < 30 * 6e4));
    for (const p of got) if (p.y === 3) p.seen ??= Date.now();
    pools = got; poolsAt = Date.now();
    renderPools(); showUpdated();
  }
  let loadedAt = 0;
  function load() {
    if (BOX.hidden || document.hidden || Date.now() - loadedAt < 20e3) return;
    loadedAt = Date.now();
    // the file first (it knows Pulse's pool even between rounds), then XO's own list
    loadData().catch((e) => console.log("stats data:", e.message)).then(loadPools).catch((e) => {
      console.log("stats pools:", e.message);
      if (!pools) $("pools").innerHTML = '<div class="empty"><b>The pools didn\'t load</b>They will be back with the next refresh.</div>';
    });
  }
  setInterval(load, 6e4);
  document.addEventListener("visibilitychange", load);
  window.addEventListener("resize", () => { if (BOX.hidden) return; if (pools) movePill($("tabs"), '[aria-selected="true"]'); for (const id of ["tb", "tw"]) movePill($(id), '[aria-pressed="true"]'); });
  window.StatsApp = { route() { load(); renderTraders(); if (pools) renderPools(); } };
})();
