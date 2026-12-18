# Keep the Change

A playable prototype of a silent co-op card game about splitting the check. You take one seat and AI players fill the others.

Everyone shares one shuffled deck of cash. A check lands, nobody talks, and each player gets one play: slide in a face-down stack of any size, or sit out. Then the pile is counted. Cover the check and it is paid, though anything over is gone. Come up short and the table owes the difference plus an apology, and goes again. Pay every check before the cash runs out.

## Play it

There is no build step. Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

and visit `http://localhost:8000`. The same files work as they are on GitHub Pages.

Keys: `1` to `7` pick cards, `Enter` chips in, `S` sits out, `Space` flips the next check.

## Rules in this build (v0.2)

- **Cash.** 68 cards, $400 in all: 6 × $20, 14 × $10, 23 × $5, 25 × $1.
- **Hands.** 5 cards each, 6 with three players, 7 with two. The rest of the deck is the ATM.
- **Checks.** Ten a night, $325 in all: $9, $13, $21, $26, $30, $34, $37, $45, $52 and $58, in random order. Tables of two or three add an $11 check.
- **A round.** Every player gets one play: a face-down stack, or sitting out. When everyone has played or sat out, the pile is shuffled, flipped and counted.
- **Covered.** The check is paid. Anything over is lost.
- **Short.** The table owes the shortfall plus a $5 apology and plays another round for the same check.
- **Drawing.** After every count, everyone draws back up from the ATM.
- **Winning.** Pay the last check. The score is the cash left in hands and in the ATM: $45 or more is a car service home, $25 a shared cab, $10 the night bus, and less than that is a walk. A flawless night leaves $75.
- **Losing.** A check is short and all the cash left, in hands and in the ATM together, cannot cover what is owed.

Special cards are an optional module, off by default. They add nine cards and two checks ($28 and $41):

| Card | Count | What it does |
| --- | --- | --- |
| Double | 2 | The cash in the pile counts twice. |
| Loose change | 3 | Covers a shortfall of up to $5. |
| Pocket lint | 3 | Worth nothing. Chipping it in is the only way to lose it. |
| On the house | 1 | Played alone as your play. The check is free and every stack goes back. |

## How the AI players think

They use only what a person at the table could see: what is owed, who has played, in what order and when, and how thick each stack is. They never look at another hand or inside a stack.

They share one habit, and they read your stacks by it too:

- After a moment to read the check, the table works down from $20s to $10s to $5s to $1s, a beat for each. At the default tempo a beat is about 2.4 seconds.
- A stack is one kind of bill: the kind that is due when it lands. Two cards on the $10 beat means $20.
- A stack too thick to be that means "I've got the rest."
- After the $1s comes a pause. Then whoever can round up for the least goes first, and a stack that late means "that covers it."

Nothing on the table keeps time. Stacks are shown in the order they were played, and the beat is kept by feel. A setting called training wheels draws the AIs' clock on the check as a study aid. It is off by default because it makes the table far too predictable.

How well the AIs keep time is a setting:

- **Tight.** Near-perfect timing and no padded stacks.
- **Loose** (the default). Timing drifts, so a stack can land a beat early or late. Now and then an AI misses a stack that has just landed, or tucks small bills under a plain stack.
- **Messy.** More of all three.

## What the simulations say

`node tests/headless.js 400` plays whole nights with an AI in every seat on a virtual clock. It needs Node and nothing else. Share of nights won, 400 nights each:

| Table | 2 players | 3 | 4 | 5 | 6 |
| --- | --- | --- | --- | --- | --- |
| Tight | 99% | 100% | 100% | 100% | 100% |
| Loose | 81% | 73% | 83% | 76% | 65% |
| Messy | 78% | 62% | 70% | 61% | 51% |
| Loose, with special cards | 90% | 93% | 94% | 88% | 85% |

A table that shares the habit above and keeps perfect time all but solves the game: four tight AIs win every night and get home with about $66 of the $75. That is the case for keeping the clock off the table.

The same script also seats a player who moves at random, to check that no round stalls and no card goes missing.

## Settings in the page

How well the AIs keep time, tempo, 2 to 6 players, the size of the apology ($3, $5 or $10), special cards, showing who put in what after each count, peeking at the AIs' hands, and the training-wheels clock.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | The page, with the how-to-play and settings sheets. |
| `styles.css` | The look: a diner guest check on a pink tabletop. |
| `engine.js` | The rules: deck, checks, rounds, counting, scoring. No interface code, and a game is plain JSON. |
| `bots.js` | The AI players. |
| `app.js` | The interface: drawing, input and the round clock. |
| `fonts/` | The three typefaces and their licenses. |
| `tests/headless.js` | The simulations above. |

`index.html` wraps its two header buttons in a `<claude-header>` element and `app.js` looks for `window.claude.hot`. Both matter only when the page runs as a Claude artifact. Anywhere else the element is a plain container and the lookup finds nothing.

## Status

A first playable. It has been played start to finish by scripts in desktop Chrome at laptop and phone sizes, and not yet by a person on a real phone.

## Credits

The typefaces are used under the SIL Open Font License 1.1, with the license texts in `fonts/`:

- Big Shoulders Display, copyright 2019 The Big Shoulders Project Authors
- Instrument Sans, copyright 2022 The Instrument Sans Project Authors
- Reenie Beanie, copyright 2010 Typeco
