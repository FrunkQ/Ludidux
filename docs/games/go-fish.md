# Go Fish

A rules text written for Ludidux. Go Fish is a traditional children's card
game; this is one common form of it, stated exactly so it can be encoded and
checked. The rule refs in `packs/rank-books` point at these section headings.

## Cards and deal

Two to six players use one standard 52-card deck with no jokers. With two or
three players each is dealt seven cards; with four or more, five each. The rest
are spread face down as the pool.

## A turn

Play goes clockwise from the first player.

1. If your hand is empty, draw a card from the pool first. If the pool is empty
   too, your turn is skipped.
2. Ask one other player who has cards for a rank you hold at least one card of.
3. If they have any cards of that rank, they must give you all of them, face
   up. You take another turn.
4. If they have none, they say "go fish" and you draw the top card of the pool.
   If it is the rank you asked for, you show it and take another turn.
   Otherwise your turn ends. If the pool is empty, your turn simply ends.

## Books

Whenever you hold all four cards of a rank, you lay them face up in front of
you as a book.

## End

The game ends when all thirteen books have been made. The player or players
with the most books win.
