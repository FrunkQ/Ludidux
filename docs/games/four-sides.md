# Four sides: a small card game of our own

An original game written to prove split cards and cards attached round a host.
It is a test piece, not a finished design.

## 1. Components

72 cards:

- 24 hosts: kinds 1 to 4, six of each. Kinds 1 and 2 cost 1, kinds 3 and 4 cost 2.
- 48 split guests. Half of them have a top half and a bottom half, the other
  half a left half and a right half. Each half is a different guest with its own
  cost:

| Guest | Side | Cost | Scores |
| --- | --- | --- | --- |
| 1 | top | 1 | 4 on the host kind it likes, otherwise 1 |
| 2 | bottom | 0 | 1 for each other guest 2 on the same side of the same host |
| 3 | left | 1 | 1 |
| 4 | right | 1 | 5 if its host has a guest on all four sides |
| 5 | bottom | 2 | 1 for each different kind of host you have |
| 6 | left | 2 | 4 if there is a guest on the right of the same host |

## 2. Setup

Shuffle the cards into a deck. Deal five to each player. The pool starts empty.

## 3. Your turn

Do one of these:

- **Draw** two cards, one at a time, each from the deck or face up from the pool.
  You may never hold more than eight, so with seven you draw one, and with eight
  you cannot draw.
- **Play a host** in front of you and pay its cost.
- **Attach a guest.** Choose one half of a split card and put it on that side of
  one of your hosts. The other half counts for nothing from now on. Each side
  holds one guest, except that any number of guest 2 may share a side. Pay the
  cost of the half you chose.
- **Lay a blank.** Put any card from your hand face down in front of you, free. It
  is a host of no kind.

**Paying:** put that many cards from your hand into the pool.

**Guest 3:** each time you put a guest on a top side, draw a card from the deck for
each guest 3 you have.

## 4. The pool

At the end of a turn, if the pool holds ten or more cards, remove them all from
the game.

## 5. End of the game

When the deck is empty at the end of a turn, finish the round so everyone has had
the same number of turns.

## 6. Scoring

Each host that is not blank scores 1. Each guest scores as in the table. Most
points wins; a tie goes to the player with more cards in hand, and if still tied
they share the win.
