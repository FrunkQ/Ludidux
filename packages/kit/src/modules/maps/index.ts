// The maps helpers, used as `maps.` from '@ludidux/kit'. For dungeon crawlers and
// any game built from map tiles that carry their own spaces. Small parts that
// combine; read the ones the game needs:
//   layout.ts   tiles with spaces, stitched into one map at doorways; layout checks
//   sight.ts    line of sight and range
//   moves.ts    figures moving (walls, doors, obstacles, friends and enemies) and
//               a first focus-and-path rule for automatic opponents
//   game.ts     maps.define: vars, script blocks and blocks for a pack
// Turn order that includes monsters and other actors no seat plays: `actors`.
export * from './layout.js';
export * from './sight.js';
export * from './moves.js';
export * from './game.js';
