# Gin Rummy (one hand)

A rules text written for Ludidux. Gin Rummy is a traditional game; this text
follows the standard Gin Rummy Association rules as implemented in OpenSpiel's
`gin_rummy` with its default settings, so that encodings can be checked move by
move against that implementation. It is the rulebook given to builder models in
the Gin Rummy pipeline test, and the rule refs in `packs/gin-rummy` point at its
section headings.

## Cards and deal

Two players use one standard 52-card deck with no jokers. Aces are low: an ace
never follows a king in a run.

The deck is shuffled. The first player is dealt ten cards, then the second
player ten. The next card is turned face up beside the stock: it is the upcard.
The rest of the deck is the face-down stock.

## Melds and deadwood

A meld is either three or four cards of the same rank, or three, four or five
cards of the same suit in sequence (a run). A longer sequence is laid as two
melds, for example six cards as two runs of three. A card can belong to only one meld at a
time. Cards not in a meld are deadwood. Deadwood is worth 1 for an ace, 2 to 10
at face value, and 10 for a jack, queen or king. A hand's deadwood count is the
lowest total the player can reach by arranging the hand into melds.

## First upcard

The first player may take the upcard or pass. If the first player passes, the
second player may take it or pass. If both pass, the first player must draw the
top card of the stock, and the upcard goes to the discard pile, out of play. A
player who takes the upcard (or the stock card) then discards as in a normal
turn, and play continues with the other player.

## A turn

1. Draw: take the upcard, or draw the top card of the stock. When a player draws
   from the stock, the upcard goes to the discard pile, out of play, and there is
   no upcard until the next discard.
2. Discard: put one card from the hand face up as the new upcard, or knock (see
   Knocking). Any card may be discarded, including the card just taken.

## Knocking

A player who has just drawn may knock instead of discarding, if the hand can be
brought to a deadwood count of 10 or less after discarding one card. The knocker
then:

1. discards one card face down to the discard pile, choosing one that still
   allows a deadwood count of 10 or less;
2. lays down melds one at a time, choosing only melds that belong to some
   arrangement with deadwood of 10 or less;
3. ends by passing, once the cards left in hand total 10 or less. Those cards are
   the knocker's deadwood. The knocker passes even when no cards are left (gin):
   the pass is always a separate step.

A knock with no deadwood at all is gin.

## Laying off

After a knock that is not gin, the other player may lay off cards from their
hand onto the knocker's melds, one at a time: the fourth card of a three-card
set, or a card that extends a run at either end (a card laid off extends the run
for later layoffs too, and a run may grow past five cards this way). The player may stop at any time by passing. Nothing may
be laid off on gin. Then the other player lays down any melds of their own, one
at a time, and passes when done. The cards left in their hand are their deadwood.

## The wall

When a discard leaves exactly two cards in the stock, the next player may not
draw. They may knock using the upcard (it joins their hand, and the knock goes on
as above) if that brings their deadwood to 10 or less; otherwise they pass and
the hand ends with no score.

## Hands without a knock

The hand also ends with no score if the upcard is taken 50 times in the hand in
normal draws (taking the first upcard does not count towards the 50), or if both
players in turn take the upcard and discard that same card straight back. For this
second check, taking the first upcard at the start of the hand does count: if one
player takes the first upcard and throws it straight back, and the other player
then takes it and throws it straight back too, the hand ends.

## Scoring

The hand is the whole game. If the knocker's deadwood is lower than the other
player's, the knocker scores the difference. With gin, the knocker scores the
difference plus a 25-point bonus. If the other player's deadwood is equal to or
lower than the knocker's (an undercut, never possible against gin), the other
player scores the difference plus a 25-point bonus. The other player's score is
the negative of the knocker's. A hand that ends without a knock scores 0 for both.

## Interface for encodings

So that an encoding can be checked against the reference, use these names:
zones `stock`, `upcard`, `discard`, `hand` (one per player) and `melds` (one per
player); a per-player counter `points` holding the score above; the 52 cards as
slots `As` to `Kh` (rank A 2 3 4 5 6 7 8 9 T J Q K, then suit s c d h); and
these choice words: `take` and `pass` for the first upcard, `stock` when both
have passed, `upcard` or `stock` to draw, a card to discard or `knock`, `pass`
or `knock` at the wall, `pass` to finish laying melds or laying off, a list of
cards for a meld, a card for a layoff. Every decision is one choice by one player.
