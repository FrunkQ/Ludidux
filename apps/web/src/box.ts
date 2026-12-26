// The Designer's Delight Box, laid out: ten colours, the pieces and meeple
// outlines in the chosen colour, and the number and symbol cards.

import { BOX_COLOURS, BOX_PIECES, BOX_SYMBOLS, type BoxColour, type BoxPiece } from '@ludidux/core';
import { ICON, INK, numberCardArt, numberCardName, outlineFile, pieceArt } from '@ludidux/library';
import { figureMaker } from './figure-maker.js';
import { onOwnPieces } from './ui/own-pieces.js';
import { h } from './ui/render.js';

const app = document.getElementById('app')!;
const asked = new URLSearchParams(location.search).get('colour') as BoxColour;
let colour: BoxColour = BOX_COLOURS.includes(asked) ? asked : 'orange';
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function pic(tag: 'li' | 'span', svg: string, ...rest: (Node | string)[]): HTMLElement {
  const e = h(tag);
  e.innerHTML = svg;
  e.append(...rest);
  return e;
}

function save(p: BoxPiece) {
  const url = URL.createObjectURL(new Blob([outlineFile(p)], { type: 'image/svg+xml' }));
  const a = h('a', { href: url, download: `${p}-outline.svg` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function piece(p: BoxPiece): HTMLElement {
  const b = h('button', { 'aria-label': `save the ${p} outline` }, 'Save outline');
  b.onclick = () => save(p);
  return pic('li', pieceArt(p, colour), h('span', {}, cap(p)), b);
}

const card = (props: Record<string, unknown>) => {
  const e = pic('li', numberCardArt(props));
  e.setAttribute('role', 'img');
  e.setAttribute('aria-label', numberCardName(props));
  return e;
};

const maker = figureMaker(() => colour);

function draw() {
  maker.recolour();
  const suit = BOX_COLOURS.indexOf(colour) + 1;
  const swatch = (c: BoxColour) => {
    const b = h('button', { 'aria-pressed': String(c === colour) });
    b.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><rect x="3" y="3" width="94" height="94" rx="18" fill="${INK[c].fill}" stroke="${INK[c].line}" stroke-width="3"/><path d="${ICON[c]}" fill="${INK[c].detail}" fill-rule="evenodd" transform="translate(25 25) scale(.5)"/></svg>`;
    b.append(cap(c));
    b.onclick = () => {
      colour = c;
      draw();
      app.querySelector<HTMLElement>('.box-colours [aria-pressed="true"]')?.focus();
    };
    return h('li', {}, b);
  };
  app.replaceChildren(
    h('p', {}, h('a', { href: '/' }, 'Ludidux')),
    h('h1', {}, 'Designer’s Delight Box'),
    h('p', { class: 'lede' }, 'Cards and pieces to make a new game from and play it the same day. Any rule pack can use them by name, and every player’s pieces come in the colour they picked.'),
    h('h2', {}, 'Ten colours'),
    h('p', {}, 'Pick one to see everything in it. Each colour has its own icon, so no one has to tell them apart by colour alone.'),
    h('ul', { class: 'box-colours' }, ...BOX_COLOURS.map(swatch)),
    h('h2', {}, 'Pieces and meeples'),
    h('p', {}, 'Save an outline as an SVG file, 16 mm square, to cut out or to thicken into a solid piece in a 3D program.'),
    h('ul', { class: 'box-pieces' }, ...BOX_PIECES.map(piece)),
    h('h2', {}, 'Make your own meeple'),
    maker.el,
    h('h2', {}, 'Number cards'),
    h('p', {}, 'Choose how many colours, which values and how many of each.'),
    h('ul', { class: 'box-cards' }, ...Array.from({ length: 21 }, (_, value) => card({ suit, value }))),
    h('h2', {}, 'Symbol cards'),
    h('p', {}, 'In every colour, or with no colour. Each game says what a symbol does.'),
    h('ul', { class: 'box-cards' }, ...BOX_SYMBOLS.map((symbol) => card({ suit, symbol })), card({ suit: 0, symbol: 'star' }), card({ suit: 0, value: 104 })),
    h('h2', {}, 'In a rule pack'),
    h('pre', { class: 'box-code' }, `components: [
  ...standard.numberDeck({ colours: 4, values: [0, 9], copies: 2, symbols: { stop: 2 } }),
  ...standard.pieces('meeple', { seats: 4, perSeat: 5 }),
]`),
  );
}
draw();
onOwnPieces(draw);
