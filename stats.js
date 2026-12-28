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
  const span = (ms) => { const m = Math.max(1, Math.round(ms / 6e4)); return m < 60 ? `${m} min` : `${Math.round(m / 60)} h`; };
  const ago = (t) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const amt = (k, v, f = dec) => `<span class="amt"><img class="coin" src="/icons/${k === "cp" ? "cp.svg" : "usdc.png"}" alt="${k === "cp" ? "CP" : "USDC"}" title="${k === "cp" ? "CP" : "USDC"}" width="16" height="16">${f(v)}</span>`;
  const put = (id, html) => { $(id).innerHTML = html; $(id).classList.remove("sk"); };

  let data = null, pools = null, poolsAt = 0, tab = "live";

  // XO's pool in the few fields shown here (scripts/stats.mjs writes the same ones)
  const num = (x) => (x == null ? null : Number(x));
  const side = (s) => (s && s.budgetTotal != null ? { on: !!s.active, day: num(s.dailyRate ?? s.dailyPool), total: num(s.budgetTotal), left: num(s.budgetRemaining), paid: num(s.distributed), from: s.programStartsAtMs, to: s.programEndsAtMs } : null);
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
    return `<i class="${d < 0 ? "down" : ""}">${d < 0 ? "−" : "+"}${money ? "$" : ""}${int(Math.abs(d))} today</i> · `;
  }

  function renderNumbers() {
    if (data.users) { put("users", int(data.users)); put("users-n", growth("users") + "idle ones included"); }
    if (data.usdc) { put("usdc", "$" + int(data.usdc)); put("usdc-n", growth("usdc", true) + `${int(data.holders)} addresses`); }
    const tx = data.tx || [], last = tx[tx.length - 1];
    if (!last) return;
    put("tx", int(last[1]));
    put("tx-n", `${day(last[0])} · ${(data.txTotal / 1e6).toFixed(1)}M in all`);
    const show = tx.slice(-31), top = Math.max(...show.map((x) => x[1])), step = [1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6, 5e6].find((s) => top / s <= 4.5) || 1e7, max = Math.max(top, step) * 1.04;
    let grid = "";
    for (let v = step; v <= max; v += step) grid += `<div class="gl" style="bottom:${(v / max) * 100}%"><span class="num">${v >= 1e6 ? v / 1e6 + "M" : v / 1e3 + "k"}</span></div>`;
    $("plot").innerHTML = grid + show.map((x, i) => `<div class="bar1" data-i="${i}"><i style="height:${((x[1] / max) * 100).toFixed(1)}%"></i></div>`).join("");
    $("plot").setAttribute("aria-label", `Transactions by day, ${day(show[0][0])} to ${day(last[0])}: from ${int(Math.min(...show.map((x) => x[1])))} to ${int(top)}, ${int(last[1])} on the last day`);
    $("txs").textContent = `last ${show.length} full days, UTC`;
    $("x0").textContent = day(show[0][0]); $("x1").textContent = day(last[0]);
    const read = (i) => {
      const x = i == null ? null : show[i];
      $("txv").textContent = int(x ? x[1] : show.reduce((s, y) => s + y[1], 0) / show.length);
      $("txd").textContent = x ? day(x[0]) : "a day on average";
      $("plot").classList.toggle("on", !!x);
      for (const b of $("plot").querySelectorAll(".bar1")) b.classList.toggle("on", !!x && +b.dataset.i === i);
    };
    read(null);
    $("plot").onpointermove = $("plot").onpointerdown = (e) => {
      const r = $("plot").getBoundingClientRect();
      read(Math.min(show.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * show.length))));
    };
    $("plot").onpointerleave = () => read(null);
  }

  function renderPools() {
    if (!pools) return;
    const live = pools.filter(isLive).sort((a, b) => perDay(b, "usdc") - perDay(a, "usdc") || perDay(b, "cp") - perDay(a, "cp"));
    const paid = (p, k) => (p[k] ? p[k].paid ?? p[k].total - p[k].left : 0);
    const done = pools.filter((p) => !isLive(p) && (p.usdc || p.cp)).sort((a, b) => paid(b, "usdc") - paid(a, "usdc"));
    const u = total(live, "usdc"), c = total(live, "cp");
    put("lr", (u ? amt("usdc", u, u < 10 ? dec : int) : "") + (c ? amt("cp", c, c < 10 ? dec : int) : "") || "None");
    put("lr-n", live.length ? `${live.length} live pool${live.length > 1 ? "s" : ""} · resets in ${span(DAY - (Date.now() % DAY))}` : "no live pools now");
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
    renderNumbers(); renderPools(); showUpdated();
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
  window.addEventListener("resize", () => { if (!BOX.hidden && pools) movePill($("tabs"), '[aria-selected="true"]'); });
  window.StatsApp = { route() { load(); if (pools) renderPools(); } };
})();
