// Chess, written for three kinds of reader from docs/games/chess.md (our own
// exact text). chessPoints is that text as a checklist; see cards/hearts-levels.ts
// for how the levels are held to it.

import type { Level, LevelSection, RulePoint } from '../types.js';

export const chessPoints: RulePoint[] = [
  { id: 'R1.players', says: 'Two players, White and Black.', wrong: 'Four players in two teams.', must: [['two players', 'two-player'], ['white'], ['black']] },
  { id: 'R1.board', says: 'The board has 8 columns and 8 rows, and each player has 16 pieces.', wrong: 'The board has 10 columns and 10 rows.', must: [['8', 'eight'], ['16', 'sixteen']] },
  { id: 'R1.back', says: 'White’s back row from left to right is rook, knight, bishop, queen, king, bishop, knight, rook.', wrong: 'The king and queen start in the corners.', must: [['rook, knight, bishop, queen, king, bishop, knight, rook']] },
  { id: 'R1.pawns', says: 'Eight pawns stand on the row in front, and Black mirrors White so queen faces queen and king faces king.', wrong: 'The pawns start behind the other pieces.', must: [['pawns'], ['mirrors', 'faces']] },
  { id: 'R2.first', says: 'White moves first.', wrong: 'Black moves first.', must: [['white'], ['first']] },
  { id: 'R2.turns', says: 'Players take turns making one move each, and must move on their turn; there is no passing.', wrong: 'A player may pass instead of moving.', must: [['turns', 'alternate'], ['pass', 'passing', 'skip']] },
  { id: 'R3.own', says: 'A piece may not move to a square holding a piece of its own side.', wrong: 'Two pieces of the same side may share a square.', must: [['own']] },
  { id: 'R3.capture', says: 'Moving to a square holding an enemy piece captures it: that piece leaves the board.', wrong: 'A piece captures by jumping over an enemy piece.', must: [['capture', 'captures', 'capturing'], ['leaves the board', 'removed', 'off the board']] },
  { id: 'R4.rook', says: 'A rook moves any distance along a row or column.', wrong: 'A rook moves diagonally.', must: [['rook'], ['row', 'rank']] },
  { id: 'R4.bishop', says: 'A bishop moves any distance diagonally.', wrong: 'A bishop moves one square at a time.', must: [['bishop'], ['diagonally', 'diagonal', 'diagonals']] },
  { id: 'R4.queen', says: 'A queen moves any distance along a row, column or diagonal.', wrong: 'A queen moves only one square.', must: [['queen']] },
  { id: 'R4.block', says: 'Bishops, rooks and queens may not jump over pieces.', wrong: 'Rooks may jump over pieces.', must: [['jump', 'jumps', 'pass through', 'blocked']] },
  { id: 'R4.knight', says: 'A knight moves two squares one way and one to the side, and jumps over anything in between.', wrong: 'A knight is blocked by pieces in its way.', must: [['knight'], ['two'], ['one'], ['jumps', 'jump', 'jumping']] },
  { id: 'R4.king', says: 'A king moves one square in any direction.', wrong: 'A king may move two squares in any direction.', must: [['king'], ['one square', 'one step'], ['any direction']] },
  { id: 'R5.one', says: 'A pawn moves one square straight forward to an empty square.', wrong: 'A pawn moves one square sideways.', must: [['pawn', 'pawns'], ['forward'], ['empty']] },
  { id: 'R5.two', says: 'From its starting row a pawn may move two squares forward if both are empty.', wrong: 'A pawn may move two squares forward on any turn.', must: [['two'], ['first move', 'starting row', 'starting rank'], ['both']] },
  { id: 'R5.take', says: 'A pawn captures one square diagonally forward, and only that way.', wrong: 'A pawn captures the piece straight in front of it.', must: [['diagonally forward'], ['capture', 'captures']] },
  { id: 'R5.back', says: 'A pawn never moves backwards.', wrong: 'A pawn may move backwards.', must: [['backwards', 'back']] },
  { id: 'R6.move', says: 'Castling: the king moves two squares towards a rook, and that rook jumps to the square the king crossed.', wrong: 'Castling moves the king three squares and leaves the rook where it is.', must: [['castling', 'castle'], ['two squares'], ['rook'], ['crossed']] },
  { id: 'R6.when', says: 'Castling is allowed only if neither piece has moved, the squares between are empty, the king is not in check, and it does not cross or land on an attacked square.', wrong: 'You may castle to get out of check.', must: [['moved', 'unmoved'], ['empty'], ['in check', 'out of check'], ['attacked'], ['land']] },
  { id: 'R7.how', says: 'En passant: when a pawn moves two squares and passes a square an enemy pawn attacks, that enemy pawn may capture it by moving to the passed square.', wrong: 'En passant lets any piece capture a pawn that has moved two squares.', must: [['en passant'], ['two squares', 'two-square'], ['capture']] },
  { id: 'R7.now', says: 'En passant is allowed only on the very next move.', wrong: 'En passant may be played at any later time.', must: [['next move']] },
  { id: 'R8.new', says: 'A pawn that reaches the far row is at once replaced by a queen, rook, bishop or knight, as its player chooses.', wrong: 'A pawn that reaches the far row is removed from the game.', must: [['queen'], ['rook'], ['bishop'], ['knight'], ['choice', 'choose', 'chooses']] },
  { id: 'R13.check', says: 'A king is in check when an enemy piece could capture it next move.', wrong: 'Check means the queen is under attack.', must: [['check'], ['attacked', 'capture', 'attacks']] },
  { id: 'R13.safe', says: 'No move may leave your own king in check.', wrong: 'You may leave your king in check if you prefer.', must: [['own king']] },
  { id: 'R9.mate', says: 'Checkmate: the player to move is in check and has no legal move, and loses.', wrong: 'You win by capturing the most pieces.', must: [['checkmate'], ['win', 'wins', 'won']] },
  { id: 'R10.stale', says: 'Stalemate: the player to move is not in check but has no legal move, and the game is a draw.', wrong: 'A player with no legal move who is not in check loses.', must: [['stalemate'], ['not in check'], ['draw', 'drawn']] },
  { id: 'R11.dead', says: 'The game is a draw when only the kings are left, or the kings and one bishop or knight, or the kings and bishops all on one colour of square.', wrong: 'With only two kings left, White wins.', must: [['kings'], ['bishop'], ['knight'], ['one colour', 'same colour']] },
  { id: 'R12.five', says: 'The game is a draw when the same position occurs for the fifth time, with the same player to move.', wrong: 'Repeating a position loses the game.', must: [['fifth time', 'five times', 'fivefold']] },
  { id: 'R12.quiet', says: 'The game is a draw after 75 moves by each player in a row with no pawn move and no capture.', wrong: 'The game is a draw after 20 moves with no capture.', must: [['75'], ['pawn'], ['capture']] },
  { id: 'R12.claim', says: 'Draws by claim (three repetitions, fifty moves) or agreement, resigning and clocks are not part of this version.', wrong: 'In this version either player may claim a draw after a position has come up three times.', must: [['agree', 'agreed', 'agreement'], ['resign', 'resigning', 'resignation', 'giving up'], ['clock', 'clocks']] },
];

