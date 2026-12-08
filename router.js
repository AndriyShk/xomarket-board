// One page for the whole site. Two apps live in it: #app-m (Markets, Convictions, Contests) and #app-p (Pulse).
// A tab, a link or back/forward changes the address with the History API and shows the right app; nothing reloads.
(() => {
  const $ = (id) => document.getElementById(id);
  const PULSE = /^\/pulse(\/contests\/[\w-]+)?\/?$/, MACO = /^\/(markets|convictions|contests(\/[\w-]+)?)\/?$/;
  const TABS = { m: "/markets", c: "/convictions", p: "/pulse", f: "/contests" };
  let app = location.pathname.startsWith("/pulse") ? "p" : "m", pulseOn = false;

  // Pulse loads its data once it is first needed: on the Pulse tab, a hover over it, or shortly after the page is idle
  const startP = () => { if (!pulseOn) { pulseOn = true; startPulse(); } };

  function show(a) {
    const changed = a !== app;
    app = a;
    $("app-m").hidden = a !== "m";
    $("app-p").hidden = a !== "p";
    $("bm-slot-" + a).append($("bm")); // Big moves sits in whichever app is on screen
    const on = a === "m" ? Maco.board() : /\/contests\//.test(location.pathname) ? "f" : "p"; // a Pulse contest is under Contests
    for (const x of $("views").querySelectorAll("[data-board]")) x.setAttribute("aria-pressed", String(x.dataset.board === on));
    movePill($("views"), '[aria-pressed="true"]');
    if (changed) {
      window.scrollTo(0, 0);
      requestAnimationFrame(() => window.dispatchEvent(new Event("resize"))); // charts measured while hidden size themselves
    }
    if (window.BigMoves) BigMoves.render();
  }

  let first = true;
  function route(path) {
    if (!first) document.documentElement.classList.add("xb-switched");
    first = false;
    if (PULSE.test(path)) {
      startP();
      show("p");
      PulseApp.route(path);
      document.title = `${/\/contests\//.test(path) ? "Contests" : "Pulse"} · XO Board`;
    } else {
      show("m");
      Maco.route(path);
      show("m"); // the board may have changed: the pressed tab follows it
    }
  }

  window.XB = {
    navigate(path, replace) {
      if (path !== location.pathname) history[replace ? "replaceState" : "pushState"](null, "", path + location.search);
      route(path);
    },
  };
  window.bmBoard = () => {
    if (app === "p") return "p";
    const b = Maco.board();
    return b === "m" || b === "c" ? b : null;
  };

  // the tabs
  $("views").addEventListener("click", (e) => {
    const x = e.target.closest("[data-board]");
    if (!x) return;
    const to = TABS[x.dataset.board];
    if (to && location.pathname !== to) XB.navigate(to);
  });
  $("views").querySelector('[data-board="p"]').addEventListener("pointerenter", startP, { once: true });

  // links to this site's pages (the logo, "All contests", a Pulse contest in the list) stay on the page
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest("a[href]");
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || !(PULSE.test(u.pathname) || MACO.test(u.pathname))) return;
    e.preventDefault();
    e.stopPropagation();
    XB.navigate(u.pathname.replace(/\/$/, ""));
  }, true);

  window.addEventListener("popstate", () => route(location.pathname));

  // first paint
  if (/^#contest\/[\w-]+$/.test(location.hash) && location.pathname.startsWith("/pulse")) history.replaceState(null, "", "/pulse/contests/" + location.hash.slice(9) + location.search);
  else if (location.pathname.startsWith("/pulse") && (location.hash === "#competition" || location.hash === "#contest")) history.replaceState(null, "", "/contests" + location.search);
  route(location.pathname);
  if (!pulseOn) setTimeout(startP, 2500);
})();
