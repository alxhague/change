/* Keep the Change: the page. You are seat 0; the AIs fill the other seats. */
(function () {
  "use strict";
  var E = window.KTC.engine, B = window.KTC.bots;

  var TEMPO = { unhurried: 1.5, steady: 1.15, brisk: 0.85 };
  /* clock is a study aid and stays off: with the beats drawn on the table the game is far too predictable.
     SETTINGS_V goes up when a default changes, so a choice saved under the old default does not pin it. */
  var DEFAULTS = { players: 4, specials: true, refill: false, tempo: "steady", sync: "loose", clock: false, reveal: false, peek: false };
  var SETTINGS_V = 3, RESET_ON_UPGRADE = ["specials", "refill"];
  var SYNC_HELP = {
    tight: "They keep near-perfect time and never pad a stack. This is a table that has found the language.",
    loose: "Their timing drifts, so a stack can land a beat early or late. Now and then one misses a stack, or tucks small bills under a plain one.",
    messy: "Timing is all over the place, and padded stacks are common. Expect to lose a check or two to it."
  };
  var ORDINALS = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
  var BAND = ["", "$", "$$", "$$$"], BAND_NAME = ["", "small", "medium", "large"];     // a check's price band, as printed on it
  var PIPS = 7;              // a hand bigger than this is shown as a number: bonus cards can make hands large
  var SPECIAL = {
    double: { mini: "\u00d72", what: "Double", edge: "Double", small: "pile counts twice" },
    change: { mini: "\u22645", what: "Loose change", edge: "Change", small: "covers up to $5 short" },
    lint: { mini: "lint", what: "Pocket lint", edge: "", small: "worth nothing" },
    even: { mini: "\u2248", what: "Call it even", edge: "Even", small: "right tens is exact" },
    house: { mini: "free", what: "On the house", edge: "House", small: "play it alone" }
  };
  var LS_SETTINGS = "ktc.settings.v1", LS_RECORD = "ktc.record.v3";

  var S = {
    settings: null, g: null, night: 1,
    phase: "ready",            // ready | round | counting | result | over
    t: 0, W: null, brains: [], sel: [],
    moves: [],                 // what the table has seen this round
    res: null, pile: [], shown: 0,
    handView: null, sizes: null, meters: null, fresh: {},
    log: [], record: { nights: 0, won: 0, of: 0, best: 0 },
    token: 0, last: 0, landed: -1, nowShown: -2
  };

  /* ---------- small helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, props, kids) {
    var n = document.createElement(tag), k;
    if (props) for (k in props) {
      var v = props[k];
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, "");
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    (kids || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function money(n) { return "$" + n; }
  function who(seat) { return seat === 0 ? "You" : B.PERSONAS[seat - 1].name; }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function load(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { return null; } }
  function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage is a convenience only */ } }

  function miniCard(c) {
    if (c.k === "cash") return el("span", { class: "mini c" + c.v, text: String(c.v) });
    return el("span", { class: "mini sp" + (c.k === "lint" ? " lint" : ""), text: SPECIAL[c.k].mini });
  }
  function sortedForShow(cards) {
    var order = { cash: 0, double: 1, change: 2, even: 3, lint: 4, house: 5 };
    return cards.slice().sort(function (a, b) { return (order[a.k] - order[b.k]) || (b.v - a.v); });
  }

  /* ---------- time on the check: only drawn with the clock setting on ----------
     The lead-in and the first beat share the first column. The playhead keeps one speed until
     last call, then slows and parks. */
  var CLOSE_X = 0.8;
  function clockOf() { return S.W || B.windows(TEMPO[S.settings.tempo] || 1.15, S.settings.sync); }
  function xOf(t) {
    var W = clockOf();
    if (t < W.close) return CLOSE_X * Math.max(0, t) / W.close;
    return Math.min(0.975, CLOSE_X + (1 - CLOSE_X) * (t - W.close) / W.tail);
  }
  /* The beat columns for this round: a name for each, and where each one ends across the lane. */
  function clockShape() {
    var W = clockOf(), edges = [];
    for (var i = 1; i <= W.dens.length; i++) edges.push(CLOSE_X * (W.lead + i * W.beat) / W.close);
    return { names: W.dens.map(function (d) { return "$" + d + "s"; }).concat("Last call"), edges: edges };
  }
  function beatLabel(t) {
    var W = clockOf(), b = B.beatIndex(t, W);
    return b === "close" ? "last call" : "the $" + W.dens[b] + " beat";
  }
  function nowIndex() {
    if (S.phase !== "round" || !S.W) return -1;
    var b = B.beatIndex(S.t, S.W);
    return b === "close" ? S.W.dens.length : b;
  }
  /* Moves the playhead, and fills in the heading of the beat the table is in. */
  function setPlayhead() {
    var lanes = $("lanes");
    if (!lanes || !S.settings.clock) return;
    lanes.style.setProperty("--x", String(xOf(S.t)));
    var now = nowIndex();
    if (now === S.nowShown) return;
    var heads = lanes.querySelectorAll(".beats span");
    for (var i = 0; i < heads.length; i++) heads[i].classList.toggle("now", i === now);
    S.nowShown = now;
  }

  /* ---------- a night ---------- */
  function newNight() {
    S.token++;
    S.g = E.newGame({ players: S.settings.players, specials: S.settings.specials, refill: S.settings.refill });
    S.phase = "ready"; S.moves = []; S.res = null; S.pile = []; S.shown = 0; S.sel = [];
    S.handView = null; S.sizes = null; S.meters = null; S.fresh = {}; S.log = []; S.brains = []; S.W = null; S.t = 0;
    render();
  }

  function ensureBrains() {
    if (S.brains.length === S.g.players - 1) return;
    S.brains = [];
    for (var s = 1; s < S.g.players; s++) S.brains.push(new B.Brain(B.PERSONAS[s - 1], s));
  }

  function flip() {
    var g = S.g;
    if (S.phase !== "ready" && S.phase !== "result") return;
    if (!E.startRound(g)) return;
    S.W = B.windows(TEMPO[S.settings.tempo] || 1.15, S.settings.sync, g.owed);      // which bills get a beat depends on what is owed
    ensureBrains();
    S.brains.forEach(function (b) { b.reset(g, S.W, Math.random); });
    S.t = 0; S.sel = []; S.res = null; S.pile = []; S.shown = 0; S.fresh = {}; S.landed = -1;
    S.moves = g.outs.map(function (o) { return { seat: o.seat, t: 0, out: true, empty: true }; });
    S.phase = "round"; S.last = performance.now();
    render();
    requestAnimationFrame(tick);
  }

  function tick(now) {
    if (S.phase !== "round") return;
    var dt = Math.max(0, Math.min(0.1, (now - S.last) / 1000));
    S.last = now; S.t += dt * (S.speed || 1);          // S.speed exists so tests can run a night quickly
    setPlayhead();
    var g = S.g, acted = false;
    for (var i = 0; i < S.brains.length && S.phase === "round"; i++) {
      var b = S.brains[i];
      if (g.moved[b.seat] || S.t < b.next) continue;
      var a = b.think(g, S.t, 0);
      if (!a) continue;
      acted = true;
      if (a.type === "house") { callHouse(b.seat); break; }
      if (a.type === "chip") {
        var cards = a.ids.map(function (id) { return g.hands[b.seat].filter(function (c) { return c.id === id; })[0]; });
        if (E.chipIn(g, b.seat, a.ids, S.t)) noteMove({ seat: b.seat, t: S.t, k: cards.length, cards: cards });
      } else if (E.sitOut(g, b.seat, S.t)) noteMove({ seat: b.seat, t: S.t, out: true });
      nudge(b);
    }
    if (S.phase !== "round") return;
    if (acted) { renderCheck(); refreshSelection(); }
    if (E.everyoneMoved(g)) beginCount(); else requestAnimationFrame(tick);
  }
  function noteMove(m) { S.moves.push(m); S.landed = S.moves.length - 1; }
  function nudge(except) { S.brains.forEach(function (o) { if (o !== except) o.nudge(S.t); }); }

  /* ---------- your moves ---------- */
  function canAct() { return S.phase === "round" && !S.g.moved[0]; }
  function selectedCards() {
    return S.sel.map(function (id) { return S.g.hands[0].filter(function (c) { return c.id === id; })[0]; }).filter(Boolean);
  }
  function toggle(id) {
    if (!canAct()) return;
    var i = S.sel.indexOf(id);
    if (i >= 0) S.sel.splice(i, 1); else S.sel.push(id);
    refreshSelection();
  }
  function chip() {
    if (!canAct()) return;
    var cards = selectedCards();
    if (!cards.length) return;
    if (cards.some(function (c) { return c.k === "house"; })) {
      if (cards.length === 1) callHouse(0);
      return;                                   // On the house goes in alone; the button says so
    }
    if (!E.chipIn(S.g, 0, S.sel.slice(), S.t)) return;
    noteMove({ seat: 0, t: S.t, k: cards.length, cards: cards });
    S.sel = []; nudge(null);
    renderCheck(); renderYou();
  }
  function sit() {
    if (!canAct()) return;
    if (!E.sitOut(S.g, 0, S.t)) return;
    noteMove({ seat: 0, t: S.t, out: true });
    S.sel = []; nudge(null);
    renderCheck(); renderYou();
  }
  function callHouse(seat) {
    var g = S.g, before = snapshotView();
    var res = E.playHouse(g, seat, S.t);
    if (!res) return;
    S.sel = []; S.res = res; S.pile = []; S.shown = 0;
    S.moves = [{ seat: seat, t: S.t, house: true }]; S.landed = 0;
    finishRound(before);
  }
  function primary() {
    if (S.phase === "ready" || S.phase === "result") flip();
    else if (canAct() && S.sel.length) chip();
  }

  /* ---------- the count ---------- */
  function snapshotView() {
    var g = S.g;
    return { hand: g.hands[0].slice(), sizes: g.hands.map(function (h) { return h.length; }), meters: metersNow() };
  }
  function beginCount() {
    var g = S.g, before = snapshotView(), token = S.token;
    var res = E.count(g);
    if (!res) return;
    S.res = res; S.phase = "counting"; S.shown = 0; S.sel = [];
    S.pile = sortedForShow(res.cards);
    S.handView = before.hand; S.sizes = before.sizes; S.meters = before.meters;
    render();
    var n = S.pile.length, step = n ? Math.min(190, 2200 / n) : 0;
    (function next() {
      setTimeout(function () {
        if (token !== S.token || S.phase !== "counting") return;
        if (S.shown < n) { S.shown++; renderFoot(); next(); }
        else setTimeout(function () { if (token === S.token && S.phase === "counting") finishRound(before); }, n ? 420 : 250);
      }, S.shown === 0 ? 520 : step);
    })();
  }
  function finishRound(before) {
    var g = S.g, res = S.res;
    S.fresh = {};
    var had = {};
    before.hand.forEach(function (c) { had[c.id] = 1; });
    g.hands[0].forEach(function (c) { if (!had[c.id]) S.fresh[c.id] = 1; });
    S.handView = null; S.sizes = null; S.meters = null; S.shown = S.pile.length;
    S.log.push(logLine(res));
    if (g.phase === "over") {
      S.phase = "over";
      S.record.nights++; S.record.won += g.wins; S.record.of += g.nightLength; S.record.best = Math.max(S.record.best, g.wins);
      save(LS_RECORD, S.record);
    } else S.phase = "result";
    render();
  }

  function sumText(res) {
    if (res.type === "house") return "on the house";
    var s = money(res.cash);
    if (res.doubles) s += " \u00d7" + Math.pow(2, res.doubles) + " = " + money(res.cash * Math.pow(2, res.doubles));
    if (res.changeUsed) s += " + " + money(res.changeUsed) + " loose change";
    return s;
  }
  function logLine(res) {
    var name = res.check.name + " " + money(res.owedBefore);
    if (res.type === "house") return name + ": " + who(res.seat) + " called it on the house. Free.";
    var study = S.settings.reveal || S.settings.peek || S.settings.clock;
    var parts = res.byStack.map(function (st) {
      var txt = who(st.seat) + " " + plural(st.cards.length, "card");
      if (study) txt += " in " + beatLabel(st.t);
      if (S.settings.reveal || S.settings.peek) txt += " (" + sortedForShow(st.cards).map(function (c) { return c.k === "cash" ? c.v : SPECIAL[c.k].what.toLowerCase(); }).join("+") + ")";
      return txt;
    });
    var outs = res.outs.filter(function (o) { return !o.empty; }).map(function (o) { return who(o.seat); });
    var said = parts.join(", then ") + (outs.length ? (parts.length ? "; " : "") + outs.join(", ") + " out" : "");
    var end = res.how === "passed" ? "Nobody put anything in. Let go."
      : res.covered ? "Pile " + sumText(res) + (res.evened && res.pile !== res.owedBefore ? ". Called even." : res.exact ? ". Exact." : ". Won, " + money(res.tip) + " over.")
      : "Pile " + sumText(res) + ". Short by " + money(res.short) + ". Lost.";
    if (res.bonusTo && res.bonusTo.length) end += " Everyone draws " + (res.bonus === 2 ? "two bonus cards." : "a bonus card.");
    return name + ": " + (said ? said + ". " : "") + end;
  }

  /* ---------- rendering ---------- */
  function metersNow() {
    var g = S.g;
    return { done: g.done.length, current: !!g.check, total: g.nightLength, wins: g.wins, lost: g.done.length - g.wins, tab: tabNow() };
  }
  /* Tonight's checks by price band. Everyone knows the mix, and nobody knows the order, so the marks are
     shown small to large: crossed off once counted, filled in for the check on the table. */
  function tabNow() {
    var g = S.g, marks = [];
    g.done.forEach(function (c) { marks.push({ band: c.band || 0, state: 0 }); });
    if (g.check) marks.push({ band: g.check.band || 0, state: 1 });
    g.queue.forEach(function (c) { marks.push({ band: c.band || 0, state: 2 }); });
    if (marks.some(function (m) { return !m.band; })) return null;        // a night dealt without bands has no tab to show
    return marks.sort(function (a, b) { return (a.band - b.band) || (a.state - b.state); });
  }
  function renderBar() {
    var m = S.meters || metersNow(), night = $("m-night"), won = $("m-won"), lost = $("m-lost");
    night.textContent = "";
    if (S.phase === "over") night.appendChild(document.createTextNode("Night over"));
    else {
      night.appendChild(document.createTextNode("Check "));
      night.appendChild(el("b", { text: String(Math.max(1, Math.min(m.total, m.done + (m.current || S.phase === "ready" ? 1 : 0)))) }));
      night.appendChild(document.createTextNode(" of " + m.total));
    }
    won.textContent = ""; won.appendChild(document.createTextNode("Won ")); won.appendChild(el("b", { text: String(m.wins) }));
    lost.textContent = ""; lost.appendChild(document.createTextNode("Lost ")); lost.appendChild(el("b", { text: String(m.lost) }));
    var tab = $("m-tab");
    if (!tab) return;
    tab.textContent = ""; tab.hidden = !m.tab;
    if (!m.tab) return;
    var left = [0, 0, 0, 0];
    m.tab.forEach(function (k) {
      if (k.state === 2) left[k.band]++;
      tab.appendChild(el("i", { class: "tab-mark" + (k.state === 0 ? " done" : k.state === 1 ? " now" : ""), text: BAND[k.band] }));
    });
    var words = [1, 2, 3].filter(function (b) { return left[b]; }).map(function (b) { return left[b] + " " + BAND_NAME[b]; });
    tab.setAttribute("aria-label", "Tonight\u2019s checks, small to large. Still to come: " + (words.length ? words.join(", ") : "none") + ".");
    tab.title = "Tonight\u2019s checks. Still to come: " + (words.length ? words.join(", ") : "none");
  }

  function itemLine() {
    var g = S.g, res = S.res;
    if (S.phase === "ready" && !g.check && !res) {
      return el("div", { class: "gc-item idle" }, [el("span", { class: "name pen", text: plural(g.nightLength, "check") + " tonight. Win as many as you can." })]);
    }
    var check = g.check || (res && res.check);
    var line = [el("span", { class: "name pen", text: check.name })];
    if (check.band) line.push(el("span", { class: "band", text: BAND[check.band], title: "A " + BAND_NAME[check.band] + " check", role: "img", "aria-label": "a " + BAND_NAME[check.band] + " check" }));
    line.push(el("span", { class: "dots" })); line.push(el("span", { class: "amt pen", text: money(check.amount) }));
    return el("div", { class: "gc-item" }, line);
  }

  function laneFor(seat) {
    var g = S.g, track = el("div", { class: "lane-track" }), clock = S.settings.clock;
    var open = S.settings.peek || (S.settings.reveal && (S.phase === "result" || S.phase === "over"));
    var order = S.moves.filter(function (m) { return !m.empty; });      // every move so far, in the order it happened
    S.moves.forEach(function (m, i) {
      if (m.seat !== seat || m.empty) return;
      var nth = order.indexOf(m);
      /* The table shows the order of play and nothing about time. With the clock setting on, a stack
         sits at the moment it landed instead. styles.css turns --p into a position that never leaves the lane. */
      var left = "--p:" + (clock ? xOf(m.t) * 100 : (nth + 0.5) / g.players * 100).toFixed(2);
      var when = clock ? " in " + beatLabel(m.t) : ", played " + ORDINALS[nth];
      var land = i === S.landed ? " land" : "";
      if (m.out) { track.appendChild(el("span", { class: "out", style: left, text: "out" })); return; }
      if (m.house) { track.appendChild(el("span", { class: "out", style: left, text: "on the house!" })); return; }
      var showOpen = open || seat === 0;          // you always know what you put in
      var kids = [];
      if (showOpen) sortedForShow(m.cards).forEach(function (c) { kids.push(miniCard(c)); });
      else { for (var j = 0; j < m.k; j++) kids.push(el("span", { class: "back" })); kids.push(el("span", { class: "n", text: String(m.k) })); }
      track.appendChild(el("span", { class: "stack" + (showOpen ? " open" : "") + land, style: left, title: plural(m.k, "card") + when, role: "img", "aria-label": who(seat) + ": " + plural(m.k, "card") + when }, kids));
    });
    var size = S.sizes ? S.sizes[seat] : g.hands[seat].length, mini = el("span", { class: "mini-hand", title: plural(size, "card") + " in hand" });
    if (seat !== 0 && S.settings.peek && !S.sizes) g.hands[seat].forEach(function (c) { mini.appendChild(miniCard(c)); });
    else if (size <= PIPS) for (var i = 0; i < size; i++) mini.appendChild(el("i"));
    else { mini.className += " many"; mini.appendChild(el("i")); mini.appendChild(el("i")); mini.appendChild(el("i")); mini.appendChild(el("b", { text: String(size) })); }
    var name = el("div", { class: "lane-name" }, [el("span", { class: "who", text: who(seat) }), mini]);
    return el("div", { class: "lane" + (seat === 0 ? " you" : "") }, [name, track]);
  }

  function renderCheck() {
    var g = S.g, check = $("check");
    var serial = "No. " + ("0" + Math.min(99, S.night)).slice(-2) + ("0" + Math.min(g.nightLength, g.done.length + (g.check ? 1 : 0))).slice(-2);
    var top = el("div", { class: "check-top" }, [el("div", { class: "gc-title", text: "Guest check" }), el("div", { class: "gc-serial", text: serial }), itemLine(), stamp()]);
    var clock = S.settings.clock, shape = clock ? clockShape() : null;
    var beats = el("div", { class: "beats" }, (clock ? shape.names : ORDINALS.slice(0, g.players)).map(function (b) { return el("span", { text: b }); }));
    if (clock) beats.style.gridTemplateColumns = shape.edges.map(function (e, i) { return ((e - (i ? shape.edges[i - 1] : 0)) * 100).toFixed(3) + "%"; }).join(" ") + " 1fr";
    var lanes = el("div", { class: "lanes " + (clock ? "clock" : "order"), id: "lanes", style: "--n:" + g.players },
      [el("div", { class: "lane-head" }, [el("div", { class: "lane-name", text: clock ? "" : "Played" }), beats])]);
    for (var s = 1; s < g.players; s++) lanes.appendChild(laneFor(s));
    lanes.appendChild(laneFor(0));
    if (clock) {
      shape.edges.forEach(function (e, i) { lanes.appendChild(el("div", { class: "rule" + (i === shape.edges.length - 1 ? " strong" : ""), style: "--x:" + e.toFixed(4) })); });
      lanes.appendChild(el("div", { class: "playhead" }));
    }
    check.className = "check" + (S.phase === "round" ? " playing" : "");
    check.textContent = "";
    check.appendChild(top); check.appendChild(lanes);
    check.appendChild(el("div", { class: "check-foot", id: "foot" }));
    S.landed = -1; S.nowShown = -2;
    setPlayhead();
    renderFoot();
  }

  /* The rubber stamp on the head of the check, once a count is done. */
  function stamp() {
    var res = S.res;
    if (!res || (S.phase !== "result" && S.phase !== "over")) return null;
    if (res.type === "house") return el("span", { class: "stampmark", text: "Free" });
    if (res.how === "passed") return el("span", { class: "stampmark mute", text: "Let go" });
    return el("span", { class: "stampmark" + (res.covered ? "" : " bad"), text: res.covered ? (res.exact ? "Exact" : "Paid") : "Lost" });
  }

  /* One line that says where things stand. It lives in the tray with your cash, so it is always on screen. */
  function statusText() {
    var g = S.g, res = S.res;
    if (S.phase === "ready") return g.check ? "This check is still waiting. Flip it when you're ready." : "Flip the first check when you're ready. Then nobody talks.";
    if (S.phase === "round") {
      if (!g.moved[0]) {
        var botsDone = S.brains.every(function (b) { return g.moved[b.seat]; });
        if (botsDone && !g.stacks.length) return "The table is letting this one go. Sit out to keep your cash, or cover it by yourself.";
        return botsDone ? "Everyone else has played. Your call." : "Pick any number of cards and chip in, or sit out. You get one play, and no second try at this check.";
      }
      return "That was your one play. Waiting on the table.";
    }
    if (S.phase === "counting") return "Counting the pile.";
    if (S.phase === "result") {
      var bonus = res.bonusTo && res.bonusTo.length ? (res.bonus === 2 ? " Everyone draws two bonus cards." : " Everyone draws a bonus card.") : "";
      var drew = res.drew && res.drew[0] ? " You drew back up." : "";
      if (res.type === "house") return who(res.seat) + (res.seat === 0 ? " call" : " calls") + " it on the house. The check is won and every stack went back." + drew;
      if (res.how === "passed") return "Nobody put anything in. The table let this one go.";
      if (res.covered) {
        if (res.evened && res.pile !== res.owedBefore) return "Called even. " + money(res.pile) + " is in the right tens for " + money(res.owedBefore) + ", so it counts as exact." + bonus + drew;
        if (res.exact) return "Exact change." + bonus + drew;
        if (res.doubles && !res.tip) return "Paid. The Double took the pile to " + money(res.value) + "." + bonus + drew;
        if (res.changeUsed) return "Paid, with Loose change covering the last " + money(res.changeUsed) + "." + bonus + drew;
        return "Paid, " + money(res.tip) + " over." + bonus + drew;
      }
      return "Short by " + money(res.short) + ". The check is lost and the pile is gone." + (bonus ? " Still, that close earns everyone a bonus card." : "") + drew;
    }
    if (S.phase === "over") return "You won " + g.wins + " of " + g.nightLength + ". " + E.home(g.wins, g.nightLength) + ".";
    return "";
  }

  /* Under the lanes: the pile as it is counted, then the sum in pen. */
  function renderFoot() {
    var foot = $("foot"), g = S.g, res = S.res;
    if (!foot) return;
    foot.textContent = "";
    var pile = el("div", { class: "pile", "aria-label": "The pile" });
    if (res && (S.phase === "counting" || S.phase === "result" || S.phase === "over")) {
      var shown = S.pile.slice(0, S.shown), running = 0;
      shown.forEach(function (c) { pile.appendChild(miniCard(c)); if (c.k === "cash") running += c.v; });
      var done = S.shown >= S.pile.length && S.phase !== "counting";
      if (res.type === "house") pile.appendChild(el("span", { class: "sum pen", text: "on the house" }));
      else if (!done) { if (shown.length) pile.appendChild(el("span", { class: "sum pen", text: money(running) })); }
      else if (!S.pile.length) pile.appendChild(el("span", { class: "sum pen", text: "nobody put anything in" }));
      else {
        pile.appendChild(el("span", { class: "sum pen", text: sumText(res) + "," }));
        pile.appendChild(el("span", { class: "sum note pen", text: res.covered ? (res.evened && res.pile !== res.owedBefore ? "called even" : res.exact ? "on the nose" : res.doubles && !res.tip ? "doubled" : res.changeUsed ? "covered" : money(res.tip) + " over") : money(res.short) + " short" }));
      }
    }
    foot.appendChild(pile);
    if (S.phase === "over") foot.appendChild(endCard());
    else if (S.phase === "ready" && !g.check) foot.appendChild(primer());
  }

  /* Shown on the check before the first flip: the night and the AIs' habits in four lines. */
  function primer() {
    return el("ul", { class: "primer" }, [
      el("li", null, [el("b", { text: "Tonight: " }), "five checks, one round each: two $, two $$ and one $$$, in an order nobody knows. Cover a check and it\u2019s won. Come up short and it\u2019s lost, and the pile is gone either way. The cash on the table can nearly always pay for all five."]),
      el("li", null, [el("b", { text: "Bonus cards: " }), "hands never refill, so these are the only new cash. Land within $1 of a check and everyone draws a card. Land on it exactly and everyone draws two."]),
      el("li", null, [el("b", { text: "The AIs: " }), "if a check costs too much of what the table has left, they all sit out before the first beat. Otherwise big bills go in first, a beat for each kind, and a stack\u2019s thickness is how many."]),
      el("li", null, ["They read your stacks the same way. A big stack from you straight after the flip can pull them into a check they were about to let go."])
    ]);
  }

  function endCard() {
    var g = S.g;
    var how = { exact: "on the nose", paid: "paid", free: "on the house", short: "came up short", passed: "let go" };
    var stats = [["Exact counts", String(g.exacts)], ["Bonus cards", String(g.bonusCards)], ["Paid over", money(g.tips)], ["Lost in short piles", money(g.wasted)]];
    return el("div", { class: "endcard", "aria-live": "polite" }, [
      el("h2", { text: "You won " + g.wins + " of " + g.nightLength }),
      el("div", { class: "home pen", text: E.home(g.wins, g.nightLength) }),
      el("ol", { class: "tally" }, g.done.map(function (c) {
        return el("li", { class: c.won ? "won" : "lost" }, [el("b", { text: c.won ? "Won" : "Lost" }), " " + c.name + " " + money(c.amount) + ", " + how[c.how]]);
      })),
      el("ul", null, stats.map(function (s) { return el("li", null, [s[0] + " ", el("b", { text: s[1] })]); }))
    ]);
  }

  function handCard(c, idx, live) {
    var pressed = S.sel.indexOf(c.id) >= 0;
    var kids, cls = "card ";
    if (c.k === "cash") { cls += "c" + c.v; kids = [el("span", { class: "corner", text: String(c.v) }), el("span", { class: "face", text: money(c.v) })]; }
    else {
      cls += "sp" + (c.k === "lint" ? " lint" : "");
      kids = [el("span", { class: "corner", text: SPECIAL[c.k].mini }), el("span", { class: "face what" }, [SPECIAL[c.k].what, el("small", { text: SPECIAL[c.k].small })])];
      if (SPECIAL[c.k].edge) kids.push(el("span", { class: "edge", text: SPECIAL[c.k].edge }));       // read up the side when only a strip shows
    }
    if (S.fresh[c.id]) cls += " new";
    return el("button", {
      class: cls, type: "button", "data-id": String(c.id), "aria-pressed": pressed ? "true" : "false", disabled: !live,
      "aria-label": (c.k === "cash" ? money(c.v) : SPECIAL[c.k].what) + (idx < 10 ? ", key " + ((idx + 1) % 10) : ""),
      onclick: function () { toggle(c.id); }
    }, kids);
  }

  /* The button says what the table will see (how many cards) and what only you know (how much). */
  function chipLabel(sel) {
    var house = sel.some(function (c) { return c.k === "house"; });
    if (!sel.length) return "Chip in";
    if (house) return sel.length === 1 ? "Call it on the house" : "On the house goes in alone";
    var cash = E.cashIn(sel);
    return "Chip in " + plural(sel.length, "card") + (cash ? ", " + money(cash) : "");
  }
  /* Selection and status change often; update them in place so a click in progress is never lost. */
  function refreshSelection() {
    var live = canAct(), sel = selectedCards();
    var house = sel.some(function (c) { return c.k === "house"; });
    Array.prototype.forEach.call(document.querySelectorAll("#you .card"), function (b) {
      b.setAttribute("aria-pressed", S.sel.indexOf(+b.getAttribute("data-id")) >= 0 ? "true" : "false");
      b.disabled = !live;
    });
    var main = $("btn-main"), sitBtn = $("btn-sit"), st = $("status");
    if (S.phase === "round") {
      if (main) { main.textContent = chipLabel(sel); main.disabled = !live || !sel.length || (house && sel.length > 1); }
      if (sitBtn) sitBtn.disabled = !live;
    }
    if (st) st.textContent = statusText();
  }

  function emptyHandNote() {
    var onTable = S.moves.some(function (m) { return m.seat === 0 && !m.out && !m.house; });
    if ((S.phase === "round" || S.phase === "counting") && onTable) return "Everything you had is on the table.";
    if (S.phase === "over") return "Nothing left in your hand.";
    return "You're out of cards. You sit out until the table earns bonus cards.";
  }

  function renderYou() {
    var g = S.g, you = $("you"), live = canAct();
    var hand = S.handView || g.hands[0];
    you.textContent = "";
    var spent = S.phase === "counting" || (S.phase === "round" && g.moved[0]);
    you.appendChild(el("div", { class: "hand" + (spent ? " spent" : "") + (hand.length ? "" : " empty") }, hand.length ? hand.map(function (c, i) { return handCard(c, i, live); }) : [el("span", { class: "hint", text: emptyHandNote() })]));
    var actions = el("div", { class: "actions" });
    if (S.phase === "round") {
      actions.appendChild(el("button", { class: "btn primary", type: "button", id: "btn-main", onclick: chip, text: "Chip in" }));
      actions.appendChild(el("button", { class: "btn", type: "button", id: "btn-sit", onclick: sit, text: "Sit out" }));
    } else if (S.phase === "ready") {
      actions.appendChild(el("button", { class: "btn primary", type: "button", id: "btn-main", onclick: flip, text: g.check ? "Flip the check again" : "Flip the first check" }));
    } else if (S.phase === "result") {
      actions.appendChild(el("button", { class: "btn primary", type: "button", id: "btn-main", onclick: flip, text: "Flip the next check" }));
    } else if (S.phase === "over") {
      actions.appendChild(el("button", { class: "btn primary", type: "button", id: "btn-main", onclick: function () { S.night++; newNight(); window.scrollTo(0, 0); var m = $("btn-main"); if (m) m.focus({ preventScroll: true }); }, text: "Deal another night" }));
    } else {
      actions.appendChild(el("button", { class: "btn primary", type: "button", id: "btn-main", disabled: true, text: "Counting" }));
    }
    actions.appendChild(el("p", { class: "status", id: "status", "aria-live": "polite", text: statusText() }));
    you.appendChild(actions);
    refreshSelection();
    layoutHand();
  }

  /* A big hand fans out. Every card but the last in a row sits in a slot that can narrow (styles.css), so the
     cards overlap evenly and each shows its corner. Before a slot gets too narrow to tap, the hand breaks
     into even rows instead. */
  function layoutHand() {
    var hand = document.querySelector("#you .hand");
    if (!hand) return;
    var n = hand.querySelectorAll(".card").length;
    if (!n) { hand.style.gridTemplateColumns = ""; return; }
    var cols = function (k) { hand.style.gridTemplateColumns = k > 1 ? "repeat(" + (k - 1) + ", minmax(var(--strip), calc(var(--cw) + var(--gap)))) var(--cw)" : "var(--cw)"; };
    cols(n);
    var cs = getComputedStyle(hand), cw = parseFloat(cs.getPropertyValue("--cw")) || 64, strip = parseFloat(cs.getPropertyValue("--strip")) || 30;
    var room = hand.clientWidth;
    if (room <= 0) return;                                         // not on screen yet; the resize watcher calls again
    var fit = Math.max(1, Math.floor((room - cw) / strip) + 1);     // the most cards one row can hold
    var per = n > fit ? Math.ceil(n / Math.ceil(n / fit)) : n;
    if (per !== n) cols(per);
    /* When too little of a card shows for its face to be read, the hand turns to its corners, the way a
       held fan does: every card but the last in a row shows a large corner mark and no face. */
    var cards = hand.querySelectorAll(".card"), slot = per > 1 && n > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : cw;
    hand.classList.toggle("tight", slot < (parseFloat(cs.getPropertyValue("--tight")) || 0.86 * cw));
    for (var i = 0; i < n; i++) cards[i].classList.toggle("end", i === n - 1 || (i + 1) % per === 0);
  }

  /* On a small screen the tray can cover the foot of the check. Bring the line that matters back above it:
     the lanes while a round is open, the pile once it is counted. This only ever scrolls down. */
  function keepInView() {
    if (S.phase !== "round" && S.phase !== "counting" && S.phase !== "result") return;
    var tray = $("you"), mark = S.phase === "round" ? $("lanes") : document.querySelector("#foot .pile");
    if (!tray || !mark) return;
    var hidden = mark.getBoundingClientRect().bottom + 4 - tray.getBoundingClientRect().top;
    if (hidden > 0) window.scrollBy(0, Math.ceil(hidden));
  }

  function renderLog() {
    var list = $("log-list");
    list.textContent = "";
    if (!S.log.length) { list.appendChild(el("li", { class: "none", text: "Nothing yet. Flip the first check." })); return; }
    S.log.forEach(function (line) { list.appendChild(el("li", { text: line })); });
    list.scrollTop = list.scrollHeight;
  }

  function render() { renderBar(); renderCheck(); renderYou(); renderLog(); keepInView(); }

  /* ---------- settings and sheets ---------- */
  function syncControls() {
    var s = S.settings;
    ["sync", "tempo", "players"].forEach(function (name) {
      var r = document.querySelector('input[name="' + name + '"][value="' + s[name] + '"]');
      if (r) r.checked = true;
    });
    ["clock", "reveal", "peek", "specials", "refill"].forEach(function (name) { $("set-" + name).checked = !!s[name]; });
    var W = B.windows(TEMPO[s.tempo] || 1.15, s.sync), secs = function (x) { return (Math.round(x * 10) / 10) + " seconds"; };
    $("hand-note").textContent = "Hands start at " + [2, 3, 4, 5, 6].map(function (n) { return E.HAND_SIZE[n] + (n === 2 ? " cards for two players" : " for " + ["", "", "", "three", "four", "five", "six"][n]); }).join(", ") + ".";
    $("tempo-note").textContent = "At the " + s.tempo + " tempo, that is about " + secs(W.lead) + " to read the check and then about " + secs(W.beat) + " for each kind of bill.";
    $("sync-help").textContent = SYNC_HELP[s.sync];
    $("sync-note").textContent = "Right now they're set to " + s.sync + ". " + SYNC_HELP[s.sync];
    var rec = S.record;
    $("record-line").textContent = rec.nights ? "On this device: " + plural(rec.nights, "night") + ", " + rec.won + " of " + rec.of + " checks won, best night " + rec.best + "." : "";
    var changed = S.g && (S.g.players !== s.players || S.g.specials !== s.specials || S.g.refill !== s.refill);
    $("btn-new").textContent = changed ? "Deal a new night with these" : "Deal a new night";
  }
  function setSetting(name, value) {
    S.settings[name] = value;
    save(LS_SETTINGS, S.settings);
    syncControls();
    if (name === "clock" || name === "reveal" || name === "peek") { renderCheck(); renderYou(); }
  }
  var opener = null;
  function openSheet(id) {
    closeSheets();
    syncControls();
    opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    $(id).hidden = false; $("scrim").hidden = false;
    $("app").inert = true;                       // the table waits behind the sheet
    var c = $(id).querySelector("[data-close]"); if (c) c.focus();
  }
  function closeSheets() {
    if (!sheetOpen()) return;
    var a = document.activeElement;
    $("sheet-rules").hidden = true; $("sheet-settings").hidden = true; $("scrim").hidden = true;
    $("app").inert = false;
    if (a && a.blur && a.closest && a.closest(".sheet")) a.blur();
    var back = opener; opener = null;
    if (back && document.contains(back)) back.focus({ preventScroll: true });
  }
  function sheetOpen() { return !$("scrim").hidden; }

  function wire() {
    $("btn-rules").addEventListener("click", function () { openSheet("sheet-rules"); });
    $("btn-settings").addEventListener("click", function () { openSheet("sheet-settings"); });
    $("scrim").addEventListener("click", closeSheets);
    Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (b) { b.addEventListener("click", closeSheets); });
    ["sync", "tempo"].forEach(function (name) {
      Array.prototype.forEach.call(document.querySelectorAll('input[name="' + name + '"]'), function (r) {
        r.addEventListener("change", function () { if (r.checked) setSetting(name, r.value); });
      });
    });
    ["players"].forEach(function (name) {
      Array.prototype.forEach.call(document.querySelectorAll('input[name="' + name + '"]'), function (r) {
        r.addEventListener("change", function () { if (r.checked) setSetting(name, +r.value); });
      });
    });
    ["clock", "reveal", "peek", "specials", "refill"].forEach(function (name) {
      $("set-" + name).addEventListener("change", function () { setSetting(name, $("set-" + name).checked); });
    });
    $("btn-new").addEventListener("click", function () {
      S.night++; closeSheets(); newNight();
      var main = $("btn-main"); if (main) main.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });

    var list = $("persona-list");
    B.PERSONAS.forEach(function (p) { list.appendChild(el("li", null, [el("b", { text: p.name + ". " }), p.line])); });

    document.addEventListener("keydown", function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (sheetOpen()) { if (e.key === "Escape") closeSheets(); return; }
      var t = e.target, isCard = t && t.classList && t.classList.contains("card");
      var onControl = t && /^(BUTTON|INPUT|SUMMARY|A)$/.test(t.tagName) && !isCard;
      if (e.key >= "0" && e.key <= "9") {
        var hand = S.g.hands[0], c = hand[e.key === "0" ? 9 : +e.key - 1];     // 0 is the tenth card
        if (c && canAct()) { e.preventDefault(); toggle(c.id); }
      } else if (e.key === "Enter" && !onControl) { e.preventDefault(); primary(); }
      else if (e.key === " " && !onControl) {
        if (S.phase === "ready" || S.phase === "result") { e.preventDefault(); primary(); }
        else if (!isCard && S.phase !== "over") e.preventDefault();          // no page jump in the middle of a round
      }
      else if ((e.key === "s" || e.key === "S") && canAct()) { e.preventDefault(); sit(); }
    });
    document.addEventListener("visibilitychange", function () { S.last = performance.now(); });
    var trayWidth = -1, refit = function () { var w = $("you").clientWidth; if (w !== trayWidth) { trayWidth = w; layoutHand(); } };
    if (window.ResizeObserver) new ResizeObserver(refit).observe($("you")); else window.addEventListener("resize", refit);
  }

  /* ---------- start, and survive a reload ---------- */
  function start(data) {
    data = data || {};
    var stored = load(LS_SETTINGS) || {}, k;
    [stored, data.settings].forEach(function (old) {          // saved by an older build: let the new defaults through
      if (old && old.v !== SETTINGS_V) RESET_ON_UPGRADE.forEach(function (key) { delete old[key]; });
    });
    S.settings = {};
    for (k in DEFAULTS) S.settings[k] = (data.settings && k in data.settings) ? data.settings[k] : (k in stored ? stored[k] : DEFAULTS[k]);
    S.settings.v = SETTINGS_V;
    if (!TEMPO[S.settings.tempo]) S.settings.tempo = DEFAULTS.tempo;
    if (!B.SYNC[S.settings.sync]) S.settings.sync = DEFAULTS.sync;
    S.record = (data.record && "of" in data.record ? data.record : null) || load(LS_RECORD) || S.record;
    wire();
    if (data.g && data.g.v === 5 && data.g.hands) {
      S.g = data.g; S.night = data.night || 1; S.log = data.log || [];
      if (S.g.phase === "round") E.abortRound(S.g);
      S.res = S.g.last; S.pile = S.res && S.res.cards ? sortedForShow(S.res.cards) : []; S.shown = S.pile.length;
      S.phase = S.g.phase === "over" ? "over" : (S.g.phase === "result" && S.res) ? "result" : "ready";
      if (S.phase === "ready" && S.g.phase === "result") S.g.phase = "ready";
      S.W = null;
      syncControls(); render();
    } else { syncControls(); newNight(); }
    var hot = window.claude && window.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(function () { return { settings: S.settings, g: S.g, night: S.night, log: S.log, record: S.record }; });
  }
  var hot = window.claude && window.claude.hot;
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data ? hot.data : {});

  window.KTC.app = { state: S };     // for poking at from the console
})();
