# Klondike (patience)

A rules text written for Ludidux. Klondike is the traditional one-player
patience game; this is the draw-one form with three passes through the stock,
stated exactly so it can be encoded and checked. The rule refs in
`packs/seven-columns` point at these section headings.

## Layout

One standard 52-card deck, shuffled. Deal seven columns from left to right:
the first column gets one card, the second two, and so on up to seven. In each
column only the top card is face up. The remaining 24 cards are the face-down
stock. Above the columns are four foundation piles, one per suit, empty at the
start.

## Moves

On each move, do one of these:

1. Draw: turn the top card of the stock face up onto the waste pile.
2. Redeal: when the stock is empty, turn the waste pile over to make a new
   stock. You may go through the stock three times in all (two redeals).
3. Build a foundation: move the top card of the waste or of a column onto its
   suit's foundation. Foundations are built up in suit from ace to king. Cards
   on a foundation stay there.
4. Build a column: move the top card of the waste onto a column, or move any
   face-up card of a column together with all the face-up cards on top of it
   onto another column. The moved card must be one rank lower than the card it
   lands on and of the other colour (red on black, black on red). Only a king,
   with the cards on it, may go into an empty column.
5. Whenever a column's face-up cards are all moved away, turn its top
   face-down card face up.

## End

You win when all 52 cards are on the foundations. The game ends without a win
when no move is possible, or after 600 moves. (A player may also simply walk
away and start a new game.)
