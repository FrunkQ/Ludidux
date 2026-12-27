// Rule pack ldx.draughts: English draughts (checkers), public-domain rules, in our own
// words in docs/games/draughts.md. Built almost entirely from Kit board module data:
// men step diagonally forwards, kings both ways; captures jump and chain; a capture
// must be taken when one is possible; a man reaching the far row is crowned and his
// move ends there. A player with no legal move on their turn loses.
//
// Encoding choice (not a rule of play): the game ends as a draw after 80 moves in a
// row (40 each) with no capture and no man moved, which is when the 40-move draw may
// be claimed. Draws by agreement or by claim are player choices outside the rules.

import {
  $, R, board, clockwise, definePack, eachSeat, endGame, ge, let_, loop, nextSeat, seats, seq, when,
  type E, type GamePack, type Seat, type Stmt,
} from '@ludidux/kit';

const MAN = 1, KING = 2;

const B = board.define({
  zone: 'board',
  geometry: board.square(8, 8),
  pieces: {
    [MAN]: [{ step: ['fl', 'fr'], capture: 'never', rule: 'R3' }, { jump: ['fl', 'fr'], rule: 'R4' }],
    [KING]: [{ step: 'diag', capture: 'never', rule: 'R6' }, { jump: 'diag', rule: 'R6' }],
  },
  mustCapture: true,
  chain: 'must',
  promote: { kind: MAN, to: [KING], spares: 'kings', retired: 'crowned', endsChain: true, rule: 'R5' },
  captured: 'taken',
  captureRule: 'R4',
  quietResetKinds: [MAN],
  values: { [MAN]: 1, [KING]: 2 },
  // The dark squares of the three rows nearest each player (a1 is dark).
  start: board.fromRows(
    ['.o.o.o.o', 'o.o.o.o.', '.o.o.o.o', '........', '........', 'x.x.x.x.', '.x.x.x.x', 'x.x.x.x.'],
    { x: 'man-1', o: 'man-2' },
  ),
});

const me = $<Seat>('player');
const next = $<Seat>('next');
const flow: Stmt = seq(
  R('R1', B.setup()),
  loop(
    eachSeat(clockwise(), (s) =>
      seq(
        let_('player', s),
        R('R2', B.turn(me)),
        let_('next', nextSeat(me)),
        when(B.stuck(next), B.endWhenStuck(next, me, { stuckLoses: true, winRule: 'R7' }),
          when(ge(B.quiet(), 80), R('R8', endGame(seats())))),
      ),
    ),
    { label: 'game' },
  ),
);

export const draughts: GamePack = definePack({
  id: 'ldx.draughts',
  version: '0.1.0',
  players: { min: 2, max: 2 },
  rules: [
    { id: 'R1', ref: 'Setup (12 men each on the dark squares of the three nearest rows)' },
    { id: 'R2', ref: 'Turn (players alternate, first player starts, one move each)' },
    { id: 'R3', ref: 'Man move (one square diagonally forwards to an empty square)' },
    { id: 'R4', ref: 'Capture (jump an adjacent enemy to the empty square beyond; must capture; must continue)' },
    { id: 'R5', ref: 'Crowning (a man reaching the far row becomes a king; the move ends)' },
    { id: 'R6', ref: 'King move (diagonally forwards or backwards, moving and capturing)' },
    { id: 'R7', ref: 'End (a player who cannot move on their turn loses)' },
    { id: 'R8', ref: 'Encoding choice: draw after 80 moves with no capture and no man moved' },
  ],
  zones: [
    { name: 'box', shape: 'set', visibility: 'public' },
    { name: 'kings', shape: 'set', visibility: 'public' },
    { name: 'crowned', shape: 'set', visibility: 'public' },
    { name: 'board', shape: 'grid', visibility: 'public' },
    { name: 'taken', shape: 'row', visibility: 'public', perSeat: true },
  ],
  components: [1, 2].flatMap((side) => [
    { slot: `man-${side}`, type: 'piece', count: 12, props: { kind: MAN, side }, zone: 'box', look: { std: 'disc' as const, colour: 'owner' as const } },
    { slot: `king-${side}`, type: 'piece', count: 12, props: { kind: KING, side }, zone: 'kings', look: { std: 'disc' as const, colour: 'owner' as const, mark: 'crown' as const } },
  ]),
  vars: B.vars,
  flow,
  evaluate: B.material($<Seat>('seat')) as E<number>,
  hooks: B.hooks,
});
export default draughts;