export const chessLevels: Record<Level, LevelSection[]> = {
  beginner: [
    {
      heading: 'What you are trying to do',
      paras: [
        { text: 'Chess is a game for two players. One has the white pieces and the other has the black pieces. There is no luck in it. You win by trapping the other player’s king so that it cannot escape. That is called checkmate.', covers: ['R1.players', 'R9.mate'] },
      ],
    },
    {
      heading: 'Getting ready',
      paras: [
        { text: 'The board has 8 rows of 8 squares. Turn it so each player has a light square in the corner nearest their right hand. Each player has 16 pieces.', covers: ['R1.board'] },
        { text: 'On the row nearest you, White sets out, from left to right: rook, knight, bishop, queen, king, bishop, knight, rook. The eight pawns stand in the row in front. Black does the same on the other side, so each queen faces the other queen and each king faces the other king.', covers: ['R1.back', 'R1.pawns'] },
      ],
    },
    {
      heading: 'Taking turns',
      paras: [
        { text: 'White goes first. Then you take turns, moving one piece each time. You must move when it is your turn. You cannot skip it.', covers: ['R2.first', 'R2.turns'] },
        { text: 'You may never move onto a square where one of your own pieces stands. If an enemy piece stands there, you capture it: it is removed from the game and your piece takes its place.', covers: ['R3.own', 'R3.capture'] },
      ],
    },
    {
      heading: 'How each piece moves',
      paras: [
        { text: 'The rook moves in a straight line along a row or a column, as far as you like. The bishop does the same along the diagonals. The queen can do both, which makes her the strongest piece. None of these three can jump over a piece in the way.', covers: ['R4.rook', 'R4.bishop', 'R4.queen', 'R4.block'], example: 'lines' },
        { text: 'The knight moves in the shape of an L: two squares in a straight line, then one square to the side. It is the only one of your pieces that jumps, so nothing can block it.', covers: ['R4.knight'], example: 'knight' },
        { text: 'The king moves just one square, in any direction. He is slow, and he is the piece you must protect.', covers: ['R4.king'] },
        { text: 'A pawn moves one square straight forward, if that square is empty. On its first move it may go two squares instead, if both squares are empty.', covers: ['R5.one', 'R5.two'], example: 'pawn' },
        { text: 'Pawns capture in a different way from how they move: one square diagonally forward. They cannot capture what is straight in front of them, and they can never go back.', covers: ['R5.take', 'R5.back'], example: 'pawn' },
      ],
    },
    {
      heading: 'Keeping your king safe',
      paras: [
        { text: 'If an enemy piece could capture your king on its next move, your king is in check. You must deal with it straight away. There are three ways: move the king, capture the piece that attacks him, or put another piece in between. You may never make a move that leaves your own king in check.', covers: ['R13.check', 'R13.safe'], example: 'check' },
        { text: 'If your king is in check and nothing you can do will save him, that is checkmate. The game is over and the other player wins. The king is never actually captured.', covers: ['R9.mate'], example: 'mate' },
      ],
    },
    {
      heading: 'Three special moves',
      paras: [
        { text: 'When a pawn gets all the way to the far row, it turns into another piece at once. You choose a queen, rook, bishop or knight. Nearly everyone picks a queen, and you can have more than one.', covers: ['R8.new'], example: 'promotion' },
        { text: 'Castling moves two pieces in one turn and helps hide your king. The king moves two squares towards a rook, and that rook jumps over to the square the king crossed.', covers: ['R6.move'], example: 'castling' },
        { text: 'You may castle only if that king and that rook have not moved yet and every square between them is empty. You also may not castle while you are in check, and the king may not cross or land on a square that is attacked.', covers: ['R6.when'] },
        { text: 'The last one is rare, and has a French name: en passant, "in passing". If an enemy pawn moves two squares and lands right beside your pawn, you may capture it as if it had moved only one. Your pawn moves diagonally to the square it skipped. You must do it on your very next move, or the chance is gone.', covers: ['R7.how', 'R7.now'], example: 'passing' },
      ],
    },
    {
      heading: 'When nobody wins',
      paras: [
        { text: 'If it is your turn, you are not in check, and you have no move you are allowed to make, that is stalemate. The game is a draw, which means nobody wins. Watch out for this when you are far ahead!', covers: ['R10.stale'], example: 'stalemate' },
        { text: 'It is also a draw if there are too few pieces left to trap a king: just the two kings, or the kings with a single bishop or knight. The same goes for kings with nothing but bishops that all stand on squares of the same colour.', covers: ['R11.dead'] },
        { text: 'Two more rules stop a game from going on for ever. It is a draw if exactly the same position comes up for the fifth time with the same player to move. It is also a draw if both players make 75 moves in a row without moving a pawn or making a capture.', covers: ['R12.five', 'R12.quiet'] },
        { text: 'In clubs, players also use clocks, may agree to a draw, claim one sooner, or resign. You do not need any of that here, and this version does not use it.', covers: ['R12.claim'] },
      ],
    },
  ],
  regular: [
    { heading: 'Aim', paras: [{ text: 'Checkmate the enemy king: attack it so that no legal move can save it. The player who does this wins.', covers: ['R9.mate'], example: 'mate' }] },
    {
      heading: 'Setup',
      paras: [
        { text: 'Two players, White and Black, have 16 pieces each on an 8 by 8 board. Each player has a light square in the right-hand corner nearest them.', covers: ['R1.players', 'R1.board'] },
        { text: 'White’s back row, from left to right, is rook, knight, bishop, queen, king, bishop, knight, rook, with eight pawns on the row in front. Black mirrors this across the board, so queen faces queen.', covers: ['R1.back', 'R1.pawns'] },
      ],
    },
    {
      heading: 'Moving',
      paras: [
        { text: 'White moves first, then turns alternate, one move each. You must move; there is no passing.', covers: ['R2.first', 'R2.turns'] },
        { text: 'You may not move onto a square held by your own piece. Moving onto a square held by an enemy piece captures it, and it leaves the board.', covers: ['R3.own', 'R3.capture'] },
        { text: 'The rook moves any distance along a row or column, the bishop any distance diagonally, and the queen either way. None of them may jump over pieces.', covers: ['R4.rook', 'R4.bishop', 'R4.queen', 'R4.block'], example: 'lines' },
        { text: 'The knight moves two squares one way and one square to the side, and jumps over anything in between.', covers: ['R4.knight'], example: 'knight' },
        { text: 'The king moves one square in any direction.', covers: ['R4.king'] },
        { text: 'A pawn moves one square straight forward to an empty square, or two from its starting row if both are empty. It captures one square diagonally forward, and only that way. It never moves backwards.', covers: ['R5.one', 'R5.two', 'R5.take', 'R5.back'], example: 'pawn' },
      ],
    },
    {
      heading: 'Special moves',
      paras: [
        { text: 'Castling: the king moves two squares towards a rook, and that rook jumps to the square the king crossed. Neither piece may have moved before, every square between them must be empty, the king may not be in check, and it may not cross or land on an attacked square.', covers: ['R6.move', 'R6.when'], example: 'castling' },
        { text: 'En passant: if a pawn moves two squares and passes a square that an enemy pawn attacks, that pawn may capture it by moving to the passed square. This is allowed only on the very next move.', covers: ['R7.how', 'R7.now'], example: 'passing' },
        { text: 'Promotion: a pawn that reaches the far row is replaced at once by a queen, rook, bishop or knight of its own side, as its player chooses.', covers: ['R8.new'], example: 'promotion' },
      ],
    },
    { heading: 'Check', paras: [{ text: 'A king is in check when an enemy piece could capture it on the next move. No move may leave or put your own king in check.', covers: ['R13.check', 'R13.safe'], example: 'check' }] },
    {
      heading: 'Draws',
      paras: [
        { text: 'Stalemate: the player to move is not in check but has no legal move. The game is a draw.', covers: ['R10.stale'], example: 'stalemate' },
        { text: 'The game is also a draw when only the kings are left, or the kings and one bishop or knight, or the kings and bishops that all stand on one colour of square.', covers: ['R11.dead'] },
        { text: 'It is a draw when the same position occurs for the fifth time with the same player to move, or after 75 moves by each player with no pawn move and no capture.', covers: ['R12.five', 'R12.quiet'] },
        { text: 'This version leaves out clocks, resigning, draws by agreement, and draws a player has to claim (three repetitions or fifty moves).', covers: ['R12.claim'] },
      ],
    },
  ],
  // A few lines to jog the memory before a game (Alex, 26 Dec): the piece moves are taken as known.
  advanced: [
    {
      heading: 'In short',
      paras: [
        {
          text: 'Standard chess: usual setup, queen on her own colour, usual moves. White first, checkmate wins.',
          covers: ['R2.first', 'R9.mate'],
          terms: {
            'Standard chess': ['R1.players', 'R1.board', 'R2.turns', 'R3.own', 'R3.capture', 'R13.check', 'R13.safe'],
            'usual setup': ['R1.back', 'R1.pawns'],
            'usual moves': ['R4.rook', 'R4.bishop', 'R4.queen', 'R4.block', 'R4.knight', 'R4.king', 'R5.one', 'R5.two', 'R5.take', 'R5.back'],
          },
        },
      ],
    },
    {
      heading: 'Easy to forget',
      paras: [
        { text: 'Castling: king and rook both unmoved, squares between empty, and never out of, through or into check.', covers: [], terms: { Castling: ['R6.move'], 'never out of, through or into check': ['R6.when'] } },
        { text: 'En passant: on the very next move only.', covers: ['R7.now'], terms: { 'En passant': ['R7.how'] } },
        { text: 'Promote to a queen, rook, bishop or knight, your choice.', covers: ['R8.new'] },
        {
          text: 'Draws are automatic: stalemate, too few pieces to mate, the same position a fifth time, or 75 moves each with no pawn move or capture. No claims, agreed draws, resigning or clocks.',
          covers: ['R12.five', 'R12.quiet', 'R12.claim'],
          terms: { stalemate: ['R10.stale'], 'too few pieces to mate': ['R11.dead'] },
        },
      ],
    },
  ],
};
