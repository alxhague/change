// What does a deal allow? For every table size this deals whole nights and asks how many of the five checks a table
// could pay if it saw every hand. Three answers, from strictest to most generous:
//
//   the deal alone   the dealt cards, split perfectly across the checks, with no bonus cards
//   a smart table    the same table playing check by check: it keeps as many later checks payable as it can, takes
//                    exact change when that costs nothing, and draws real bonus cards. It cannot see the deck.
//   doomed           no line of play wins all five, even for a table that knew the order of the deck
//
// A table that sees every hand is one pool of cards: each player still makes one play, but together they can put
// any set of cards in the pile. The counting rules here are the engine's; the last lines check them against it.
// Usage: node tests/deals.js [nights]
require('../engine.js');
const E = globalThis.KTC.engine;
const VAL = [50, 20, 10, 5, 1], SLOT = { 50: 0, 20: 1, 10: 2, 5: 3, 1: 4 };

// a pool is nine counts: $50s, $20s, $10s, $5s, $1s, Doubles, Loose change, Call it evens, On the houses
const cashOf = p => p[0] * 50 + p[1] * 20 + p[2] * 10 + p[3] * 5 + p[4];
function poolOf(cards) { const p = [0, 0, 0, 0, 0, 0, 0, 0, 0]; for (const c of cards) add(p, c); return p; }
function add(p, c) { if (c.k === 'cash') p[SLOT[c.v]]++; else if (c.k === 'double') p[5]++; else if (c.k === 'change') p[6]++; else if (c.k === 'even') p[7]++; else if (c.k === 'house') p[8]++; }

// every minimal set of cash worth at least T and at most max: no card can come out and leave it worth T
function minimal(p, T, max, out) {
  if (T <= 0) { out.push([0, 0, 0, 0, 0]); return; }
  for (let a = 0; a <= p[0]; a++) {
    const s0 = a * 50, l0 = a ? 50 : 0; if (l0 && s0 - l0 >= T) break;
    for (let b = 0; b <= p[1]; b++) {
      const s1 = s0 + b * 20, l1 = b ? 20 : l0; if (l1 && s1 - l1 >= T) break;
      for (let c = 0; c <= p[2]; c++) {
        const s2 = s1 + c * 10, l2 = c ? 10 : l1; if (l2 && s2 - l2 >= T) break;
        for (let d = 0; d <= p[3]; d++) {
          const s3 = s2 + d * 5, l3 = d ? 5 : l2; if (l3 && s3 - l3 >= T) break;
          let ones = 0;
          if (s3 < T) { ones = T - s3; if (ones > p[4]) continue; }
          if (s3 + ones > max) continue;
          out.push([a, b, c, d, ones]);
        }
      }
    }
  }
}
// every play worth considering for a check: [cash counts, doubles, changes, evens, houses, bonus cards each]
function plays(p, owed) {
  const out = [], lo = Math.floor(owed / 10) * 10, hi = lo + 9;
  for (let j = 0; j <= Math.min(p[5], 2); j++) {
    const mult = 1 << j; let sets = [];
    minimal(p, Math.ceil(owed / mult), Infinity, sets);                              // cash, doubled j times, that covers by itself
    for (const a of sets) { const diff = cashOf(a) * mult - owed; out.push([a, j, 0, 0, 0, diff === 0 ? 2 : diff === 1 ? 1 : 0]); }
    for (let c = 1; c <= p[6]; c++) {                                                // Loose change makes up the rest, $5 a card
      const need = owed - 5 * c, below = owed - 5 * (c - 1);
      sets = []; minimal(p, need <= 0 ? 0 : Math.ceil(need / mult), Infinity, sets);
      for (const a of sets) { const pile = cashOf(a) * mult; if (pile >= owed || pile >= below || pile < need) continue; out.push([a, j, c, 0, 0, pile === owed - 1 ? 1 : 0]); }
      if (c === 1 && owed - 1 >= 1 && (owed - 1) % mult === 0) {                     // a dollar short on purpose earns a card each
        sets = []; minimal(p, (owed - 1) / mult, (owed - 1) / mult, sets);
        for (const a of sets) out.push([a, j, 1, 0, 0, 1]);
      }
    }
    if (p[7]) {                                                                      // Call it even: anywhere in the check's tens is exact
      sets = []; minimal(p, Math.ceil(lo / mult), Math.floor(hi / mult), sets);
      for (const a of sets) { const pile = cashOf(a) * mult; if (pile >= lo && pile <= hi) out.push([a, j, 0, 1, 0, 2]); }
    }
  }
  if (p[8]) out.push([[0, 0, 0, 0, 0], 0, 0, 0, 1, 0]);                              // On the house, alone
  return out;
}
const after = (p, x) => [p[0] - x[0][0], p[1] - x[0][1], p[2] - x[0][2], p[3] - x[0][3], p[4] - x[0][4], p[5] - x[1], p[6] - x[2], p[7] - x[3], p[8] - x[4]];

