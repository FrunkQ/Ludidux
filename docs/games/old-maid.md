# Old Maid

A rules text written for Ludidux. Old Maid is a traditional children's card
game; this is the common form, stated exactly so it can be encoded and checked.
The rule refs in `packs/odd-queen` point at these section headings.

## Cards and deal

Two to eight players. Take one queen (the queen of clubs) out of a standard
deck and set it aside unseen; 51 cards remain, so one queen has no partner. Deal
all 51 cards one at a time clockwise; some players get one more than others.

## Pairs

Whenever a player holds two cards of the same rank, they lay that pair face up
in front of them. Everyone does this straight after the deal.

## A turn

Play goes clockwise. On your turn, take one card, unseen, from the hand of the
next player in turn who still holds cards, and add it to yours. If it makes a
pair, lay the pair down. A player whose hand becomes empty is out (safe).

## End

When only one player still holds cards, that player holds the odd queen and
loses; everyone else wins. If the game somehow runs 600 turns, it stops and
whoever holds the odd queen loses.
