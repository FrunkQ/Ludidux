// Learn to play chess: rules in plain words, small lessons, and strategy in
// three layers (long-term plan, medium-term goals, each turn). Written by us
// from general knowledge of a public domain game; no text is copied from any book
// or site. Lesson positions use the art keys from art.ts.

import type { Learn, Placed } from '../types.js';
import { chessExamples } from './examples.js';
import { chessLevels, chessPoints } from './levels.js';

const W = (kind: string, sq: string): Placed => [`library/chess/${kind}-1.svg`, sq];
const B = (kind: string, sq: string): Placed => [`library/chess/${kind}-2.svg`, sq];

export const chessLearn: Learn = {
  points: chessPoints,
  levels: chessLevels,
  examples: chessExamples,
  quick:
    'Two players, White and Black, each start with sixteen pieces on an eight by eight board. White moves first, then turns alternate, one move each. ' +
    'You win by checkmate: the other king is attacked and no move can save it. Pieces are captured by moving onto them. ' +
    'A game can also be drawn, for example when the side to move has no legal move but is not in check (stalemate).',
  rules: [
    {
      heading: 'Setup',
      lines: [
        'The board sits so each player has a light square in the right-hand corner nearest them.',
        'Back row, from left to right for White: rook, knight, bishop, queen, king, bishop, knight, rook. The queen starts on her own colour.',
        'Eight pawns stand on the row in front. Black mirrors White across the board.',
      ],
    },
    {
      heading: 'How pieces move',
      lines: [
        'King: one square in any direction.',
        'Queen: any distance in a straight line along a row, a column or a diagonal.',
        'Rook: any distance along a row or a column.',
        'Bishop: any distance along a diagonal, so it always stays on one colour.',
        'Knight: an L shape, two squares one way and one square to the side. It is the only piece that jumps over others.',
        'Pawn: one square straight forward, or two from its starting square if both squares are empty. It captures one square diagonally forward, never straight.',
        'No piece except the knight may pass through another piece. You capture by moving onto a square held by an enemy piece, which leaves the board.',
      ],
    },
    {
      heading: 'Check and checkmate',
      lines: [
        'A king that is attacked is in check. You may never make a move that leaves your own king in check.',
        'In check you must get out of it: move the king, capture the attacker, or put a piece in between.',
        'If there is no way out, that is checkmate and the game is over.',
      ],
    },
    {
      heading: 'Special moves',
      lines: [
        'Castling: once per game the king moves two squares toward a rook, and that rook jumps to the square the king passed over. Allowed only if neither piece has moved, the squares between are empty, and the king is not in check, does not pass through an attacked square and does not land in check.',
        'Promotion: a pawn that reaches the far row becomes a queen, rook, bishop or knight of its own side, its owner\'s choice. Most players pick a queen.',
        'En passant: if a pawn moves two squares and lands beside an enemy pawn, that enemy pawn may capture it as if it had moved one, but only on the very next move.',
      ],
    },
    {
      heading: 'Draws',
      lines: [
        'Stalemate: the side to move has no legal move and is not in check.',
        'Neither side has enough pieces left to checkmate (for example king against king).',
        'The same position comes up three times with the same player to move.',
        'Fifty moves by each side pass with no capture and no pawn move.',
        'The players agree to a draw.',
      ],
    },
  ],
  lessons: [
    {
      title: 'The knight jumps',
      idea: 'Eight squares from the middle, and nothing can block it.',
      position: [W('knight', 'd4'), W('pawn', 'd5'), W('pawn', 'e4'), B('pawn', 'c6')],
      marks: ['c6', 'e6', 'b5', 'f5', 'b3', 'f3', 'c2', 'e2'],
      text: 'The knight on d4 can reach the eight lit squares even though pawns stand right next to it. It can take the black pawn on c6. A knight in the middle of the board reaches far more squares than one in a corner, which is why players bring knights toward the centre early.',
    },
    {
      title: 'Bishops and rooks need open lines',
      idea: 'A long-range piece is only as strong as the open lines it sees.',
      position: [W('rook', 'a1'), W('knight', 'b1'), W('bishop', 'c1'), W('pawn', 'a2'), W('pawn', 'b2'), W('pawn', 'd2'), W('king', 'e1')],
      marks: [],
      text: 'At the start these pieces are boxed in by their own pieces: the rook on a1 and the bishop on c1 have no move at all. Moving the d-pawn opens a diagonal for it. Most of the opening is about opening lines for your pieces while keeping your king safe.',
    },
    {
      title: 'Pawns capture sideways',
      idea: 'Forward to move, diagonally to capture.',
      position: [W('pawn', 'e4'), B('pawn', 'e5'), B('knight', 'd5'), B('bishop', 'f5')],
      marks: ['d5', 'f5'],
      text: 'The white pawn on e4 is blocked by the pawn in front of it and cannot move forward, but it can capture on d5 or f5. Here it attacks two pieces at once, a fork, and will win one of them.',
    },
    {
      title: 'Castling',
      idea: 'Tuck the king away and bring a rook toward the middle in one move.',
      position: [W('king', 'e1'), W('rook', 'h1'), W('pawn', 'f2'), W('pawn', 'g2'), W('pawn', 'h2')],
      marks: ['g1', 'f1'],
      text: 'With the squares between empty and nothing attacked, White may castle: the king goes to g1 and the rook to f1. The king ends behind a wall of pawns and the rook is ready to join the game.',
    },
    {
      title: 'Check and the three answers',
      idea: 'Move away, capture the attacker, or block.',
      position: [W('king', 'e1'), W('queen', 'd1'), W('bishop', 'f1'), B('queen', 'e4'), W('pawn', 'd2'), W('pawn', 'f2')],
      marks: ['e4', 'e2'],
      text: 'The black queen on e4 gives check down the e-file. The king has no safe square (e2 is still on the queen\'s line) and nothing can capture her, so White must block on e2, with the bishop or the queen. If nothing could block either, it would be checkmate.',
    },
    {
      title: 'Back-row checkmate',
      idea: 'A king shut in by its own pawns can be mated by one rook.',
      position: [B('king', 'g8'), B('pawn', 'f7'), B('pawn', 'g7'), B('pawn', 'h7'), W('rook', 'e1'), W('king', 'g1')],
      marks: ['e8'],
      text: 'Rook to e8 is checkmate: the king is attacked along the back row and its own pawns stop it stepping forward. Leaving your king one square of breathing room (a pawn moved early on) prevents this.',
    },
    {
      title: 'Stalemate is a draw',
      idea: 'When winning, leave the other king a move.',
      position: [B('king', 'h8'), W('queen', 'g6'), W('king', 'f7')],
      marks: [],
      text: 'Black to move. The king is not in check but every square it could go to is attacked, and Black has no other piece. That is stalemate, and the game is a draw, even though White is far ahead. Careless queen moves near a lone king often throw away wins this way.',
    },
  ],
  strategy: {
    source: 'Our own general write-up of well-known chess ideas, for beginners. Not taken from any book or site.',
    longTerm: [
      'Count material as a rough guide: pawn 1, knight and bishop 3 each, rook 5, queen 9. Winning material safely and trading down into a won ending is the most common route to victory.',
      'Know what kind of position you want. With more material, trade pieces (not pawns) toward an ending. With less, keep pieces on and look for attacks on the king.',
      'Pawn structure lasts all game: pawns cannot move back, so every pawn move is a permanent choice. Plan around weak squares and pawns that can no longer be guarded by other pawns.',
      'A passed pawn (no enemy pawn can stop it) grows stronger as pieces come off. In the ending it is often the winning plan in itself.',
    ],
    mediumTerm: [
      'Opening goals for the first ten moves or so: put pawns and pieces on the centre squares, bring knights and bishops out, castle, connect the rooks. Move each piece once before moving one twice.',
      'Middle game: find the side of the board where you are stronger and play there. Put rooks on open files, knights on squares enemy pawns cannot chase them from.',
      'Improve your worst piece. If one piece does nothing, find it a better square before starting anything new.',
      'Ending: bring the king into the game. In the ending the king is a strong fighting piece, not something to hide.',
    ],
    eachTurn: [
      'Ask what the other player\'s last move threatens: what does it attack now, and what did it stop guarding?',
      'Look at every check, capture and threat for both sides before choosing a quiet move.',
      'Before you let go of a piece, check that it is not left undefended where it can be taken for free.',
      'Look for forks (one piece attacking two), pins (a piece that cannot move without exposing something bigger behind it) and pieces with no defender.',
    ],
    mistakes: [
      'Bringing the queen out early, where it gets chased about while the other side develops.',
      'Moving the same piece many times in the opening, or grabbing pawns while the king is still in the middle.',
      'Leaving pieces undefended (the most common way games are lost at every level below expert).',
      'Stalemating a lone king when a win was easy.',
      'Moving the pawns in front of the castled king without a reason, which opens lines to it.',
    ],
  },
};
