// Whole nights with an AI in every seat, on a virtual clock. Usage: node tests/headless.js [nights]
require('../engine.js'); require('../bots.js');
const E = globalThis.KTC.engine, B = globalThis.KTC.bots;

function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const YOU = { name: 'You(bot)', slot: 0.70, drift: 0.8, react: 0.15, generous: 6, patience: 3.5 };

function playNight(opts, seed, stats) {
  const rand = rng(seed * 7919 + 13);
  const g = E.newGame({ players: opts.players, specials: opts.specials, apology: opts.apology || 5, seed });
  const W = B.windows(opts.tempo || 1, opts.sync || 'loose');
  if (opts.drift != null) { W.drift = opts.drift; W.lapse = opts.lapse || 0; W.pad = opts.pad || 0; }
  const brains = [];
  for (let s = 0; s < g.players; s++) brains.push(new B.Brain(s === 0 ? YOU : B.PERSONAS[(s - 1) % B.PERSONAS.length], s));
  let rounds = 0;
  while (g.phase !== 'won' && g.phase !== 'lost') {
    if (!E.startRound(g)) throw new Error('could not start a round in phase ' + g.phase);
    rounds++;
    brains.forEach(b => b.reset(g, W, rand));
    let t = 0, resolved = false;
    while (!resolved) {
      for (const b of brains) {
        if (g.phase !== 'round') break;
        if (g.moved[b.seat] || t < b.next) continue;
        const a = b.think(g, t, null);
        if (!a) continue;
        if (a.type === 'chip') {
          const remBefore = B.remaining(g, t, W).rem;
          const cards = a.ids.map(id => g.hands[b.seat].find(c => c.id === id));
          if (!E.chipIn(g, b.seat, a.ids, t)) throw new Error('illegal chip in');
          if (stats && B.beatIndex(t, W) !== 'close') {
            const est = B.readStack(cards.length, t, remBefore, W), truth = E.cashIn(cards);
            stats.readN++; stats.readErr += est - truth; stats.readAbs += Math.abs(est - truth);
          }
        } else if (a.type === 'sit') { if (!E.sitOut(g, b.seat, t)) throw new Error('illegal sit out'); }
        else if (a.type === 'house') { if (!E.playHouse(g, b.seat, t)) throw new Error('illegal house'); stats && stats.house++; }
        brains.forEach(o => { if (o !== b) o.nudge(t); });
      }
      if (g.phase !== 'round') { resolved = true; break; }      // On the house ended the round
      if (E.everyoneMoved(g)) {
        const r = E.count(g);
        if (stats) { stats.rounds++; stats.roundTime += t; if (r.doubles) stats.dbl += r.doubles; if (r.changeUsed) stats.chg++; }
        resolved = true;
      }
      t += 0.02;
      if (t > 90) throw new Error('round never ended: ' + JSON.stringify({ owed: g.owed, moved: g.moved, next: brains.map(b => b.next) }));
    }
    const bad = E.audit(g);
    if (bad) throw new Error('audit failed: ' + bad);
    for (let s = 0; s < g.players; s++) if (g.hands[s].length > g.handSize) throw new Error('hand too big');
  }
  return { win: g.phase === 'won', left: E.cashLeft(g), apologies: g.apologies, exacts: g.exacts, tips: g.tips, paid: g.paid.length, rounds, spare: E.spare(g) };
}

function run(opts, nights) {
  const stats = { readN: 0, readErr: 0, readAbs: 0, rounds: 0, roundTime: 0, house: 0, dbl: 0, chg: 0 };
  let wins = 0, left = 0, apol = 0, ex = 0, tips = 0, paid = 0, spareBad = 0;
  for (let i = 0; i < nights; i++) {
    const r = playNight(opts, 1000 + i, stats);
    if (r.win) { wins++; left += r.left; if (r.spare !== r.left) spareBad++; }
    apol += r.apologies; ex += r.exacts; tips += r.tips; paid += r.paid;
  }
  return `${opts.players}p${opts.specials ? ' +specials' : ''} ${opts.sync || ''}${opts.drift != null ? `drift ${opts.drift} lapse ${opts.lapse||0} pad ${opts.pad||0}` : ''}: win ${(100 * wins / nights).toFixed(0)}%  left ${(wins ? left / wins : 0).toFixed(0)}  apologies ${(apol / nights).toFixed(1)}  exact ${(ex / nights).toFixed(1)}  tips ${(tips / nights).toFixed(0)}  checks paid ${(paid / nights).toFixed(1)}  round ${(stats.roundTime / stats.rounds).toFixed(1)}s  read err ${(stats.readErr / stats.readN).toFixed(2)} abs ${(stats.readAbs / stats.readN).toFixed(2)}${opts.specials ? `  house ${(stats.house / nights).toFixed(2)} dbl ${(stats.dbl / nights).toFixed(2)} chg ${(stats.chg / nights).toFixed(2)}` : ''}${spareBad ? '  SPARE MISMATCH ' + spareBad : ''}`;
}

module.exports = { playNight, run, rng };
// A table with a person in seat 0 who moves at random times with random stacks, or only after every AI has moved.
function fuzzNight(opts, seed) {
  const rand = rng(seed * 104729 + 7);
  const g = E.newGame({ players: opts.players, specials: opts.specials, seed });
  const W = B.windows(1, opts.sync || 'loose');
  const brains = [];
  for (let s = 1; s < g.players; s++) brains.push(new B.Brain(B.PERSONAS[(s - 1) % B.PERSONAS.length], s));
  let maxRound = 0;
  while (g.phase !== 'won' && g.phase !== 'lost') {
    E.startRound(g);
    brains.forEach(b => b.reset(g, W, rand));
    const style = rand();
    const humanAt = style < 0.3 ? Infinity : 0.3 + rand() * 18;      // Infinity: wait for every AI first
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
  return { win: g.phase === 'won', maxRound };
}

if (require.main === module) {
  const nights = +process.argv[2] || 500;
  console.log('--- all-AI tables (a fifth AI sits in for the person) ---');
  for (const sync of ['tight', 'loose', 'messy'])
    for (const players of [2, 3, 4, 5, 6]) console.log(run({ players, sync }, nights));
  console.log('--- with special cards, loose ---');
  for (const players of [2, 3, 4, 5, 6]) console.log(run({ players, sync: 'loose', specials: true }, nights));
  console.log('--- random person in seat 0 (checks for stalls and lost cards) ---');
  for (const specials of [false, true]) for (const players of [2, 4, 6]) {
    let wins = 0, longest = 0;
    for (let i = 0; i < nights; i++) { const r = fuzzNight({ players, specials }, 5000 + i); wins += r.win; longest = Math.max(longest, r.maxRound); }
    console.log(`${players}p${specials ? ' +specials' : ''}: ${nights} nights finished, random person wins ${(100 * wins / nights).toFixed(0)}%, longest round ${longest.toFixed(1)}s`);
  }
}