function solve(g) {
  const owed = g.queue.map(c => c.amount), n = owed.length, players = g.players;
  const deck = g.deck.slice().reverse();                                             // the order the cards will be drawn in
  const start = poolOf([].concat(...g.hands));
  const draw = (p, units, more) => { const q = p.slice(); for (let i = units * players; i < (units + more) * players && i < deck.length; i++) add(q, deck[i]); return q; };
  const memoS = new Map(), memoC = new Map();
  // the most of checks i.. this pool can pay with no more cards coming
  function staticMax(i, p) {
    if (i >= n) return 0;
    const key = i + '|' + p.join(','); let best = memoS.get(key);
    if (best !== undefined) return best;
    best = staticMax(i + 1, p);
    if (best < n - i) for (const x of plays(p, owed[i])) { const v = 1 + staticMax(i + 1, after(p, x)); if (v > best) { best = v; if (best === n - i) break; } }
    memoS.set(key, best); return best;
  }
  // the most any line of play could win from here, knowing the order of the deck
  function clairMax(i, p, units) {
    if (i >= n) return 0;
    const key = i + '|' + units + '|' + p.join(','); let best = memoC.get(key);
    if (best !== undefined) return best;
    best = clairMax(i + 1, p, units);
    if (best < n - i) for (const x of plays(p, owed[i])) {
      const bonus = i < n - 1 ? x[5] : 0;
      const v = 1 + clairMax(i + 1, bonus ? draw(after(p, x), units, bonus) : after(p, x), units + bonus);
      if (v > best) { best = v; if (best === n - i) break; }
    }
    memoC.set(key, best); return best;
  }
  // the smart table
  let p = start, wins = 0, units = 0;
  for (let i = 0; i < n; i++) {
    let pick = null, bestV = staticMax(i + 1, p), bestB = -1, bestKeep = -1;        // sitting this one out
    for (const x of plays(p, owed[i])) {
      const q = after(p, x), v = 1 + staticMax(i + 1, q), keep = cashOf(q) * 8 + q[5] + q[6] + q[7] + q[8];
      if (v > bestV || (v === bestV && (x[5] > bestB || (x[5] === bestB && keep > bestKeep)))) { bestV = v; bestB = x[5]; bestKeep = keep; pick = x; }
    }
    if (!pick) continue;
    p = after(p, pick); wins++;
    if (i < n - 1 && pick[5]) { p = draw(p, units, pick[5]); units += pick[5]; }
  }
  return { cash: cashOf(start), checks: owed.reduce((a, b) => a + b, 0), alone: staticMax(0, start), smart: wins, best: clairMax(0, start, 0), full: n };
}

function report(players, nights, opts) {
  let cash = 0, checks = 0, alone = 0, aloneSum = 0, smart = 0, doomed = 0; const cashes = [];
  for (let i = 0; i < nights; i++) {
    const g = E.newGame(Object.assign({ players, specials: true, seed: 1000 + i }, opts || {}));
    if (opts && opts.prices) g.queue.forEach(c => { c.amount = Math.round(c.amount * opts.prices); });      // a dial: every check dearer or cheaper
    const r = solve(g);
    cash += r.cash; checks += r.checks; cashes.push(r.cash); aloneSum += r.alone;
    if (r.alone === r.full) alone++; if (r.smart === r.full) smart++; if (r.best < r.full) doomed++;
  }
  cashes.sort((a, b) => a - b);
  const pct = x => (100 * x / nights).toFixed(1) + '%';
  return `${players}p: the table is dealt $${(cash / nights).toFixed(0)} on average (one night in ten under $${cashes[Math.floor(nights / 10)]}) for $${(checks / nights).toFixed(0)} of checks` +
    ` | the deal alone pays all five ${pct(alone)} of nights (${(aloneSum / nights).toFixed(2)} checks on average) | a smart table wins all five ${pct(smart)} | doomed ${doomed} of ${nights}`;
}
module.exports = { solve, report, plays, poolOf };

