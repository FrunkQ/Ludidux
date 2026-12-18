# Crazy Eights (one hand)

A rules text written for Ludidux. Crazy Eights is a traditional shedding game;
this is one common form of it, stated exactly so that it can be encoded and
checked. The rule refs in `packs/wild-eights` point at these section headings.

## Cards and deal

Two to seven players use one standard 52-card deck with no jokers. The deck is
shuffled. With two players each is dealt seven cards; with three or more, five
each. The next card is turned face up to start the discard pile; it is the
starter. The rest is the face-down stock.

## Matching

A card matches the discard pile if it has the same rank as the top card, or the
current suit. The current suit is the suit of the top card, unless that card is
an eight, when it is the suit named by the player who played the eight. A
starter that is an eight counts with its own suit.

Eights are wild: an eight may be played on anything. Whoever plays an eight
names any suit, which becomes the current suit.

## A turn

The first player is the one after the dealer; play goes clockwise.

1. On your turn, play one matching card from your hand onto the discard pile,
   or draw the top card of the stock. You may draw even if you could play.
2. After drawing, you may play one matching card (the drawn card or any other),
   or pass.
3. If the stock is empty and you cannot or will not play, you pass.

## End of the hand

The first player to play their last card wins. Every other player scores
penalty points for the cards left in their hand: 50 for an eight, 10 for a
king, queen or jack, 1 for an ace, and face value for the rest.

If the stock is empty and every player in turn passes without playing, the hand
is blocked. Everyone scores penalty points for their own hand, and the player
or players with the fewest penalty points win.
