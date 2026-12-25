// Counting rules, case by case. Usage: node tests/unit.js
require('../engine.js');
const E = globalThis.KTC.engine;
let id = 9000, fails = 0;
const card = x => typeof x === 'number' ? { id: id++, k: 'cash', v: x } : { id: id++, k: x, v: 0 };
function count(amount, stack, fewest) {
  const g = E.newGame({ players: 4, specials: true, seed: 7 });
  g.queue[0] = { name: 'Test', amount };
  // hand seat 0 exactly the stack; the engine's audit is not used here because the cards are invented
  g.hands[0] = stack.map(card);
  if (fewest != null) g.hands[fewest] = g.hands[fewest].slice(0, 2);
  E.startRound(g);
  if (g.hands[0].length) E.chipIn(g, 0, g.hands[0].map(c => c.id), 1); else E.sitOut(g, 0, 1);
  for (let s = 1; s < 4; s++) E.sitOut(g, s, 2);
  return { res: E.count(g), g };
}
function expect(name, amount, stack, want) {
  const { res, g } = count(amount, stack);
  const got = { won: res.covered, exact: !!res.exact, bonus: res.bonus, tip: res.tip || 0, how: res.how, evened: !!res.evened, changeUsed: res.changeUsed };
  const bad = Object.keys(want).filter(k => got[k] !== want[k]);
  if (bad.length) { fails++; console.log('FAIL', name, 'wanted', JSON.stringify(want), 'got', JSON.stringify(got)); } else console.log('ok  ', name);
  if (g.wins !== (res.covered ? 1 : 0)) { fails++; console.log('FAIL', name, 'win count'); }
}
expect('exact pile: two bonus cards', 21, [20, 1], { won: true, exact: true, bonus: 2, tip: 0 });
expect('$1 over: won, one bonus card', 21, [20, 1, 1], { won: true, exact: false, bonus: 1, tip: 1 });
expect('$1 short: lost, one bonus card', 21, [20], { won: false, bonus: 1, how: 'short' });
expect('$5 over: won, no bonus', 21, [20, 5, 1], { won: true, bonus: 0, tip: 5 });
expect('$6 short: lost, no bonus', 21, [10, 5], { won: false, bonus: 0, how: 'short' });
expect('nobody plays: let go', 21, [], { won: false, bonus: 0, how: 'passed' });
expect('Loose change covers $4, bonus by the pile itself', 21, [10, 5, 1, 1, 'change'], { won: true, exact: false, bonus: 0, changeUsed: 4 });
expect('Loose change covers $1: won, one bonus card', 21, [20, 'change'], { won: true, bonus: 1, changeUsed: 1 });
expect('Double: $30 counts as $60 for $58', 58, [20, 10, 'double'], { won: true, exact: false, bonus: 0, tip: 0 });
expect('Double lands exactly', 52, [20, 5, 1, 'double'], { won: true, exact: true, bonus: 2 });
expect('Call it even: $50 for $58', 58, [50, 'even'], { won: true, exact: true, bonus: 2, evened: true, tip: 0 });
expect('Call it even: $39 for $34 is exact too', 34, [20, 10, 5, 1, 1, 1, 1, 'even'], { won: true, exact: true, bonus: 2, evened: true, tip: 5 });
expect('Call it even: $40 for $34 is the wrong tens', 34, [20, 20, 'even'], { won: true, exact: false, bonus: 0, evened: false, tip: 6 });
expect('Call it even: $29 for $34 is the wrong tens', 34, [20, 5, 1, 1, 1, 1, 'even'], { won: false, bonus: 0, evened: false, how: 'short' });
expect('Call it even alone pays the $9 Coffee', 9, ['even'], { won: true, exact: true, bonus: 2, evened: true });
expect('Call it even with a Double: $40 doubled is $80 for $88', 88, [20, 20, 'double', 'even'], { won: true, exact: true, bonus: 2, evened: true });
expect('Call it even on $112: $110 to $119', 112, [50, 50, 10, 'even'], { won: true, exact: true, bonus: 2, evened: true });
expect('Pocket lint adds nothing', 21, [20, 'lint'], { won: false, bonus: 1 });
// bonus cards: every player draws
{ const { res, g } = count(21, [20, 1]); const ok = res.bonusTo.length === 8 && g.hands.map(h => h.length).join() === '2,7,7,7'; console.log(ok ? 'ok  ' : 'FAIL', 'exact: every player draws two:', res.bonusTo.join(''), 'hand sizes after', g.hands.map(h => h.length).join(',')); if (!ok) fails++; }
{ const { res, g } = count(21, [20, 1, 1]); const ok = res.bonusTo.length === 4 && g.hands.map(h => h.length).join() === '1,6,6,6'; console.log(ok ? 'ok  ' : 'FAIL', 'within $1: every player draws one:', res.bonusTo.join(''), 'hand sizes after', g.hands.map(h => h.length).join(',')); if (!ok) fails++; }
// after the last check of the night nobody draws
{ const g = E.newGame({ players: 4, specials: true, seed: 7 });
  g.queue = [{ name: 'Last', amount: 21 }];
  g.hands[0] = [20, 1].map(card);
  E.startRound(g); E.chipIn(g, 0, g.hands[0].map(c => c.id), 1); for (let s = 1; s < 4; s++) E.sitOut(g, s, 2);
  const res = E.count(g);
  const ok = res.exact && res.bonus === 2 && res.bonusTo.length === 0 && g.bonusCards === 0 && g.phase === 'over' && g.hands.map(h => h.length).join() === '0,5,5,5';
  console.log(ok ? 'ok  ' : 'FAIL', 'exact on the last check: won, and nobody draws:', 'hand sizes after', g.hands.map(h => h.length).join(','), 'phase', g.phase); if (!ok) fails++; }
console.log(fails ? fails + ' FAILED' : 'all counting cases pass');
process.exit(fails ? 1 : 0);