if (require.main === module) {
  const nights = +process.argv[2] || 1000;
  console.log(`=== what the deal allows, ${nights} nights per table size ===`);
  for (const players of [2, 3, 4, 5, 6]) console.log(report(players, nights));
  console.log('--- without special cards ---');
  for (const players of [2, 4, 6]) console.log(report(players, nights, { specials: false }));
  console.log('--- hands one card smaller ---');
  for (const players of [2, 3, 4, 5, 6]) console.log(report(players, nights, { handSize: E.HAND_SIZE[players] - 1 }));
  console.log('--- every check a tenth dearer ---');
  for (const players of [2, 4, 6]) console.log(report(players, nights, { prices: 1.1 }));
  console.log('--- every check a tenth cheaper ---');
  for (const players of [2, 4, 6]) console.log(report(players, nights, { prices: 0.9 }));
  console.log('--- five checks at random from the whole deck, no fixed mix ---');
  for (const players of [2, 4, 6]) console.log(report(players, nights, { checks: 5 }));
  // the plays above must read a pile the way the engine counts it: replay each smart table's night through the real engine
  let nightsPlayed = 0, wrong = 0;
  for (let i = 0; i < 300; i++) {
    const g = E.newGame({ players: 4, specials: true, seed: 5000 + i }), claim = solve(JSON.parse(JSON.stringify(g)));
    let wins = 0;
    while (g.phase !== 'over') {
      E.startRound(g);
      // one pool: the table picks the same play the solver would, and each seat puts in its share of it
      const sub = { queue: [{ amount: g.owed }].concat(g.queue), hands: g.hands, deck: g.deck, players: g.players };
      const pick = firstPlay(sub);
      let t = 1;
      if (pick && pick[4]) { const seat = g.hands.findIndex(h => h.some(c => c.k === 'house')); E.playHouse(g, seat, t); }
      else {
        const want = pick ? { 50: pick[0][0], 20: pick[0][1], 10: pick[0][2], 5: pick[0][3], 1: pick[0][4], double: pick[1], change: pick[2], even: pick[3] } : {};
        for (let s = 0; s < g.players; s++) {
          const ids = [];
          for (const c of g.hands[s]) { const k = c.k === 'cash' ? c.v : c.k; if (want[k] > 0) { want[k]--; ids.push(c.id); } }
          if (g.moved[s]) continue;
          if (ids.length) E.chipIn(g, s, ids, t++); else E.sitOut(g, s, t++);
        }
        E.count(g);
      }
      wins = g.wins;
    }
    nightsPlayed++; if (wins !== claim.smart) wrong++;
  }
  console.log(`--- ${nightsPlayed} smart-table nights replayed through the engine: ${wrong} ended with a different number of wins than the solver said ---`);
}
// the smart table's play for the first check of a (sub)night, in the same order of preference as solve()
function firstPlay(g) {
  const owed = g.queue.map(c => c.amount), n = owed.length, memo = new Map();
  const start = poolOf([].concat(...g.hands));
  function staticMax(i, p) {
    if (i >= n) return 0;
    const key = i + '|' + p.join(','); let best = memo.get(key);
    if (best !== undefined) return best;
    best = staticMax(i + 1, p);
    if (best < n - i) for (const x of plays(p, owed[i])) { const v = 1 + staticMax(i + 1, after(p, x)); if (v > best) { best = v; if (best === n - i) break; } }
    memo.set(key, best); return best;
  }
  let pick = null, bestV = staticMax(1, start), bestB = -1, bestKeep = -1;
  for (const x of plays(start, owed[0])) {
    const q = after(start, x), v = 1 + staticMax(1, q), keep = cashOf(q) * 8 + q[5] + q[6] + q[7] + q[8];
    if (v > bestV || (v === bestV && (x[5] > bestB || (x[5] === bestB && keep > bestKeep)))) { bestV = v; bestB = x[5]; bestKeep = keep; pick = x; }
  }
  return pick;
}
