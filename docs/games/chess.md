# Chess (rules in our own words)

The rules of chess are in the public domain. This text follows the international laws
(article numbers in brackets) and is what a builder model is given as the rulebook.
Pack: `ldx.chess` (and `ldx.chess-six`, the 6x6 variant at the end).

## Board and pieces (Art. 2)

- Two players, the first player (White) and the second player (Black). The board has
  8 columns (files a to h, left to right from White's side) and 8 rows (ranks 1 to 8,
  rank 1 nearest White). Squares are named file then rank: a1, e4, h8.
- Each player has 16 pieces: 8 pawns, 2 knights, 2 bishops, 2 rooks, 1 queen, 1 king.
- Start: White's rank 1 from a to h holds rook, knight, bishop, queen, king, bishop,
  knight, rook; rank 2 holds White's pawns. Black mirrors this on ranks 8 and 7 (queen
  on d8, king on e8).

## Moving (Art. 1, 3)

- White moves first; the players then move one at a time. A player must move on
  their turn; there is no passing.
- A piece may not move to a square holding a piece of its own side. Moving to a
  square holding an enemy piece captures it: the enemy piece leaves the board.
- Bishop: any distance diagonally. Rook: any distance along a rank or file. Queen:
  either. None of them may jump over pieces.
- Knight: to a square two away on one axis and one on the other (an L shape). It
  jumps over anything in between.
- King: one square in any direction; plus castling, below.
- Pawn: one square straight forward (towards the far side) to an empty square. From
  its starting rank it may instead move two squares straight forward if both squares
  are empty. It captures one square diagonally forward. It never moves backwards.
- En passant (Art. 3.7.4): if a pawn has just moved two squares and passed a square
  that an enemy pawn attacks, that enemy pawn may, on the very next move only, capture
  it by moving to the passed square, as if it had moved one square.
- Promotion (Art. 3.7.5): a pawn reaching the far rank is at once replaced by a queen,
  rook, bishop or knight of its own side, as its player chooses.
- Castling (Art. 3.8.2): the king moves two squares towards one of its rooks, and that
  rook jumps to the square the king crossed. Allowed only if neither that king nor that
  rook has moved yet in the game, every square between them is empty, the king is not
  in check, and the king does not cross or land on a square attacked by the opponent.

## Check (Art. 3.9)

- A king is in check when an enemy piece could capture it next move. No move may leave
  or put the mover's own king in check. Every move that obeys this and the piece rules
  is legal.

## End of the game (Art. 5, 9.6)

- Checkmate: the player to move is in check and has no legal move. The other player
  wins.
- Stalemate: the player to move is not in check and has no legal move. Tie.
- Dead position (as encoded here): only the two kings are left; or the kings and one
  knight or one bishop; or the kings and any number of bishops all standing on squares
  of one colour. Tie.
- Fivefold repetition: the same position occurs for the fifth time (the start position
  counts). Same position means the same pieces on the same squares, the same player to
  move, the same castling rights, and the same en passant capture available. Tie.
- Seventy-five moves: 75 moves by each player (150 single moves) in a row with no pawn
  move and no capture. Tie.
- Draws a player must claim (threefold repetition, fifty moves), draws by agreement,
  resignation and the clock are not part of this encoding: they are choices or
  equipment outside the board rules.

## For the encoding (interface)

So results can be checked move by move against other chess programs:

- Each turn is one prompt for the player to move, labelled `move`, whose options are
  every legal move written as from-square then to-square, with a lowercase letter for
  a promotion: `e2e4`, `g1f3`, `e1g1` (castling is written as the king's move),
  `e7e8q`, `e7e8n`.
- Seat `s1` is White, `s2` is Black. A tie ends the game with both seats as winners.

## The 6x6 variant (`ldx.chess-six`)

A published small variant: 6 files (a to f) and 6 ranks. No bishops: the back rank
from a is rook, knight, queen, king, knight, rook, with six pawns in front. Pawns never
move two squares (so there is no en passant), there is no castling, and a pawn promotes
to a queen, rook or knight. Everything else is as above.
