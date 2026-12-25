// Every figure the README quotes about the AI tables, in one place: the win table, smaller and bigger hands,
// Call it even on and off, and how big the hands get. Usage: node tests/report.js [nights]
const { run, rng } = require('./headless.js');
const E = globalThis.KTC.engine, B = globalThis.KTC.bots;
const nights = +process.argv[2] || 1000;
const YOU = { name: 'You(bot)', slot: 0.70, drift: 0.8, react: 0.15, patience: 3.5 };

// one night with an AI in every seat, watching the hands: how big they get, and whether a Call it even shows up in time
function watchNight(opts, seed) {
  const rand = rng(seed * 7919 + 13);
  const g = E.newGame({ players: opts.players, specials: opts.specials !== false, handSize: opts.hand, seed });
  const brains = [];
  for (let s = 0; s < g.players; s++) brains.push(new B.Brain(s === 0 ? YOU : B.PERSONAS[(s - 1) % B.PERSONAS.length], s));
  let biggest = 0, evenInTime = false, atStartOfLast = 0, emptyHands = 0, round = 0;
  while (g.phase !== 'over') {
    E.startRound(g); round++;
    for (const h of g.hands) { biggest = Math.max(biggest, h.length); if (h.some(c => c.k === 'even')) evenInTime = true; if (!h.length) emptyHands++; }
    if (round === g.nightLength) atStartOfLast = E.cardsInHands(g) / g.players;
    const W = B.windows(1, opts.sync || 'loose', g.owed);
    brains.forEach(b => b.reset(g, W, rand));
    let t = 0;
    for (;;) {
      for (const b of brains) {
        if (g.phase !== 'round') break;
        if (g.moved[b.seat] || t < b.next) continue;
        const a = b.think(g, t, null);
        if (!a) continue;
        if (a.type === 'chip') E.chipIn(g, b.seat, a.ids, t); else if (a.type === 'sit') E.sitOut(g, b.seat, t); else E.playHouse(g, b.seat, t);
        brains.forEach(o => { if (o !== b) o.nudge(t); });
      }
      if (g.phase !== 'round') break;
      if (E.everyoneMoved(g)) { E.count(g); break; }
      t += 0.02;
      if (t > 90) throw new Error('round never ended');
    }
  }
  return { biggest, evenInTime, atStartOfLast, emptyHands, atm: g.deck.length, wins: g.wins };
}
function watch(opts, n) {
  let big = 0, bigMax = 0, over7 = 0, over9 = 0, even = 0, last = 0, empty = 0, atmMin = 1e9;
  for (let i = 0; i < n; i++) { const r = watchNight(opts, 1000 + i); big += r.biggest; bigMax = Math.max(bigMax, r.biggest); if (r.biggest > 7) over7++; if (r.biggest > 9) over9++; if (r.evenInTime) even++; last += r.atStartOfLast; empty += r.emptyHands; atmMin = Math.min(atmMin, r.atm); }
  return `${opts.players}p ${opts.sync || 'loose'}: biggest hand of the night averages ${(big / n).toFixed(1)} cards (most ever ${bigMax}); a hand passes 7 cards in ${Math.round(100 * over7 / n)}% of nights and 9 in ${Math.round(100 * over9 / n)}%; cards each at the start of the last check ${(last / n).toFixed(1)}; empty hands at a flip ${(empty / n).toFixed(2)} a night; Call it even in a hand in time in ${Math.round(100 * even / n)}% of nights; fewest cards left in the ATM ${atmMin}`;
}
function setEven(n) { E.SPECIAL_COUNTS.forEach(x => { if (x[0] === 'even') x[1] = n; }); }

console.log(`=== ${nights} nights each ===`);
console.log('--- loose time, every table size ---');
for (const players of [2, 3, 4, 5, 6]) console.log(run({ players, sync: 'loose' }, nights));
console.log('--- near-perfect time ---');
for (const players of [2, 3, 4, 5, 6]) console.log(run({ players, sync: 'tight' }, nights));
console.log('--- messy time ---');
for (const players of [2, 3, 4, 5, 6]) console.log(run({ players, sync: 'messy' }, nights));
console.log('--- loose, no special cards ---');
for (const players of [2, 3, 4, 5, 6]) console.log(run({ players, sync: 'loose', specials: false }, nights));
const sizes = [2, 3, 4, 5, 6], small = {}, big = {};
sizes.forEach(n => { small[n] = E.HAND_SIZE[n] - 1; big[n] = E.HAND_SIZE[n] + 1; });
console.log(`--- loose, hands one card smaller (${sizes.map(n => small[n]).join(', ')}) ---`);
for (const players of [2, 3, 4, 5, 6]) console.log(run({ players, sync: 'loose', hand: small[players] }, nights));
console.log('--- near-perfect time, four players, four-card hands ---');
console.log(run({ players: 4, sync: 'tight', hand: 4 }, nights));
console.log(`--- loose, hands one card bigger (${sizes.map(n => big[n]).join(', ')}) ---`);
for (const players of [2, 4, 6]) console.log(run({ players, sync: 'loose', hand: big[players] }, nights));
console.log('--- Call it even: none against two copies (loose) ---');
for (const n of [0, 2]) { setEven(n); for (const players of [2, 4, 6]) console.log(`  x${n}  ` + run({ players, sync: 'loose' }, nights)); }
setEven(2);
console.log('--- the hands themselves ---');
for (const players of [2, 3, 4, 5, 6]) console.log(watch({ players, sync: 'loose' }, nights));
console.log(watch({ players: 4, sync: 'tight' }, nights));
console.log(watch({ players: 2, sync: 'tight' }, nights));
