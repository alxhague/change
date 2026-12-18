/* Keep the Change: the AI players.
   They see only what a person at the table sees: what is owed, who has moved, when, and how thick
   each stack is. They never look at another hand or inside a stack.

   Their shared language:
   - A round has four beats, then last call. The beats belong to $20s, $10s, $5s and $1s, in that order.
   - In a beat you may slide in a stack of that beat's bill and nothing else: two cards in the $10 beat
     means $20. You put in as many as fit under what still looks owed.
   - The one exception is "I've got the rest": if you can make exactly what still looks owed, with the
     beat's bill as your biggest card, you slide that in instead. Because it could not be a plain
     stack of the beat's bill without going over, everyone can tell which of the two it is.
   - In last call, whoever can round up for the least goes first. Everyone else sits out.
   They read every stack, including yours, by the same rule. */
(function (root) {
  "use strict";
  var E = root.KTC.engine;
  var DEN = [20, 10, 5, 1];
  var FREQ = { 20: 6, 10: 14, 5: 23, 1: 25 };
  var GREED = 0.25;                       // how strongly a thick stack is assumed to be a full one

  /* slot: where in a beat they like to move (0 = the top, 1 = the tail). drift: how sloppy their timing is,
     as a multiple of the table's. generous: the most they will overpay to round up. */
  var PERSONAS = [
    { name: "Rafa", slot: 0.10, drift: 1.0, react: 0.15, generous: 7, patience: 3.2, line: "First in on every beat, sometimes a beat early." },
    { name: "Juno", slot: 0.36, drift: 0.6, react: 0.15, generous: 6, patience: 3.6, line: "Keeps good time. The one to trust." },
    { name: "Bea", slot: 0.58, drift: 0.9, react: 0.15, generous: 4, patience: 4.2, line: "Would sooner apologize than overpay." },
    { name: "Otto", slot: 0.86, drift: 1.0, react: 0.18, generous: 8, patience: 4.0, line: "At the tail of every beat, sometimes a beat late." },
    { name: "Mika", slot: 0.50, drift: 1.7, react: 0.15, generous: 9, patience: 2.6, line: "Timing all over the place." }
  ];
  /* How well the table keeps time. drift is in seconds at normal tempo; lapse is the chance of
     not noticing a stack that has only just landed. */
  var SYNC = {
    tight: { drift: 0.03, lapse: 0, pad: 0 },        // a table that has found the language
    loose: { drift: 0.8, lapse: 0.12, pad: 0.3 },    // good, fallible company
    messy: { drift: 1.2, lapse: 0.2, pad: 0.5 }
  };

  /* The clock for one round, in seconds, stretched or squeezed by the tempo setting. The lead-in is
     time to read the check; a stack that lands in it counts as the $20 beat. */
  function windows(f, sync) {
    f = f || 1;
    var lead = 1.8 * f, beat = 2.1 * f, sy = SYNC[sync] || SYNC.loose;
    return { f: f, lead: lead, beat: beat, close: lead + 4 * beat, tail: 7 * f, drift: sy.drift, lapse: sy.lapse, pad: sy.pad };
  }
  function beatIndex(t, W) {
    if (t < W.lead) return 0;
    var i = Math.floor((t - W.lead) / W.beat);
    return i >= 4 ? "close" : i;
  }

  /* ---- reading a stack from the outside ---- */
  var FACT = [1, 1, 2, 6, 24, 120, 720, 5040];
  function extraValue(d, extra, room) {
    if (extra <= 0) return 0;
    var ds = DEN.filter(function (v) { return v <= d; });
    var totW = 0, totV = 0;
    (function rec(i, left, sum, w) {
      if (left === 0) { var ww = w * (1 + GREED * sum); totW += ww; totV += ww * sum; return; }
      if (i >= ds.length) return;
      for (var c = 0; c <= left; c++) {
        var s2 = sum + c * ds[i];
        if (s2 > room + 1e-9) break;
        rec(i + 1, left - c, s2, w * Math.pow(FREQ[ds[i]], c) / FACT[Math.min(c, 7)]);
      }
    })(0, extra, 0, 1);
    return totW ? totV / totW : extra;
  }
  /* Can n cards, none bigger than maxDen, add up to exactly target? */
  function canMake(target, n, maxDen) {
    if (n === 0) return target === 0;
    if (target < n || target > n * maxDen) return false;
    for (var i = 0; i < DEN.length; i++)
      if (DEN[i] <= maxDen && canMake(target - DEN[i], n - 1, DEN[i])) return true;
    return false;
  }
  function readStack(k, t, remBefore, W) {
    var b = beatIndex(t, W);
    if (b === "close") return remBefore > 0.5 ? remBefore : 0;        // a last-call stack is trusted to cover
    var d = DEN[b], plain = k * d;
    if (remBefore <= 0.5 || plain <= remBefore + 0.5) return plain;   // a plain stack of the beat's bill
    var r = Math.round(remBefore);
    if (canMake(r - d, k - 1, d)) return remBefore;                   // "I've got the rest"
    if (remBefore < d) return d + (k - 1);                            // one bill over, on purpose
    return Math.min(remBefore, d + extraValue(d, k - 1, remBefore - d));   // neither: a best guess
  }
  /* What still looks owed to someone who has seen every stack that landed by time `seen`. */
  function remaining(g, seen, W) {
    var rem = g.owed, list = [];
    var st = g.stacks.slice().sort(function (a, b) { return a.t - b.t; });
    for (var i = 0; i < st.length; i++) {
      if (st[i].t > seen) break;
      var est = readStack(st[i].cards.length, st[i].t, rem, W);
      list.push({ seat: st[i].seat, t: st[i].t, k: st[i].cards.length, est: est });
      rem -= est;
    }
    return { rem: rem, list: list };
  }

  /* ---- choosing what to put in ---- */
  /* Every total a set of cards can make, each with the fewest cards that make it.
     With mustHave, only stacks that include a card of that value count. */
  function subsetSums(cash, mustHave) {
    var n = cash.length, best = {};
    for (var m = 0; m < (1 << n); m++) {
      var s = 0, cards = [], has = !mustHave;
      for (var i = 0; i < n; i++) if (m & (1 << i)) { s += cash[i].v; cards.push(cash[i]); if (cash[i].v === mustHave) has = true; }
      if (has && (!best[s] || cards.length < best[s].length)) best[s] = cards;
    }
    return best;
  }
  /* In the beat for bill d: the rest exactly if I can make it, otherwise as many d's as fit. */
  function beatStack(cash, d, rem) {
    var r = Math.round(rem);
    var small = cash.filter(function (c) { return c.v <= d; });
    var sums = subsetSums(small, d);
    if (sums[r]) return sums[r];
    var out = [];
    for (var i = 0; i < cash.length; i++) if (cash[i].v === d && (out.length + 1) * d <= rem + 0.5) out.push(cash[i]);
    return out;
  }
  /* A sloppy habit: tucking a couple of smaller bills under a plain stack. The table will misread it. */
  function padStack(stack, cash, d, rem) {
    var total = stack.reduce(function (a, c) { return a + c.v; }, 0), out = stack.slice(), added = 0;
    if (stack.some(function (c) { return c.v !== d; })) return stack;
    cash.filter(function (c) { return c.v < d; }).sort(function (a, b) { return b.v - a.v; }).forEach(function (c) {
      if (added < 2 && total + c.v <= rem + 1e-9) { out.push(c); total += c.v; added++; }
    });
    return out;
  }
  function gauss(rand) {
    var u = 0, v = 0;
    while (u === 0) u = rand();
    v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  function ids(cards) { return cards.map(function (c) { return c.id; }); }

  function Brain(persona, seat) { this.p = persona; this.seat = seat; this.next = Infinity; }

  Brain.prototype.reset = function (g, W, rand) {
    this.W = W; this.rand = rand;
    this.beat = 0;                         // the beat this player believes it is in
    this.next = this.slotTime(0);
    if (g.hands[this.seat].some(function (c) { return c.k === "house"; }))
      this.next = Math.min(this.next, W.lead * (0.5 + 0.4 * rand()));
  };
  Brain.prototype.slotTime = function (b) {
    var W = this.W, p = this.p, lo = W.lead + b * W.beat;
    var t = lo + (0.08 + 0.84 * p.slot) * W.beat + gauss(this.rand) * p.drift * W.drift * W.f;
    return Math.max(0.2 * W.f, t);
  };
  /* Called when someone else moves, so a waiting player looks up again soon. */
  Brain.prototype.nudge = function (t) {
    var W = this.W, p = this.p;
    if (t >= W.close - 0.01) this.next = Math.min(this.next, t + (p.react + 0.1 + 0.3 * p.slot) * W.f);
  };

  /* Returns null (keep waiting) or {type:"chip", ids}, {type:"sit"}, {type:"house"}. `humanSeat` may be null. */
  Brain.prototype.think = function (g, t, humanSeat) {
    var me = this.seat, W = this.W, p = this.p;
    if (g.moved[me]) { this.next = Infinity; return null; }
    var hand = g.hands[me];
    var cash = hand.filter(function (c) { return c.k === "cash"; });
    var lint = hand.filter(function (c) { return c.k === "lint"; });
    var dbl = hand.filter(function (c) { return c.k === "double"; });
    var chg = hand.filter(function (c) { return c.k === "change"; });
    var house = hand.some(function (c) { return c.k === "house"; });

    if (house && (g.owed >= 40 || (g.deck.length === 0 && g.owed >= 20))) return { type: "house" };

    var seen = t - p.react * W.f;
    if (W.lapse && this.rand() < W.lapse) seen -= 1.0 * W.f;          // looked away for a moment
    var rem = remaining(g, seen, W).rem;
    /* A player acts on the beat it meant to hit. When its timing drifts, the stack can land in a
       neighbouring beat, and the table will read it as that beat's bill. */
    if (this.beat !== "close" && t >= W.close + 0.5 * W.beat) this.beat = "close";
    var b = this.beat;

    if (b !== "close") {
      if (rem <= 0.5) return { type: "sit" };
      if (dbl.length || chg.length) { this.beat = "close"; this.next = W.close + (0.2 + 1.2 * p.slot) * W.f; return null; }   // hang back
      var d = DEN[b];
      if (d <= rem + 0.5 && cash.some(function (c) { return c.v === d; })) {
        var stack = beatStack(cash, d, rem);
        if (W.pad && this.rand() < W.pad) stack = padStack(stack, cash, d, rem);
        return { type: "chip", ids: ids(stack.concat(lint)) };
      }
      if (b < 3) { this.beat = b + 1; this.next = Math.max(t + 0.05, this.slotTime(b + 1)); }
      else { this.beat = "close"; this.next = W.close + (0.2 + 1.2 * p.slot) * W.f; }
      return null;
    }

    /* last call */
    var plan = this.closePlan(g, rem, cash, dbl, chg, lint);
    var waitHuman = (humanSeat != null && !g.moved[humanSeat]) ? p.patience * W.f : 0;
    var due = W.close + waitHuman + (0.2 + 1.2 * p.slot) * W.f + Math.min(plan.over, 12) * 0.3 * W.f;
    if (t + 1e-6 < due) { this.next = due; return null; }
    if (plan.sit) return plan.dump && plan.dump.length ? { type: "chip", ids: ids(plan.dump) } : { type: "sit" };
    return { type: "chip", ids: ids(plan.cards) };
  };

  Brain.prototype.closePlan = function (g, rem, cash, dbl, chg, lint) {
    if (rem <= 0.5) return { sit: true, over: 0, dump: lint };
    var sums = subsetSums(cash), keys = Object.keys(sums).map(Number).sort(function (a, b) { return a - b; });
    var i, need = Math.ceil(rem - 1e-9);
    if (dbl.length && rem >= 8) {
      var c = Math.max(0, Math.ceil(rem - g.owed / 2 - 1e-9));
      for (i = 0; i < keys.length; i++) if (keys[i] >= c) return { cards: [dbl[0]].concat(sums[keys[i]], lint), over: 0 };
      return { cards: [dbl[0]].concat(cash, lint), over: 0 };
    }
    if (chg.length) {
      for (i = keys.length - 1; i >= 0; i--)
        if (keys[i] <= rem + 1e-9) { if (rem - keys[i] <= 5) return { cards: [chg[0]].concat(sums[keys[i]], lint), over: 0 }; break; }
    }
    for (i = 0; i < keys.length; i++) {
      if (keys[i] >= need) {
        var over = keys[i] - rem;
        return over <= this.p.generous ? { cards: sums[keys[i]].concat(lint), over: over } : { sit: true, over: over };
      }
    }
    return cash.length ? { cards: cash.concat(lint), over: 0 } : { sit: true, over: 0, dump: [] };
  };

  root.KTC.bots = {
    PERSONAS: PERSONAS, SYNC: SYNC, DEN: DEN, windows: windows, beatIndex: beatIndex,
    readStack: readStack, remaining: remaining, Brain: Brain, subsetSums: subsetSums
  };
})(typeof window !== "undefined" ? window : globalThis);
