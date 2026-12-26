// Animated examples for chess. Every position is reached by real moves from the
// start, played by the engine, and every "can move here" list is checked by it.
// Moves are the rule pack's own answers: from-square then to-square ("g1f3").

import type { Example } from '../types.js';

/** Moves alternate, White first. */
const line = (moves: string): [string, string][] => moves.split(' ').filter(Boolean).map((m, i) => [i % 2 ? 's2' : 's1', m]);

const base = { viewer: 's1', names: { s1: 'You', s2: 'Ben' }, setup: {}, spill: 'box', hide: ['box', 'spares', 'promoted'] };

export const chessExamples: Example[] = [
  {
    ...base,
    id: 'lines',
    title: 'Rooks, bishops and the queen',
    covers: ['R4.rook', 'R4.bishop', 'R4.queen', 'R4.block'],
    steps: [
      { say: 'At the start your rook in the corner cannot move at all. Your own pieces are in its way, and it cannot jump.', can: [], canFrom: 'a1' },
      { say: 'You move a pawn, and Ben answers. That opens two diagonal lines for you.', play: [['s1', 'e2e4'], ['s2', 'e7e5']] },
      { say: 'Your bishop can now slide along its diagonal, as far as you like.', can: ['f1e2', 'f1d3', 'f1c4', 'f1b5', 'f1a6'], canFrom: 'f1' },
      { say: 'Your queen can slide out along the other one.', can: ['d1e2', 'd1f3', 'd1g4', 'd1h5'], canFrom: 'd1' },
      { say: 'You bring the bishop out. Next time it can go from there.', play: [['s1', 'f1c4']], squares: ['c4'] },
    ],
  },
  {
    ...base,
    id: 'knight',
    title: 'The knight jumps',
    covers: ['R4.knight', 'R3.capture'],
    steps: [
      { say: 'Your knight is shut in behind the pawns. That does not matter, because it jumps.', can: ['g1f3', 'g1h3'], canFrom: 'g1' },
      { say: 'It lands two squares forward and one to the side. Ben moves a pawn.', play: [['s1', 'g1f3'], ['s2', 'e7e5']] },
      { say: 'Now it can reach five squares. One of them has Ben’s pawn on it.', can: ['f3e5', 'f3d4', 'f3g5', 'f3h4', 'f3g1'], canFrom: 'f3' },
      { say: 'You move onto that square and capture the pawn.', play: [['s1', 'f3e5']], squares: ['e5'] },
    ],
  },
  {
    ...base,
    id: 'pawn',
    title: 'Pawns move forward and capture sideways',
    covers: ['R5.one', 'R5.two', 'R5.take'],
    steps: [
      { say: 'This pawn has not moved yet, so it may go one square or two.', can: ['e2e3', 'e2e4'], canFrom: 'e2' },
      { say: 'You go two. Ben does the same with the pawn next door.', play: [['s1', 'e2e4'], ['s2', 'd7d5']] },
      { say: 'Your pawn may step forward one square, or capture Ben’s pawn diagonally.', can: ['e4e5', 'e4d5'], canFrom: 'e4' },
      { say: 'You capture it.', play: [['s1', 'e4d5']], squares: ['d5'] },
    ],
  },
  {
    ...base,
    id: 'check',
    title: 'Getting out of check',
    covers: ['R13.check', 'R13.safe'],
    before: line('e2e4 e7e5 f2f4'),
    steps: [
      { say: 'Ben brings the queen out. She attacks your king along the diagonal, so you are in check.', play: [['s2', 'd8h4']], squares: ['h4', 'e1'] },
      { say: 'You must deal with it now. Out of all your moves, only two are allowed: step away with the king, or block with a pawn. Nothing can capture the queen.', can: ['e1e2', 'g2g3'] },
      { say: 'You block with the pawn. Your king is safe, and now the pawn attacks the queen.', play: [['s1', 'g2g3']], squares: ['g3'] },
      { say: 'Ben moves her out of danger.', play: [['s2', 'h4e7']] },
    ],
  },
  {
    ...base,
    id: 'mate',
    title: 'Checkmate',
    covers: ['R9.mate'],
    before: line('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6'),
    steps: [
      { say: 'Your queen and your bishop both point at the same pawn, right next to Ben’s king.', squares: ['h5', 'c4', 'f7'] },
      { say: 'Your queen captures it. Check!', play: [['s1', 'h5f7']], squares: ['f7', 'e8'] },
      { say: 'The king cannot capture the queen, because your bishop guards her. He has nowhere safe to go, and nothing else can capture her or get in between. That is checkmate, and you win.', squares: ['c4', 'f7', 'e8'] },
    ],
  },
  {
    ...base,
    id: 'promotion',
    title: 'A pawn becomes a queen',
    covers: ['R8.new'],
    before: line('h2h4 g7g5 h4g5 f8g7 g5g6 a7a6 g6h7 a6a5'),
    steps: [
      { say: 'Your pawn is one step from the far row. A rook blocks the way straight ahead, but it can capture the knight.', can: ['h7g8q', 'h7g8r', 'h7g8b', 'h7g8n'], canFrom: 'h7' },
      { say: 'It captures, reaches the far row, and turns into a queen at once. You could have chosen a rook, bishop or knight instead.', play: [['s1', 'h7g8q']], squares: ['g8'] },
    ],
  },
  {
    ...base,
    id: 'castling',
    title: 'Castling',
    covers: ['R6.move', 'R6.when'],
    before: line('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5'),
    steps: [
      { say: 'The squares between your king and this rook are empty, and neither of them has moved.', squares: ['e1', 'h1'] },
      { say: 'So besides his normal steps, your king may move two squares towards the rook.', can: ['e1e2', 'e1f1', 'e1g1'], canFrom: 'e1' },
      { say: 'You castle. The king goes two squares, and the rook jumps to the square he crossed.', play: [['s1', 'e1g1']], squares: ['g1', 'f1'] },
    ],
  },
  {
    ...base,
    id: 'passing',
    title: 'En passant',
    covers: ['R7.how', 'R7.now'],
    before: line('e2e4 a7a6 e4e5'),
    steps: [
      { say: 'Ben moves a pawn two squares, and it lands right beside yours.', play: [['s2', 'd7d5']], squares: ['d5', 'e5'] },
      { say: 'It skipped a square that your pawn attacks. So, for this one move only, you may capture it there.', can: ['e5e6', 'e5d6'], canFrom: 'e5' },
      { say: 'Your pawn moves to the skipped square, and Ben’s pawn comes off the board.', play: [['s1', 'e5d6']], squares: ['d6'] },
    ],
  },
  {
    ...base,
    id: 'stalemate',
    title: 'Stalemate',
    covers: ['R10.stale'],
    before: line('e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6'),
    steps: [
      { say: 'You are far ahead. You have captured six pieces and Ben has captured none.', squares: ['c8', 'g6'] },
      { say: 'You bring the queen closer to Ben’s king.', play: [['s1', 'c8e6']], squares: ['e6'] },
      { say: 'Too close! Ben’s king is not in check, but Ben has no legal move with any piece. That is stalemate, and the game is a draw.', squares: ['g6'] },
    ],
  },
];
