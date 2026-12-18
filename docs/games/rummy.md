# Rummy (one hand)

A rules text written for Ludidux. Rummy is the traditional melding game; this
is the basic form for two to six players, one hand, stated exactly so it can
be encoded and checked. The rule refs in `packs/open-melds` point at these
section headings.

## Cards and deal

One standard deck, no jokers. Aces are low. Each player is dealt ten cards with
two players, seven with three or four, six with five or six. The next card
starts the face-up discard pile; the rest is the face-down stock.

## Melds

A meld is three or four cards of the same rank (a set), or three or more cards
of one suit in sequence (a run), ace low: A-2-3 is a run, Q-K-A is not.

## A turn

1. Draw the top card of the stock or the top card of the discard pile.
2. Then, as many times as you like: lay a meld from your hand face up on the
   table, or lay off one card onto any meld on the table (a fourth card on a
   set, or a card that extends a run at either end).
3. Finish by discarding one card face up onto the discard pile. You may not
   discard the card you just took from the discard pile.

## Running out of stock

When the stock is empty, the discard pile except its top card is turned over
to make a new stock (it is not shuffled). If the stock runs out a second time,
or after 300 turns in all, the hand ends with nobody going out.

## Going out and scoring

You go out when your last card is melded, laid off or discarded. The player who
goes out wins and scores the value of all cards left in the other players'
hands: aces 1, two to ten face value, jacks, queens and kings 10.

If the hand ends with nobody going out, the player or players with the lowest
value left in hand win.
