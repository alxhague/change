/* Keep the Change: rules engine.
   Pure state and rules, no DOM and no clock. Everything in a game object is plain JSON,
   so a game can be saved and restored. Used by the page and by the headless tests.

   The night: five checks, one round each: two small, two medium and one large, in an order nobody
   knows. Everyone gets one play per round. Cover the check and it is won; come up short and it is
   lost. The pile is gone either way. Hands do not refill. Landing within a dollar of the check
   earns every player a bonus card, and landing on it exactly earns every player two. The score is
   the number of checks won.

   The checks are priced so that the cards a table is dealt can nearly always pay all five, if the
   table splits them well. tests/deals.js measures that. */
(function (root) {
  "use strict";

  var CASH_COUNTS = [[50, 4], [20, 6], [10, 14], [5, 23], [1, 25]];   // 72 cards, $600
  var SPECIAL_COUNTS = [["double", 2], ["change", 3], ["lint", 3], ["even", 2], ["house", 1]];
  /* The check deck: name, amount, price band. Band 1 is marked $, band 2 $$, band 3 $$$. */
  var CHECKS = [
    ["Coffee", 6, 1], ["Bagels", 8, 1], ["Tacos", 9, 1], ["Movie tickets", 11, 1], ["Late-night diner", 13, 1],
    ["Bowling", 16, 2], ["Brunch", 19, 2], ["Karaoke", 22, 2], ["Concert tickets", 25, 2], ["Sushi", 28, 2],
    ["Birthday dinner", 34, 3], ["Tasting menu", 39, 3], ["Bar tab", 45, 3], ["Steakhouse", 52, 3]
  ];
  var NIGHT_MIX = [2, 2, 1];                                           // a night: this many checks from each band, $83 to $129 in all
  var NIGHT = 5;                                                       // checks in a night
  var HAND_SIZE = { 2: 10, 3: 7, 4: 5, 5: 4, 6: 4 };                   // twenty cards or a few more on the table, whatever its size
  /* How you get home, by the share of the night's checks you won. */
  var HOME = [[1, "Car service"], [0.8, "Split a cab"], [0.6, "Night bus"], [0.4, "Walked home"], [0, "Washing dishes"]];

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
      v: 5,
      players: n,
      handSize: opts.handSize || HAND_SIZE[n],
      specials: !!opts.specials,
      refill: !!opts.refill,     // off in the game as designed: a dial for trying the other way
      rngState: (opts.seed == null ? Math.floor(Math.random() * 4294967296) : opts.seed) | 0,
      deck: [], till: [], hands: [],
      queue: [], rest: [], done: [],
      check: null, owed: 0, round: -1,
      stacks: [], outs: [], moved: [],
      phase: "ready",            // ready | round | result | over
      last: null,                // result of the last count
      wins: 0, exacts: 0, tips: 0, wasted: 0, bonusCards: 0, spent: 0, nextId: 1
    };
    var i, k;
    for (i = 0; i < CASH_COUNTS.length; i++)
      for (k = 0; k < CASH_COUNTS[i][1]; k++) g.deck.push({ id: g.nextId++, k: "cash", v: CASH_COUNTS[i][0] });
    g.totalCash = cashIn(g.deck);
    if (g.specials)
      for (i = 0; i < SPECIAL_COUNTS.length; i++)
        for (k = 0; k < SPECIAL_COUNTS[i][1]; k++) g.deck.push({ id: g.nextId++, k: SPECIAL_COUNTS[i][0], v: 0 });
    g.cards = g.deck.length;
    shuffle(g, g.deck);

    /* Tonight's checks: so many from each band, then shuffled so nobody knows the order.
       opts.checks, a dial for the tests, deals that many at random from the whole deck instead. */
    var checks = shuffle(g, CHECKS.map(function (c) { return { name: c[0], amount: c[1], band: c[2] || 0 }; }));
    if (opts.checks) {
      g.queue = checks.slice(0, Math.max(1, Math.min(checks.length, opts.checks)));
      g.rest = checks.slice(g.queue.length);
    } else {
      var need = NIGHT_MIX.slice();
      g.queue = []; g.rest = [];
      for (i = 0; i < checks.length; i++) {
        var band = checks[i].band;
        if (band && need[band - 1] > 0) { need[band - 1]--; g.queue.push(checks[i]); } else g.rest.push(checks[i]);
      }
      shuffle(g, g.queue);
    }
    g.nightLength = g.queue.length;                // g.rest is back in the box; nobody knows which checks those are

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
  var KIND_ORDER = { cash: 0, change: 1, even: 2, double: 3, house: 4, lint: 5 };
  function sortHand(h) {
    h.sort(function (a, b) { return (KIND_ORDER[a.k] - KIND_ORDER[b.k]) || (b.v - a.v) || (a.id - b.id); });
  }

  /* ---- a round ---- */
  function startRound(g) {
    if (g.phase === "over" || g.phase === "round") return false;
    if (!g.check) {
      if (!g.queue.length) return false;
      g.check = g.queue.shift();
      g.owed = g.check.amount;
      g.round++;
    }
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
    g.phase = "ready";                 // g.check stays, so startRound flips the same check again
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

  /* One play per player per round: a stack of any size... */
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

  /* ...or sitting out. */
  function sitOut(g, seat, t) {
    if (g.phase !== "round" || g.moved[seat]) return false;
    g.outs.push({ seat: seat, t: t });
    g.moved[seat] = true;
    return true;
  }

  function finish(g, res) {
    g.done.push({ name: g.check.name, amount: g.check.amount, band: g.check.band || 0, won: res.covered, how: res.how, diff: res.diff, bonus: res.bonus });
    g.check = null; g.owed = 0;
    g.last = res;
    g.phase = g.queue.length ? "result" : "over";
    return res;
  }

  /* On the house: played face-up as your play. The check is won for free and every stack goes back. */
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
    g.stacks = []; g.outs = [];
    g.wins++;
    return finish(g, {
      type: "house", seat: seat, t: t, check: g.check, owedBefore: g.owed, round: g.round,
      covered: true, exact: false, how: "free", diff: 0, tip: 0, over: 0, value: 0, cash: 0,
      cards: [], byStack: [], outs: [], bonus: 0, bonusTo: [], drew: g.refill ? topUp(g) : null
    });
  }

  function everyoneMoved(g) {
    for (var s = 0; s < g.players; s++) if (!g.moved[s]) return false;
    return true;
  }

  /* Bonus cards: everyone draws, one card at a time around the table from the Host, while the ATM lasts.
     After the last check of the night there is nothing left to pay for, so nobody draws. */
  function bonusDraw(g, each) {
    var to = [], s;
    if (!g.queue.length) return to;
    for (var lap = 0; lap < each; lap++)
      for (s = 0; s < g.players && g.deck.length; s++) { g.hands[s].push(g.deck.pop()); to.push(s); }
    for (s = 0; s < g.players; s++) sortHand(g.hands[s]);
    g.bonusCards += to.length;
    return to;
  }

  /* The count. Cash first, doubled once per Double. With a Call it even in the pile, a pile in the same
     tens as the check counts as an exact match, whatever the ones. Otherwise Loose change covers up to
     $5 each of any shortfall. Bonus cards go by the pile itself, before any Loose change: on the nose
     (or called even) is two for every player, a dollar either way is one for every player. */
  function count(g) {
    if (g.phase !== "round" || !everyoneMoved(g)) return null;
    var cash = 0, doubles = 0, changes = 0, evens = 0, lint = 0, cards = [], byStack = [];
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
        else if (c.k === "even") evens++;
        else if (c.k === "lint") lint++;
      }
    }
    var pile = cash * Math.pow(2, doubles);
    var evened = evens > 0 && Math.floor(pile / 10) === Math.floor(g.owed / 10);
    var value = pile, changeUsed = 0;
    if (!evened && value < g.owed && changes) { changeUsed = Math.min(g.owed - value, 5 * changes); value += changeUsed; }
    var res = {
      type: "count", check: g.check, owedBefore: g.owed, round: g.round,
      cash: cash, doubles: doubles, changes: changes, evens: evens, lint: lint, changeUsed: changeUsed,
      pile: pile, value: value, evened: evened, cards: cards, byStack: byStack, outs: g.outs.slice()
    };
    g.till = g.till.concat(cards);
    g.spent += cash;
    g.stacks = []; g.outs = [];
    res.diff = evened ? 0 : pile - g.owed;            // how far the pile itself landed from the check
    res.covered = evened || value >= g.owed;
    if (res.covered) {
      res.over = Math.max(0, value - g.owed);
      res.tip = Math.max(0, cash - g.owed);           // cash that went past the check: what a Double adds was never cash
      res.exact = res.diff === 0;
      res.how = res.exact ? "exact" : "paid";
      g.wins++; g.tips += res.tip;
      if (res.exact) g.exacts++;
    } else {
      res.short = g.owed - value;
      res.how = cards.length ? "short" : "passed";    // passed: nobody put anything in
      g.wasted += cash;
    }
    res.drew = g.refill ? topUp(g) : null;
    res.bonus = cards.length ? (res.diff === 0 ? 2 : Math.abs(res.diff) === 1 ? 1 : 0) : 0;
    res.bonusTo = bonusDraw(g, res.bonus);
    return finish(g, res);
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
  function cashInHands(g) { var s = 0; for (var i = 0; i < g.players; i++) s += cashIn(g.hands[i]); return s; }
  function cardsInHands(g) { var n = 0; for (var i = 0; i < g.players; i++) n += g.hands[i].length; return n; }
  /* What a card nobody has seen is worth on average. Public: every count is public. */
  function unseenAverage(g) { return (g.totalCash - g.spent) / Math.max(1, g.cards - g.till.length); }
  function home(wins, total) {
    var share = total ? wins / total : 0;
    for (var i = 0; i < HOME.length; i++) if (share >= HOME[i][0] - 1e-9) return HOME[i][1];
    return HOME[HOME.length - 1][1];
  }

  /* Every card must be somewhere, and the cash must add up. Used by the tests. */
  function audit(g) {
    var all = everything(g).concat(g.till);
    var ids = {};
    for (var i = 0; i < all.length; i++) { if (ids[all[i].id]) return "duplicate card " + all[i].id; ids[all[i].id] = 1; }
    if (all.length !== g.cards) return "expected " + g.cards + " cards, found " + all.length;
    if (cashIn(all) !== g.totalCash) return "cash adds up to " + cashIn(all);
    if (g.done.length + g.queue.length + (g.check ? 1 : 0) !== g.nightLength) return "checks do not add up";
    return null;
  }

  root.KTC = root.KTC || {};
  root.KTC.engine = {
    CASH_COUNTS: CASH_COUNTS, SPECIAL_COUNTS: SPECIAL_COUNTS, CHECKS: CHECKS, NIGHT: NIGHT, NIGHT_MIX: NIGHT_MIX, HAND_SIZE: HAND_SIZE, HOME: HOME,
    newGame: newGame, startRound: startRound, abortRound: abortRound, chipIn: chipIn, sitOut: sitOut, playHouse: playHouse,
    everyoneMoved: everyoneMoved, count: count, topUp: topUp, sortHand: sortHand,
    cashIn: cashIn, countKind: countKind, cashInHands: cashInHands, cardsInHands: cardsInHands, unseenAverage: unseenAverage,
    home: home, audit: audit, rnd: rnd
  };
})(typeof window !== "undefined" ? window : globalThis);
