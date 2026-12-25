/* Keep the Change: the AI players.
   They see only what a person at the table sees: the check, who has played, when, and how thick
   each stack is. They never look at another hand or inside a stack.

   Sizing up a check. Hands do not refill and a short pile is lost, so the first question is whether
   a check is worth fighting for. Every AI answers it from public numbers alone, so they all reach
   the same answer: the table probably holds (cards in hands) x (what an unseen card is worth); an
   even share of that for each check still to come is the yardstick, and a check that costs more
   than about two shares is let go. Everyone sits out at once, before the first beat.
   The last check of the night is always fought for.

   Their shared language once they go for it:
   - A round has a beat for each kind of bill, then last call. The beats start with the biggest bill
     that fits the check and work down to $1s: a $34 check has beats for $20s, $10s, $5s and $1s,
     a $58 check starts with $50s, and a $9 check starts with $5s.
   - In a beat you may slide in a stack of that beat's bill and nothing else: two cards in the $10 beat
     means $20. You put in as many as fit under what still looks owed.
   - The one exception is "I've got the rest": if you can make exactly what still looks owed, with the
     beat's bill as your biggest card, you slide that in instead. Because it could not be a plain
     stack of the beat's bill without going over, everyone can tell which of the two it is.
   - In last call, whoever can round up for the least goes first. Everyone else sits out.
   - Holders of a Double, Loose change or Call it even hang back until last call, where those cards do the most.
   They read every stack, including yours, by the same rule. A big enough opening stack from anyone
   can also bring them into a check they were about to let go. */
