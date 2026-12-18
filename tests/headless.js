// Whole nights with an AI in every seat, on a virtual clock. Usage: node tests/headless.js [nights]
require('../engine.js'); require('../bots.js');
const E = globalThis.KTC.engine, B = globalThis.KTC.bots;

function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const YOU = { name: 'You(bot)', slot: 0.70, drift: 0.8, react: 0.15, patience: 3.5 };

function playNight(opts, seed, stats) {
  const rand = rng(seed * 7919 + 13);
  const g = E.newGame({ players: opts.players, specials: opts.specials !== false, checks: opts.checks, handSize: opts.hand, refill: opts.refill, seed });
  const brains = [];
  for (let s = 0; s < g.players; s++) brains.push(new B.Brain(s === 0 ? YOU : B.PERSONAS[(s - 1) % B.PERSONAS.length], s));
  const startCash = E.cashInHands(g);
  while (g.phase !== 'over') {
    if (!E.startRound(g)) throw new Error('could not start a round in phase ' + g.phase);
    const W = B.windows(opts.tempo || 1, opts.sync || 'loose', g.owed);      // the beats depend on what is owed
    if (opts.drift != null) { W.drift = opts.drift; W.lapse = opts.lapse || 0; W.pad = opts.pad || 0; }
    brains.forEach(b => b.reset(g, W, rand));
    let t = 0;
    for (;;) {
      for (const b of brains) {
        if (g.phase !== 'round') break;
        if (g.moved[b.seat] || t < b.next) continue;
        const a = b.think(g, t, null);
        if (!a) continue;
        if (a.type === 'chip') { if (!E.chipIn(g, b.seat, a.ids, t)) throw new Error('illegal chip in ' + JSON.stringify(a)); }
        else if (a.type === 'sit') { if (!E.sitOut(g, b.seat, t)) throw new Error('illegal sit out'); }
        else if (a.type === 'house') { if (!E.playHouse(g, b.seat, t)) throw new Error('illegal house'); if (stats) stats.house++; }
        brains.forEach(o => { if (o !== b) o.nudge(t); });
      }
      if (g.phase !== 'round') break;                            // On the house ended the round
      if (E.everyoneMoved(g)) {
        const r = E.count(g);
        if (stats) { stats.rounds++; stats.roundTime += t; stats[r.how] = (stats[r.how] || 0) + 1; }
        break;
      }
      t += 0.02;
      if (t > 90) throw new Error('round never ended: ' + JSON.stringify({ owed: g.owed, moved: g.moved, next: brains.map(b => b.next) }));
    }
    const bad = E.audit(g);
    if (bad) throw new Error('audit failed: ' + bad);
  }
  return { wins: g.wins, of: g.nightLength, exacts: g.exacts, bonus: g.bonusCards, wasted: g.wasted, tips: g.tips, startCash, endCash: E.cashInHands(g), toPay: g.done.reduce((s, c) => s + c.amount, 0) };
}

function run(opts, nights) {
  const stats = { rounds: 0, roundTime: 0, house: 0 };
  const dist = []; let wins = 0, ex = 0, bonus = 0, wasted = 0, tips = 0, start = 0, end = 0, of = 0;
  for (let i = 0; i < nights; i++) {
    const r = playNight(opts, 1000 + i, stats);
    wins += r.wins; ex += r.exacts; bonus += r.bonus; wasted += r.wasted; tips += r.tips; start += r.startCash; end += r.endCash; of = r.of;
    dist[r.wins] = (dist[r.wins] || 0) + 1;
  }
  const d = Array.from({ length: of + 1 }, (_, k) => Math.round(100 * (dist[k] || 0) / nights));
  const per = k => ((stats[k] || 0) / nights).toFixed(1);
  return `${opts.players}p${opts.specials === false ? ' plain' : ''} ${opts.sync || 'loose'}: won ${(wins / nights).toFixed(2)} of ${of}  [${d.join(' ')}]%  exact ${(ex / nights).toFixed(1)}  bonus cards ${(bonus / nights).toFixed(1)}  short ${per('short')}  let go ${per('passed')}  cash start ${(start / nights).toFixed(0)} wasted ${(wasted / nights).toFixed(0)} over ${(tips / nights).toFixed(0)} unspent ${(end / nights).toFixed(0)}  round ${(stats.roundTime / Math.max(1, stats.rounds)).toFixed(1)}s`;
}

