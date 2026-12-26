import { describe, expect, it } from 'vitest';
import { BOX_COLOURS, BOX_PIECES, BOX_SYMBOLS } from '@ludidux/core';
import { OUTLINE, outlineFile, ownShape, OWN_PIECES, setOwnShape, shapeArt, validShape, colourHex, colourOf, faceSvg, ICON, inPlayersColours, library, numberCardArt, pieceArt, seatColours, sideTitle } from '../index.js';

const chess = library['ldx.chess'].sides!;

describe('Designer\'s Delight Box', () => {
  it('draws every piece in every colour, and every card', () => {
    for (const c of BOX_COLOURS) for (const p of BOX_PIECES) expect(pieceArt(p, c)).toContain(colourHex(c));
    for (const symbol of BOX_SYMBOLS) expect(numberCardArt({ suit: 0, symbol })).toMatch(/^<svg/);
    expect(numberCardArt({ suit: 10, value: 20 })).toContain('>20<');
    expect(new Set(Object.values(ICON)).size).toBe(10);
  });
  it('only draws known values, whatever the props say', () => {
    expect(numberCardArt({ suit: '"><script>', value: '<b>', symbol: '<i>' })).not.toMatch(/script|<b>|<i>/);
    expect(numberCardArt({ symbol: 'constructor' })).not.toMatch(/native code/);
  });
  it('reads a colour from another device as one of the ten', () => {
    for (const c of BOX_COLOURS) expect(colourOf(colourHex(c))).toBe(c);
    expect(colourOf('#e07a20')).toBe('orange'); // from before the ten
    expect(colourOf('red;}</style>')).toBeUndefined();
  });
  it('gives every seat a different colour', () => {
    const o = colourHex('orange');
    expect(seatColours(['s1', 's2'], {}, chess.colours)).toEqual({ s1: 'white', s2: 'black' });
    expect(seatColours(['s1', 's2'], { s1: o }, chess.colours)).toEqual({ s1: 'orange', s2: 'black' });
    expect(seatColours(['s1', 's2'], { s1: o, s2: o }, chess.colours)).toEqual({ s1: 'orange', s2: 'black' });
    expect(seatColours(['s1', 's2'], { s2: colourHex('white') }, chess.colours)).toEqual({ s1: 'black', s2: 'white' });
    const ten = Array.from({ length: 10 }, (_, i) => `s${i + 1}`);
    expect(new Set(Object.values(seatColours(ten, { s4: o, s9: o }))).size).toBe(10);
  });
  it('words the rules in the players\' colours', () => {
    const say = (t: string) => inPlayersColours(t, chess, ['orange', 'black']);
    expect(say('White goes first. Then White waits for Black.')).toBe('Orange (as White) goes first. Then Orange waits for Black.');
    expect(say('White’s back row')).toBe('Orange’s (as White) back row');
    expect(say('One has the white pieces and the other has the black pieces.')).toBe('One has the orange pieces and the other has the black pieces.');
    expect(say('on a white square')).toBe('on a white square');
    expect(inPlayersColours('White then Black', chess, ['black', 'white'])).toBe('Black (as White) then White (as Black)');
    expect(inPlayersColours('White goes first.', chess, ['white', 'black'])).toBe('White goes first.');
    expect(sideTitle(chess, 0, 'orange')).toBe('Orange (as White)');
  });
  it('draws chess in a player\'s colour, and as before in white and black', () => {
    expect(faceSvg('ldx.chess', { kind: 6, side: 1 }, 'orange')).toContain(colourHex('orange'));
    expect(faceSvg('ldx.chess', { kind: 6, side: 1 }, 'white')).toBe(faceSvg('ldx.chess', { kind: 6, side: 1 }));
  });
  it('draws a person\'s own shape for a piece, and only ever path letters and numbers', () => {
    const mine = { d: 'M10 94 L50 8 L90 94 Z', icon: [50, 70, 20] as [number, number, number] };
    const ours = pieceArt('meeple', 'red');
    setOwnShape('meeple', mine);
    expect(pieceArt('meeple', 'red')).toContain(mine.d);
    expect(pieceArt('meeple', 'red')).toBe(shapeArt(mine, 'red'));
    expect(outlineFile('meeple')).toContain(mine.d);
    setOwnShape('meeple', { ...mine, d: 'M0 0"/><script>Z' });
    expect(ownShape('meeple')).toBeUndefined();
    expect(pieceArt('meeple', 'red')).toBe(ours);
    setOwnShape('cube', mine);
    expect(ownShape('cube')).toBeUndefined();
    expect(OWN_PIECES).toContain('meeple');
    for (const p of OWN_PIECES) expect(validShape(OUTLINE[p]), p).toBe(true);
  });
});