(function (root) {
  "use strict";
  var E = root.KTC.engine;
  var DEN = [50, 20, 10, 5, 1];
  var FREQ = { 50: 4, 20: 6, 10: 14, 5: 23, 1: 25 };
  var GREED = 0.25;                       // how strongly a thick stack is assumed to be a full one
  var TUNE = { goK: 1.8 };                // a check is worth fighting for up to this many even shares of the table's cash

  /* slot: where in a beat they like to move (0 = the top, 1 = the tail). drift: how sloppy their timing is,
     as a multiple of the table's. patience: how long they wait for you at last call. */
  var PERSONAS = [
    { name: "Rafa", slot: 0.10, drift: 1.0, react: 0.15, patience: 3.2, line: "First in on every beat, sometimes a beat early." },
    { name: "Juno", slot: 0.36, drift: 0.6, react: 0.15, patience: 3.6, line: "Keeps good time. The one to trust." },
    { name: "Bea", slot: 0.58, drift: 0.9, react: 0.15, patience: 4.2, line: "Takes her time, and waits longest for you at last call." },
    { name: "Otto", slot: 0.86, drift: 1.0, react: 0.18, patience: 4.0, line: "At the tail of every beat, sometimes a beat late." },
    { name: "Mika", slot: 0.50, drift: 1.7, react: 0.15, patience: 2.6, line: "Timing all over the place." }
  ];
  /* How well the table keeps time. drift is in seconds at normal tempo; lapse is the chance of
     not noticing a stack that has only just landed. */
  var SYNC = {
    tight: { drift: 0.03, lapse: 0, pad: 0 },        // a table that has found the language
    loose: { drift: 0.8, lapse: 0.12, pad: 0.3 },    // good, fallible company
    messy: { drift: 1.2, lapse: 0.2, pad: 0.5 }
  };

  /* The clock for one round, in seconds, stretched or squeezed by the tempo setting. The lead-in is
     time to read the check; a stack that lands in it counts as the first beat. `owed` decides which
     bills get a beat: every kind no bigger than what is owed, biggest first. */
  function windows(f, sync, owed) {
    f = f || 1;
    var lead = 1.8 * f, beat = 2.1 * f, sy = SYNC[sync] || SYNC.loose;
    var dens = DEN.filter(function (d) { return owed == null || d <= owed; });
    if (!dens.length) dens = [1];
    return { f: f, lead: lead, beat: beat, dens: dens, close: lead + dens.length * beat, tail: 7 * f, drift: sy.drift, lapse: sy.lapse, pad: sy.pad };
  }
  function beatIndex(t, W) {
    if (t < W.lead) return 0;
    var i = Math.floor((t - W.lead) / W.beat);
    return i >= W.dens.length ? "close" : i;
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
    var d = W.dens[b], plain = k * d;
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
     With mustHave, only stacks that include a card of that value count. Built up one card at a
     time, so a hand swollen with bonus cards costs no more than a small one. */
  function subsetSums(cash, mustHave) {
    var rest = cash, first = null, i, s;
    if (mustHave) {
      for (i = 0; i < cash.length; i++) if (cash[i].v === mustHave) { first = cash[i]; break; }
      if (!first) return {};
      rest = cash.filter(function (c) { return c !== first; });
    }
    var best = { 0: [] };
    for (i = 0; i < rest.length; i++) {
      var c = rest[i], totals = Object.keys(best).map(Number).sort(function (a, b) { return b - a; });
      for (s = 0; s < totals.length; s++) {
        var from = best[totals[s]], to = totals[s] + c.v;
        if (!best[to] || from.length + 1 < best[to].length) best[to] = from.concat(c);
      }
    }
    if (!first) return best;
    var out = {};
    for (var k in best) out[+k + first.v] = [first].concat(best[k]);
    return out;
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

  /* ---- sizing up a check, from public information only ---- */
  function sizeUp(g) {
    var table = E.cardsInHands(g) * E.unseenAverage(g);      // what the table probably holds
    var left = g.queue.length + 1;                           // checks still to come, counting this one
    var share = table / left;
    return { table: table, share: share, last: left === 1, go: left === 1 || g.owed <= TUNE.goK * share };
  }

  function Brain(persona, seat) { this.p = persona; this.seat = seat; this.next = Infinity; }

  Brain.prototype.reset = function (g, W, rand) {
    this.W = W; this.rand = rand;
    this.plan = sizeUp(g);
    this.beat = 0;                         // the beat this player believes it is in
    this.first = this.slotTime(0);
    this.next = this.first;
    this.passAt = W.lead * (0.5 + 0.4 * this.p.slot) + 0.15 * W.f * rand();     // when it sits out of a check the table lets go
    var hand = g.hands[this.seat];
    if (hand.some(function (c) { return c.k === "house"; })) this.next = Math.min(this.next, W.lead * (0.15 + 0.2 * rand()));   // speaks first, if this is the one
    else if (!this.plan.go) this.next = this.passAt;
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
    var me = this.seat, W = this.W, p = this.p, plan = this.plan;
    if (g.moved[me]) { this.next = Infinity; return null; }
    var hand = g.hands[me];
    var cash = hand.filter(function (c) { return c.k === "cash"; });
    var dbl = hand.filter(function (c) { return c.k === "double"; });
    var chg = hand.filter(function (c) { return c.k === "change"; });
    var evn = hand.filter(function (c) { return c.k === "even"; });
    var house = hand.some(function (c) { return c.k === "house"; });

    /* On the house wins a check outright, so it goes on one the table would otherwise let go.
       If the night is nearly over it is used rather than wasted. */
    if (house) {
      if (!plan.go || plan.last || (g.queue.length === 1 && g.owed >= plan.share)) return { type: "house" };
      if (this.beat === 0 && t < this.first - 1e-6) { this.next = this.first; return null; }      // not this one: back to the usual time
    }

    var seen = t - p.react * W.f;
    if (W.lapse && this.rand() < W.lapse) seen -= 1.0 * W.f;          // looked away for a moment
    var rem = remaining(g, seen, W).rem;

    if (!plan.go) {
      if (t + 1e-6 < this.passAt) { this.next = this.passAt; return null; }
      /* Someone has opened big enough that the rest is within reach: join in after all. */
      if (rem > 0.5 && rem < g.owed - 0.5 && rem <= TUNE.goK * plan.share) {
        plan = this.plan = { table: plan.table, share: plan.share, last: plan.last, go: true };
        var bi = beatIndex(t, W);
        this.beat = bi;
      } else {
        /* Let it go, unless a Double in hand can take it alone at half price. Either way, say so now. */
        var solo = dbl.length || evn.length ? this.closePlan(g, rem, cash, dbl, chg, evn) : { sit: true };
        return solo.sit ? { type: "sit" } : { type: "chip", ids: ids(solo.cards) };
      }
    }

    /* A player acts on the beat it meant to hit. When its timing drifts, the stack can land in a
       neighbouring beat, and the table will read it as that beat's bill. */
    if (this.beat !== "close" && t >= W.close + 0.5 * W.beat) this.beat = "close";
    var b = this.beat;

    if (b !== "close") {
      if (rem <= 0.5) return { type: "sit" };
      if (dbl.length || chg.length || evn.length) { this.beat = "close"; this.next = W.close + (0.2 + 1.2 * p.slot) * W.f; return null; }   // hang back
      var d = W.dens[b];
      if (d <= rem + 0.5 && cash.some(function (c) { return c.v === d; })) {
        var stack = beatStack(cash, d, rem);
        if (W.pad && this.rand() < W.pad) stack = padStack(stack, cash, d, rem);
        return { type: "chip", ids: ids(stack) };
      }
      if (b < W.dens.length - 1) { this.beat = b + 1; this.next = Math.max(t + 0.05, this.slotTime(b + 1)); }
      else { this.beat = "close"; this.next = W.close + (0.2 + 1.2 * p.slot) * W.f; }
      return null;
    }

    /* last call */
    var close = this.closePlan(g, rem, cash, dbl, chg, evn);
    var waitHuman = (humanSeat != null && !g.moved[humanSeat]) ? p.patience * W.f : 0;
    var due = W.close + waitHuman + (0.2 + 1.2 * p.slot) * W.f + Math.min(close.over, 12) * 0.3 * W.f;
    if (t + 1e-6 < due) { this.next = due; return null; }
    return close.sit ? { type: "sit" } : { type: "chip", ids: ids(close.cards) };
  };

  /* Last call: finish the check if it can be done at a fair price, otherwise keep the cash.
     A short pile is lost, so nothing goes in unless it covers. */
  Brain.prototype.closePlan = function (g, rem, cash, dbl, chg, evn) {
    var plan = this.plan, fair = TUNE.goK * plan.share;
    if (rem <= 0.5) return { sit: true, over: 0 };
    var sums = subsetSums(cash), keys = Object.keys(sums).map(Number).sort(function (a, b) { return a - b; });
    var i, need = Math.ceil(rem - 1e-9);
    if (evn && evn.length) {                                      // Call it even: the pile only has to reach the right tens
      var lo = Math.floor(g.owed / 10) * 10, inPile = g.owed - rem;
      var needLo = Math.max(0, Math.ceil(lo - inPile - 1e-9)), needHi = lo + 9 - inPile;
      for (i = 0; i < keys.length; i++) {
        if (keys[i] >= needLo) { if (keys[i] <= needHi + 1e-9 && (plan.last || keys[i] <= fair)) return { cards: [evn[0]].concat(sums[keys[i]]), over: 0 }; break; }
      }
    }
    if (dbl.length && (rem >= 15 || plan.last)) {                 // a Double is worth it only when it saves real money
      var c = Math.max(0, Math.ceil(rem - g.owed / 2 - 1e-9));
      for (i = 0; i < keys.length; i++) {
        if (keys[i] >= c) { if (plan.last || keys[i] <= fair) return { cards: [dbl[0]].concat(sums[keys[i]]), over: 0 }; break; }
      }
      if (plan.last) return { cards: [dbl[0]].concat(cash), over: 0 };
    }
    if (chg.length) {
      for (i = keys.length - 1; i >= 0; i--)
        if (keys[i] <= rem + 1e-9) { if (rem - keys[i] <= 5 && (plan.last || keys[i] <= fair)) return { cards: [chg[0]].concat(sums[keys[i]]), over: 0 }; break; }
    }
    for (i = 0; i < keys.length; i++) {
      if (keys[i] >= need) {
        var over = keys[i] - rem;
        return plan.last || keys[i] <= Math.max(fair, rem + 2) ? { cards: sums[keys[i]], over: over } : { sit: true, over: over };
      }
    }
    return plan.last && cash.length ? { cards: cash, over: 0 } : { sit: true, over: 0 };     // cannot cover: all in only if there is nothing to save it for
  };

  root.KTC.bots = {
    PERSONAS: PERSONAS, SYNC: SYNC, DEN: DEN, TUNE: TUNE, windows: windows, beatIndex: beatIndex,
    readStack: readStack, remaining: remaining, sizeUp: sizeUp, Brain: Brain, subsetSums: subsetSums
  };
})(typeof window !== "undefined" ? window : globalThis);
