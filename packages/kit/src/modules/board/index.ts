// The board helpers, used as `board.` from '@ludidux/kit'. Small parts that combine;
// read the ones the game needs (most board games use two or three):
//   spaces.ts   board shapes, connections, distance and reach     (every board game)
//   pieces.ts   how pieces move and capture, legal moves          (pieces that move)
//   lines.ts    n-in-a-row, groups and liberties                  (reading the board)
//   game.ts     vars, script blocks and turn blocks for a pack    (with pieces.ts)
export * from './spaces.js';
export * from './pieces.js';
export * from './lines.js';
export * from './game.js';
