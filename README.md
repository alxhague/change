# Keep the Change

A playable prototype of a silent co-op card game about splitting the check. You take one seat and AI players fill the others.

Everyone is dealt a hand of cash from one shuffled deck. A night is five checks: two small, two medium and one large, in an order nobody knows. For each one, nobody talks and each player gets one play: slide in a face-down stack of any size, or sit out. Then the pile is counted. Cover the check and it is won. Come up short and it is lost, and the pile is gone either way. Hands do not refill. The only new cards are bonus cards, which everyone draws when a pile lands on the check or within $1 of it. Win as many of the five as you can.

The checks are priced so that the deal does not decide the night: the cash a table is dealt can nearly always pay for all five, if the table splits it well.

## Play it

There is no build step. Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

and visit `http://localhost:8000`. The same files work as they are on GitHub Pages.

Keys: `1` to `9` and `0` pick your first ten cards, `Enter` chips in, `S` sits out, `Space` flips the next check.

## Rules in this build (v0.5)

- **Cash.** 72 cards, $600 in all: 4 × $50, 6 × $20, 14 × $10, 23 × $5, 25 × $1.
- **Special cards.** Eleven, shuffled into the cash. They are listed below.
- **Hands.** 10 cards each with two players, 7 with three, 5 with four, and 4 with five or six. Every table starts with twenty cards or a few more. Hands do not refill, so bonus cards are the only new cash.
- **Checks.** The check deck has 14, in three price bands. Five are marked `$`: $6, $8, $9, $11 and $13. Five are marked `$$`: $16, $19, $22, $25 and $28. Four are marked `$$$`: $34, $39, $45 and $52.
- **A night.** Two `$` checks, two `$$` checks and one `$$$` check, shuffled so nobody knows the order. A night always totals between $83 and $129.
- **A round.** Each check gets one round. Every player gets one play: a face-down stack, or sitting out. When everyone has played or sat out, the pile is shuffled, flipped and counted. There is no second try.
- **Won or lost.** A pile that covers the check wins it. A pile that comes up short loses it. The pile is gone either way, and anything over the check is lost too.
- **Bonus cards.** A pile within $1 of the check, over or under, earns every player one card from the rest of the deck. A pile exactly on the check earns every player two. Everyone draws one card at a time, starting with you and going around the table. A pile that is $1 short loses the check and still earns everyone a card. Nobody draws after the fifth check.
- **Score.** Checks won out of five. Five is a car service home, four a shared cab, three the night bus, two a walk, and fewer than that is washing dishes.

| Card | Count | What it does |
| --- | --- | --- |
| Double | 2 | The cash in the pile counts twice. |
| Loose change | 3 | Covers a shortfall of up to $5. Bonus cards still go by the pile itself. |
| Call it even | 2 | If the pile lands in the same tens as the check, it counts as an exact match whatever the ones: $20 to $29 all pay a $28 check, and everyone draws two bonus cards. Anywhere else it does nothing. On a check under $10 the card pays for it alone. |
| Pocket lint | 3 | Worth nothing. It only makes a stack look thicker than it is. |
| On the house | 1 | Played alone as your play. The check is won for free and every stack goes back. |

## How the AI players think

They use only what a person at the table could see: the check, who has played, in what order and when, and how thick each stack is. They never look at another hand or inside a stack.

First they size up the check, all from the same public numbers, so they all reach the same answer:

- The table probably holds the number of cards in hands times what an unseen card is worth on average.
- An even share of that for each check still to come is the yardstick. A check that costs more than about 1.8 shares is let go, and every AI sits out before the first beat. At the current prices that almost never happens.
- They always go for the last check of the night.
- A stack from anyone straight after the flip, big enough to bring the rest within reach, pulls them back in.

When they go for a check they share one habit, and they read your stacks by it too:

- After a moment to read the check, the table starts with the biggest bill that fits it and works down to $1s, a beat for each. A $34 check starts with $20s, a $52 check with $50s, and a $9 check with $5s. At the default tempo a beat is about 2.4 seconds.
- A stack is one kind of bill: the kind that is due when it lands. Two cards on the $10 beat means $20.
- A stack too thick to be that means "I've got the rest."
- After the $1s comes a pause. Then whoever can finish the check for the least goes first, and a stack that late means "that covers it." Nobody adds money to a pile that will still be short.

On the house goes on a check the table would otherwise let go, on the last check, or on the one before it when that check costs at least a share. A Double, Loose change or Call it even is held until last call.

Nothing on the table keeps time. Stacks are shown in the order they were played, and the beat is kept by feel. A setting called training wheels draws the AIs' clock on the check as a study aid. It is off by default because it makes the table far too predictable.

How well the AIs keep time is a setting:

- **Tight.** Near-perfect timing and no padded stacks.
- **Loose** (the default). Timing drifts, so a stack can land a beat early or late. Now and then an AI misses a stack that has just landed, or tucks small bills under a plain stack.
- **Messy.** More of all three.

## What a deal allows

`node tests/deals.js 20000` deals whole nights and asks what a table could do if it saw every hand. It needs Node and nothing else. At 20,000 nights it takes several minutes; `node tests/deals.js 2000` takes well under one. Over 20,000 nights per table size:

