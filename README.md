# Keep the Change

A playable prototype of a silent co-op card game about splitting the check. You take one seat and AI players fill the others.

Everyone is dealt a hand of cash from one shuffled deck. A night is five checks. For each one, nobody talks and each player gets one play: slide in a face-down stack of any size, or sit out. Then the pile is counted. Cover the check and it is won. Come up short and it is lost, and the pile is gone either way. Hands do not refill, so the cash you were dealt has to last the night. Win as many of the five as you can.

## Play it

There is no build step. Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

and visit `http://localhost:8000`. The same files work as they are on GitHub Pages.

Keys: `1` to `9` pick cards, `Enter` chips in, `S` sits out, `Space` flips the next check.

## Rules in this build (v0.3)

- **Cash.** 72 cards, $600 in all: 4 × $50, 6 × $20, 14 × $10, 23 × $5, 25 × $1.
- **Special cards.** Eleven, shuffled into the cash. They are listed below.
- **Hands.** 9 cards each with two players, 6 with three, 5 with four, and 4 with five or six. Every table starts with about twenty cards. Hands do not refill.
- **Checks.** The check deck has 14, from $9 to $112: $9, $13, $21, $26, $28, $30, $34, $37, $41, $45, $52, $58, $88 and $112. A night deals five at random.
- **A round.** Each check gets one round. Every player gets one play: a face-down stack, or sitting out. When everyone has played or sat out, the pile is shuffled, flipped and counted. There is no second try.
- **Won or lost.** A pile that covers the check wins it. A pile that comes up short loses it. The pile is gone either way, and anything over the check is lost too.
- **Bonus cards.** A pile within $1 of the check, over or under, earns the table one card from the rest of the deck. A pile exactly on the check earns two. Bonus cards go to whoever holds the fewest cards.
- **Score.** Checks won out of five. Five is a car service home, four a shared cab, three the night bus, two a walk, and fewer than that is washing dishes.

| Card | Count | What it does |
| --- | --- | --- |
| Double | 2 | The cash in the pile counts twice. |
| Loose change | 3 | Covers a shortfall of up to $5. Bonus cards still go by the pile itself. |
| Call it even | 2 | If the pile lands in the same tens as the check, it counts as an exact match whatever the ones: $50 to $59 all pay a $58 check and draw the two bonus cards. Anywhere else it does nothing. |
| Pocket lint | 3 | Worth nothing. It only makes a stack look thicker than it is. |
| On the house | 1 | Played alone as your play. The check is won for free and every stack goes back. |

## How the AI players think

They use only what a person at the table could see: the check, who has played, in what order and when, and how thick each stack is. They never look at another hand or inside a stack.

First they size up the check, all from the same public numbers, so they all reach the same answer:

- The table probably holds the number of cards in hands times what an unseen card is worth on average.
- An even share of that for each check still to come is the yardstick. A check that costs more than about 1.8 shares is let go, and every AI sits out before the first beat.
- They always go for the last check of the night.
- A stack from anyone straight after the flip, big enough to bring the rest within reach, pulls them back in.

When they go for a check they share one habit, and they read your stacks by it too:

- After a moment to read the check, the table starts with the biggest bill that fits it and works down to $1s, a beat for each. A $34 check starts with $20s, a $58 check with $50s, and a $9 check with $5s. At the default tempo a beat is about 2.4 seconds.
- A stack is one kind of bill: the kind that is due when it lands. Two cards on the $10 beat means $20.
- A stack too thick to be that means "I've got the rest."
- After the $1s comes a pause. Then whoever can finish the check for the least goes first, and a stack that late means "that covers it." Nobody adds money to a pile that will still be short.

On the house goes on a check the table would otherwise let go. A Double, Loose change or Call it even is held until last call.

Nothing on the table keeps time. Stacks are shown in the order they were played, and the beat is kept by feel. A setting called training wheels draws the AIs' clock on the check as a study aid. It is off by default because it makes the table far too predictable.

How well the AIs keep time is a setting:

- **Tight.** Near-perfect timing and no padded stacks.
- **Loose** (the default). Timing drifts, so a stack can land a beat early or late. Now and then an AI misses a stack that has just landed, or tucks small bills under a plain stack.
- **Messy.** More of all three.

## What the simulations say

`node tests/headless.js 400` plays whole nights with an AI in every seat on a virtual clock. It needs Node and nothing else. Checks won per night out of five, 400 nights each:

| Table | 2 players | 3 | 4 | 5 | 6 |
| --- | --- | --- | --- | --- | --- |
| Tight | 3.36 | 3.51 | 3.87 | 3.93 | 4.37 |
| Loose | 3.08 | 3.05 | 3.15 | 3.04 | 3.19 |
| Messy | 3.02 | 2.85 | 2.88 | 2.85 | 2.97 |
| Loose, no special cards | 2.67 | 2.66 | 2.89 | 2.84 | 3.03 |

With 400 nights behind each figure, read them to about a tenth of a check either way.

At four players with loose timing, the table wins all five on about one night in ten, and one or none about as often. It starts with about $145, loses about $30 of it in piles that come up short, and ends with about $45 unspent.

Three things the numbers flag:

- Five random checks can add up to anything from $97 to $355, so nights swing a lot.
- Call it even barely moves the win count, but it lifts exact counts from about 1.1 to 1.4 a night, so its main effect is more bonus cards.
- Pocket lint has no job in a game without refills. It is a dead card.

`tests/headless.js` also seats a player who moves at random, to check that no round stalls and no card goes missing. `node tests/unit.js` checks the counting rules case by case.

## Settings in the page

How well the AIs keep time, tempo, 2 to 6 players, special cards, refilling hands after every check (off in the game as designed), showing who put in what after each count, peeking at the AIs' hands, and the training-wheels clock.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | The page, with the how-to-play and settings sheets. |
| `styles.css` | The look: a diner guest check on a pink tabletop. |
| `engine.js` | The rules: deck, checks, rounds, counting, bonus cards, scoring. No interface code, and a game is plain JSON. |
| `bots.js` | The AI players. |
| `app.js` | The interface: drawing, input and the round clock. |
| `fonts/` | The three typefaces and their licenses. |
| `tests/headless.js` | The simulations above. |
| `tests/unit.js` | The counting rules, case by case. |

`index.html` wraps its two header buttons in a `<claude-header>` element and `app.js` looks for `window.claude.hot`. Both matter only when the page runs as a Claude artifact. Anywhere else the element is a plain container and the lookup finds nothing.

## Status

A first playable. It has been played start to finish by scripts in desktop Chrome at laptop and phone sizes, and not yet by a person on a real phone.

## Credits

The typefaces are used under the SIL Open Font License 1.1, with the license texts in `fonts/`:

- Big Shoulders Display, copyright 2019 The Big Shoulders Project Authors
- Instrument Sans, copyright 2022 The Instrument Sans Project Authors
- Reenie Beanie, copyright 2010 Typeco
