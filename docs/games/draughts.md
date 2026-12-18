# Draughts (English draughts, checkers; rules in our own words)

The rules of English draughts are in the public domain. Pack: `ldx.draughts`. It is
built from the Kit's `board` helpers and is the worked example of them.

## Board and pieces

- Two players. A board of 8 by 8 squares; only the dark squares are used. Squares are
  named file then rank from the first player's side (a1 to h8); a1 is dark.
- Each player has 12 men, on the dark squares of the three rows nearest them.
- The first player moves first; then the players take turns. There is no passing.

## Moving

- A man moves one square diagonally forwards to an empty square.
- A capture: a piece jumps over a diagonally adjacent enemy piece to the empty square
  just beyond it, and the enemy piece is removed. Men capture forwards only.
- If, after a jump, the same piece can jump again, it must, in the same move. A piece
  may not jump the same enemy piece twice.
- Capturing is compulsory: if a player can capture, they must, though they may choose
  which capture to make when there is more than one.
- A man that reaches the far row is crowned a king, and the move ends there, even if
  the new king could jump again.
- A king moves and captures one square diagonally in any direction, forwards or back.

## End

- A player who has no legal move on their turn (no pieces left, or all blocked) loses.
- Draws by agreement, and the 40-move draw that a player may claim, are player choices.
  The pack ends the game as a draw after 80 moves in a row (40 each) with no capture
  and no man moved, so that games always end.