// A table with a player in seat 0 who moves at random times with random stacks, or only after every AI has moved.
function fuzzNight(opts, seed) {
  const rand = rng(seed * 104729 + 7);
  const g = E.newGame({ players: opts.players, specials: opts.specials !== false, seed });
  const brains = [];
  for (let s = 1; s < g.players; s++) brains.push(new B.Brain(B.PERSONAS[(s - 1) % B.PERSONAS.length], s));
  let maxRound = 0;
  while (g.phase !== 'over') {
    E.startRound(g);
    const W = B.windows(1, opts.sync || 'loose', g.owed);
    brains.forEach(b => b.reset(g, W, rand));
    const style = rand();
    const humanAt = style < 0.3 ? Infinity : 0.3 + rand() * 20;      // Infinity: wait for every AI first
    let t = 0;
    for (;;) {
      const botsDone = brains.every(b => g.moved[b.seat]);
      if (!g.moved[0] && (t >= humanAt || botsDone)) {
        const hand = g.hands[0], r = rand();
        if (hand.some(c => c.k === 'house') && r < 0.3) E.playHouse(g, 0, t);
        else {
          const pick = hand.filter(c => c.k !== 'house' && rand() < 0.4);
          if (r < 0.25 || !pick.length) E.sitOut(g, 0, t); else if (!E.chipIn(g, 0, pick.map(c => c.id), t)) throw new Error('human chip refused');
        }
        brains.forEach(b => b.nudge(t));
      }
      if (g.phase !== 'round') break;
      for (const b of brains) {
        if (g.phase !== 'round') break;
        if (g.moved[b.seat] || t < b.next) continue;
        const a = b.think(g, t, 0);
        if (!a) continue;
        const ok = a.type === 'chip' ? E.chipIn(g, b.seat, a.ids, t) : a.type === 'sit' ? E.sitOut(g, b.seat, t) : E.playHouse(g, b.seat, t);
        if (!ok) throw new Error('illegal AI move ' + JSON.stringify(a));
        brains.forEach(o => { if (o !== b) o.nudge(t); });
      }
      if (g.phase !== 'round') break;
      if (E.everyoneMoved(g)) { E.count(g); break; }
      t += 0.02;
      if (t > 120) throw new Error('round never ended (fuzz)');
    }
    maxRound = Math.max(maxRound, t);
    const bad = E.audit(g); if (bad) throw new Error('audit failed: ' + bad);
  }
  return { wins: g.wins, maxRound };
}

module.exports = { playNight, run, rng, fuzzNight };

if (require.main === module) {
  const nights = +process.argv[2] || 500;
  console.log('--- an AI in every seat: checks won per night ---');
  for (const sync of ['tight', 'loose', 'messy'])
    for (const players of [2, 3, 4, 5, 6]) console.log(run({ players, sync }, nights));
  console.log('--- without special cards ---');
  for (const players of [2, 3, 4, 5, 6]) console.log(run({ players, sync: 'loose', specials: false }, nights));
  console.log('--- a player who moves at random in seat 0 (checks for stalls and lost cards) ---');
  for (const specials of [true, false]) for (const players of [2, 4, 6]) {
    let wins = 0, longest = 0;
    for (let i = 0; i < nights; i++) { const r = fuzzNight({ players, specials }, 5000 + i); wins += r.wins; longest = Math.max(longest, r.maxRound); }
    console.log(`${players}p${specials ? '' : ' plain'}: ${nights} nights finished, ${(wins / nights).toFixed(2)} checks won a night, longest round ${longest.toFixed(1)}s`);
  }
}
