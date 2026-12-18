/* Keep the Change: rules engine.
   Pure state and rules, no DOM and no clock. Everything in a game object is plain JSON,
   so a game can be saved and restored. Used by the page and by the headless tests. */
(function (root) {
  "use strict";

  var CASH_COUNTS = [[20, 6], [10, 14], [5, 23], [1, 25]];          // 68 cards, $400
  var CORE_CHECKS = [
    ["Coffee", 9], ["Bagels", 13], ["Tacos", 21], ["Movie tickets", 26], ["Bowling", 30],
    ["Brunch", 34], ["Karaoke", 37], ["Sushi", 45], ["Birthday dinner", 52], ["Tasting menu", 58]
  ];
  var SMALL_TABLE_CHECK = ["Parking", 11];                            // with 2 or 3 players
  var SPECIAL_CHECKS = [["Late-night diner", 28], ["Concert tickets", 41]];
  var SPECIAL_COUNTS = [["double", 2], ["change", 3], ["lint", 3], ["house", 1]];
  var HAND_SIZE = { 2: 7, 3: 6, 4: 5, 5: 5, 6: 5 };
  var LADDER = [[45, "Car service"], [25, "Split a cab"], [10, "Night bus"], [0, "Walked"]];

  /* ---- random numbers: a small seeded generator whose state lives in the game ---- */
  function rnd(g) {
    g.rngState = (g.rngState + 0x6D2B79F5) | 0;
    var t = Math.imul(g.rngState ^ (g.rngState >>> 15), 1 | g.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffle(g, arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rnd(g) * (i + 1));
      var x = arr[i]; arr[i] = arr[j]; arr[j] = x;
    }
    return arr;
  }

  /* ---- setup ---- */
  function newGame(opts) {
    opts = opts || {};
    var n = Math.max(2, Math.min(6, opts.players || 4));
    var g = {
      v: 2,
      players: n,
      handSize: opts.handSize || HAND_SIZE[n],
      specials: !!opts.specials,
      apology: opts.apology || 5,
      rngState: (opts.seed == null ? Math.floor(Math.random() * 4294967296) : opts.seed) | 0,
      deck: [], till: [], hands: [],
      queue: [], paid: [],
      check: null, owed: 0, round: 0,
      stacks: [], outs: [], moved: [],
      phase: "ready",            // ready | round | result | won | lost
      last: null,                // result of the last count
      tips: 0, apologies: 0, exacts: 0, spent: 0, nextId: 1
    };
    var i, k;
    for (i = 0; i < CASH_COUNTS.length; i++)
      for (k = 0; k < CASH_COUNTS[i][1]; k++) g.deck.push({ id: g.nextId++, k: "cash", v: CASH_COUNTS[i][0] });
    if (g.specials)
      for (i = 0; i < SPECIAL_COUNTS.length; i++)
        for (k = 0; k < SPECIAL_COUNTS[i][1]; k++) g.deck.push({ id: g.nextId++, k: SPECIAL_COUNTS[i][0], v: 0 });
    shuffle(g, g.deck);

    var checks = CORE_CHECKS.slice();
    if (n <= 3) checks.push(SMALL_TABLE_CHECK);
    if (g.specials) checks = checks.concat(SPECIAL_CHECKS);
    g.queue = shuffle(g, checks.map(function (c) { return { name: c[0], amount: c[1] }; }));
    g.checksTotal = g.queue.reduce(function (s, c) { return s + c.amount; }, 0);
    g.nightLength = g.queue.length;

    for (i = 0; i < n; i++) { g.hands.push([]); g.moved.push(false); }
    topUp(g);
    return g;
  }

  /* Host (seat 0) first, then clockwise, one seat at a time up to hand size. */
  function topUp(g) {
    var drew = [];
    for (var s = 0; s < g.players; s++) {
      drew.push(0);
      while (g.hands[s].length < g.handSize && g.deck.length) { g.hands[s].push(g.deck.pop()); drew[s]++; }
      sortHand(g.hands[s]);
    }
    return drew;
  }
  var KIND_ORDER = { cash: 0, change: 1, double: 2, house: 3, lint: 4 };
  function sortHand(h) {
    h.sort(function (a, b) { return (KIND_ORDER[a.k] - KIND_ORDER[b.k]) || (b.v - a.v) || (a.id - b.id); });
  }

  /* ---- a round ---- */
  function startRound(g) {
    if (g.phase === "won" || g.phase === "lost") return false;
    if (!g.check) {
      if (!g.queue.length) return false;
      g.check = g.queue.shift();
      g.owed = g.check.amount;
      g.round = -1;
      g.checkApologies = 0;
    }
    g.round++;
    g.stacks = []; g.outs = []; g.last = null;
    for (var s = 0; s < g.players; s++) {
      g.moved[s] = false;
      if (!g.hands[s].length) { g.moved[s] = true; g.outs.push({ seat: s, t: 0, empty: true }); }
    }
    g.phase = "round";
    return true;
  }

  /* Undo a round in progress: stacks go back to their owners and the check waits to be flipped again. */
  function abortRound(g) {
    if (g.phase !== "round") return;
    for (var i = 0; i < g.stacks.length; i++) {
      var st = g.stacks[i];
      g.hands[st.seat] = g.hands[st.seat].concat(st.cards);
      sortHand(g.hands[st.seat]);
    }
    g.stacks = []; g.outs = [];
    for (var s = 0; s < g.players; s++) g.moved[s] = false;
    g.round--;                         // startRound will count it again
    g.phase = "ready";
  }

  function findCards(hand, ids) {
    var out = [];
    for (var i = 0; i < ids.length; i++) {
      var c = null;
      for (var j = 0; j < hand.length; j++) if (hand[j].id === ids[i]) { c = hand[j]; break; }
      if (!c || out.indexOf(c) >= 0) return null;
      out.push(c);
    }
    return out;
  }

  function chipIn(g, seat, ids, t) {
    if (g.phase !== "round" || g.moved[seat] || !ids || !ids.length) return false;
    var cards = findCards(g.hands[seat], ids);
    if (!cards) return false;
    for (var i = 0; i < cards.length; i++) if (cards[i].k === "house") return false;   // played on its own
    g.hands[seat] = g.hands[seat].filter(function (c) { return cards.indexOf(c) < 0; });
    g.stacks.push({ seat: seat, t: t, cards: cards });
    g.moved[seat] = true;
    return true;
  }

  function sitOut(g, seat, t) {
    if (g.phase !== "round" || g.moved[seat]) return false;
    g.outs.push({ seat: seat, t: t });
    g.moved[seat] = true;
    return true;
  }

  /* On the house: played face-up as a move. The check is free; stacks go back to their owners. */
  function playHouse(g, seat, t) {
    if (g.phase !== "round" || g.moved[seat]) return false;
    var idx = -1;
    for (var i = 0; i < g.hands[seat].length; i++) if (g.hands[seat][i].k === "house") { idx = i; break; }
    if (idx < 0) return false;
    g.till.push(g.hands[seat].splice(idx, 1)[0]);
    for (var s = 0; s < g.stacks.length; s++) {
      var st = g.stacks[s];
      g.hands[st.seat] = g.hands[st.seat].concat(st.cards);
      sortHand(g.hands[st.seat]);
    }
    var res = {
      type: "house", seat: seat, t: t, check: g.check, owedBefore: g.owed,
      covered: true, exact: false, tip: 0, value: 0, cards: [], byStack: []
    };
    g.stacks = []; g.outs = [];
    g.paid.push({ name: g.check.name, amount: g.check.amount, free: true, rounds: g.round + 1, tip: 0, exact: false });
    g.check = null; g.owed = 0;
    res.drew = topUp(g);
    g.last = res;
    g.phase = g.queue.length ? "result" : "won";
    return res;
  }

  function everyoneMoved(g) {
    for (var s = 0; s < g.players; s++) if (!g.moved[s]) return false;
    return true;
  }

  /* The count. Cash first, doubled once per Double; then Loose change covers up to $5 each of any shortfall. */
  function count(g) {
    if (g.phase !== "round" || !everyoneMoved(g)) return null;
    var cash = 0, doubles = 0, changes = 0, lint = 0, cards = [], byStack = [];
    g.stacks.sort(function (a, b) { return a.t - b.t; });
    for (var i = 0; i < g.stacks.length; i++) {
      var st = g.stacks[i];
      byStack.push({ seat: st.seat, t: st.t, cards: st.cards.slice() });
      for (var j = 0; j < st.cards.length; j++) {
        var c = st.cards[j];
        cards.push(c);
        if (c.k === "cash") cash += c.v;
        else if (c.k === "double") doubles++;
        else if (c.k === "change") changes++;
        else if (c.k === "lint") lint++;
      }
    }
    var value = cash * Math.pow(2, doubles);
    var changeUsed = 0;
    if (value < g.owed && changes) { changeUsed = Math.min(g.owed - value, 5 * changes); value += changeUsed; }
    var res = {
      type: "count", check: g.check, owedBefore: g.owed, round: g.round,
      cash: cash, doubles: doubles, changes: changes, lint: lint, changeUsed: changeUsed,
      value: value, cards: cards, byStack: byStack, outs: g.outs.slice()
    };
    g.till = g.till.concat(cards);
    g.spent += cash;
    g.stacks = []; g.outs = [];
    if (value >= g.owed) {
      res.covered = true;
      res.tip = value - g.owed;
      res.exact = res.tip === 0;
      g.tips += res.tip;
      if (res.exact) g.exacts++;
      g.paid.push({ name: g.check.name, amount: g.check.amount, rounds: g.round + 1, tip: res.tip, exact: res.exact, apologies: g.checkApologies });
      g.check = null; g.owed = 0;
      res.drew = topUp(g);
      g.phase = g.queue.length ? "result" : "won";
    } else {
      res.covered = false;
      res.short = g.owed - value;
      g.owed = res.short + g.apology;
      res.newOwed = g.owed;
      g.apologies++; g.checkApologies++;
      res.drew = topUp(g);
      g.phase = canStillPay(g) ? "result" : "lost";
    }
    g.last = res;
    return res;
  }

  /* ---- reading the table ---- */
  function cashIn(cards) { var s = 0; for (var i = 0; i < cards.length; i++) if (cards[i].k === "cash") s += cards[i].v; return s; }
  function countKind(cards, k) { var n = 0; for (var i = 0; i < cards.length; i++) if (cards[i].k === k) n++; return n; }
  function everything(g) {
    var all = g.deck.slice();
    for (var s = 0; s < g.players; s++) all = all.concat(g.hands[s]);
    for (var i = 0; i < g.stacks.length; i++) all = all.concat(g.stacks[i].cards);
    return all;
  }
  function cashLeft(g) { return cashIn(everything(g)); }
  function canStillPay(g) {
    var all = everything(g);
    if (countKind(all, "house")) return true;
    return cashIn(all) * Math.pow(2, countKind(all, "double")) + 5 * countKind(all, "change") >= g.owed;
  }
  /* Spare cash: what the table gets home with if everything still owed is paid exactly.
     Public information, since every count is public. */
  function spare(g) {
    var owing = g.owed;
    for (var i = 0; i < g.queue.length; i++) owing += g.queue[i].amount;
    return 400 - g.spent - owing;
  }
  function ladder(amount) { for (var i = 0; i < LADDER.length; i++) if (amount >= LADDER[i][0]) return LADDER[i][1]; return "Walked"; }

  /* Every card must be somewhere, and the cash must add up. Used by the tests. */
  function audit(g) {
    var all = everything(g).concat(g.till);
    var ids = {};
    for (var i = 0; i < all.length; i++) { if (ids[all[i].id]) return "duplicate card " + all[i].id; ids[all[i].id] = 1; }
    var want = 68 + (g.specials ? 9 : 0);
    if (all.length !== want) return "expected " + want + " cards, found " + all.length;
    if (cashIn(all) !== 400) return "cash adds up to " + cashIn(all);
    return null;
  }

  root.KTC = root.KTC || {};
  root.KTC.engine = {
    CASH_COUNTS: CASH_COUNTS, CORE_CHECKS: CORE_CHECKS, SPECIAL_CHECKS: SPECIAL_CHECKS, SMALL_TABLE_CHECK: SMALL_TABLE_CHECK,
    SPECIAL_COUNTS: SPECIAL_COUNTS, HAND_SIZE: HAND_SIZE, LADDER: LADDER,
    newGame: newGame, startRound: startRound, abortRound: abortRound, chipIn: chipIn, sitOut: sitOut, playHouse: playHouse,
    everyoneMoved: everyoneMoved, count: count, topUp: topUp, sortHand: sortHand,
    cashIn: cashIn, countKind: countKind, cashLeft: cashLeft, canStillPay: canStillPay, spare: spare, ladder: ladder, audit: audit, rnd: rnd
  };
})(typeof window !== "undefined" ? window : globalThis);