| | 2 players | 3 | 4 | 5 | 6 |
| --- | --- | --- | --- | --- | --- |
| The dealt cards alone can pay all five | 93.2% | 95.5% | 93.2% | 93.2% | 99.0% |
| A smart table wins all five | 99.7% | 99.9% | 99.8% | 99.8% | 100.0% |
| Doomed nights, out of 20,000 | 3 | 0 | 0 | 0 | 0 |

- **The dealt cards alone** means the hands split perfectly across the five checks, with no bonus cards.
- **A smart table** plays check by check. It keeps as many later checks payable as it can, takes exact change when that costs nothing, and draws real bonus cards. It cannot see the deck.
- **Doomed** means no line of play wins all five, even for a table that knew the order of the deck.

Measured the same way, v0.4 scored 26%, 26%, 36%, 36% and 58% on the first row, and about one two-player night in six was doomed. Its checks ran from $9 to $112 and a night was five of them at random.

The same script turns the dials. Figures are for the first row at four players:

- Every check a tenth dearer: 88.6%. A tenth cheaper: 96.3%.
- Five checks at random instead of the fixed mix: 85.2%, with nights from $47 to $198.
- Hands one card smaller: 73.0%. At two, three and six players it is 85.7%, and at five 64.7%.
- No special cards: 91.6%.

The solver's counting is checked against the engine: the script ends by replaying 300 of the smart table's nights through `engine.js`.

## What the AI tables do

`node tests/report.js 2000` plays whole nights with an AI in every seat on a virtual clock and prints every figure in this section. Checks won per night out of five, 2,000 nights each:

| Table | 2 players | 3 | 4 | 5 | 6 |
| --- | --- | --- | --- | --- | --- |
| Tight | 4.79 | 4.93 | 4.95 | 4.97 | 5.00 |
| Loose | 4.54 | 4.59 | 4.42 | 4.36 | 4.33 |
| Messy | 4.46 | 4.44 | 4.25 | 4.13 | 4.16 |
| Loose, no special cards | 4.13 | 4.40 | 4.36 | 4.34 | 4.33 |
| Loose, hands one card smaller | 4.38 | 4.39 | 4.15 | 4.03 | 4.13 |

With 2,000 nights behind each figure, read them to about 0.05 of a check either way.

With loose timing a table wins all five on more than half of nights, and two or fewer on about one night in thirty. At four players it is dealt about $145, draws about eighteen bonus cards over the night, loses about $11 in piles that come up short, and ends with about $180 unspent.

What the numbers flag:

- These AIs find the night easy. They share a timing code by construction, and a real table has to find its own. With a player who moves at random in one seat, a four-player table still wins about 4 of 5.
- Bonus cards pile up as surplus. At four players the loose table ends the night with about $180, more than the $145 it was dealt.
- Hands grow. At four players the biggest hand of a night averages about nine cards and has reached 13. With two players it averages about thirteen and has reached 18.
- Call it even barely moves the win count. It lifts exact counts by about 0.2 a night at four players, which is about one more bonus card for the table.
- Special cards matter most at small tables. Leaving all eleven out costs about 0.4 of a check a night at two players and almost nothing at four or more.
- Pocket lint has no job in a game without refills. It is a dead card in a hand and a dud as a bonus card.

`node tests/headless.js 2000` prints the first four rows of the table on its own. It also seats a player who moves at random, to check that no round stalls and no card goes missing. `node tests/unit.js` checks the counting rules case by case.

## Settings in the page

How well the AIs keep time, tempo, 2 to 6 players, special cards, refilling hands after every check (off in the game as designed), showing who put in what after each count, peeking at the AIs' hands, and the training-wheels clock.

## On the page

Each check shows its mark beside its name. The header lists the night's five marks from small to large: crossed off once a check is counted, and filled in for the check on the table.

Bonus cards can take a hand well past what it was dealt. When a hand outgrows its row, the cards fan out, each tucked under the next. When too little of a card shows to read its face, it shows a large corner mark instead, and a special card runs a short name up its edge. A hand too big to fan in one row breaks into two. Beside a name, the card count turns from pips into a number past seven cards.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | The page, with the how-to-play and settings sheets. |
| `styles.css` | The look: a diner guest check on a pink tabletop. |
| `engine.js` | The rules: deck, checks, rounds, counting, bonus cards, scoring. No interface code, and a game is plain JSON. |
| `bots.js` | The AI players. |
| `app.js` | The interface: drawing, input and the round clock. |
| `fonts/` | The three typefaces and their licenses. |
| `tests/headless.js` | Whole nights with an AI in every seat, and a player who moves at random. |
| `tests/report.js` | Every figure about the AI tables. |
| `tests/deals.js` | What a deal allows: how often the dealt cards can pay all five checks. |
| `tests/unit.js` | The counting rules, case by case. |

`index.html` wraps its two header buttons in a `<claude-header>` element and `app.js` looks for `window.claude.hot`. Both matter only when the page runs as a Claude artifact. Anywhere else the element is a plain container and the lookup finds nothing.

## Status

A first playable. It has been played start to finish by scripts in desktop Chrome at laptop and phone sizes, and not yet by a person on a real phone. The fanned hand was checked the same way, with hands of up to 19 cards.

## Credits

The typefaces are used under the SIL Open Font License 1.1, with the license texts in `fonts/`:

- Big Shoulders Display, copyright 2019 The Big Shoulders Project Authors
- Instrument Sans, copyright 2022 The Instrument Sans Project Authors
- Reenie Beanie, copyright 2010 Typeco
