import { describe, expect, it } from 'vitest';
import { keyInstruction, normaliseSymbols, splitFlavour, symbolLint, type IconKey } from './cardtext.js';
import { cropsPrompt, fixRecord } from './card-photos.js';
import { FakeItemJudge, missingPlaces, validateItems } from './items.js';

const key: IconKey = [
  { token: 'gem', looks: 'blue crystal', synonyms: ['gem', 'blue crystal', 'crystal'] },
  { token: 'card', looks: 'small card', synonyms: ['card', 'small card'] },
  { token: 'vp', looks: 'number in a star', synonyms: ['vp', 'victory point'] },
];

describe('card wording', () => {
  it('every symbol becomes a count and one fixed word; anything else is marked for a person', () => {
    expect(normaliseSymbols('Take [2 blue crystals] and [score 3 VP], then [a dragon].', key)).toEqual({ text: 'Take 2 [gem] and 3 [vp], then [unknown-symbol].', unknown: ['a dragon'] });
    expect(normaliseSymbols('Draw [card] and 1 [gem].', key).text).toBe('Draw [card] and 1 [gem].');
  });
  it('the lint finds other words for a symbol in plain text; the fixed word itself is fine', () => {
    expect(symbolLint('Take a crystal and a card.', key)).toEqual(['"crystal" (use [gem])']);
    expect(symbolLint('Take 2 [gem].', key)).toEqual([]);
  });
  it('flavour and copyright come out of the rules wording', () => {
    expect(splitFlavour('Take 2 [gem]. "Shiny things please the king." TM & © 2012 Somebody 14/50')).toEqual({ rules: 'Take 2 [gem].', flavour: 'Shiny things please the king.', copyright: 'TM & © 2012 Somebody 14/50' });
    expect(splitFlavour('Score 2 [vp]. Flavor: an old tale').flavour).toBe('an old tale');
  });
  it('the reader asks for rules, flavour and copyright apart, and for the key words only', () => {
    const p = cropsPrompt(2, 'card', key);
    expect(p).toContain('"flavour"');
    expect(p).toContain('[gem] = blue crystal');
    expect(keyInstruction(key)).toContain('[unknown-symbol]');
    expect(fixRecord({ text: 'Take [2 crystals]', rewards: '[score 1 VP]' }, key)).toEqual({ rec: { text: 'Take 2 [gem]', rewards: '1 [vp]' }, unknown: [] });
  });
  it('a place the card names but the line never mentions sends the line back, whatever the judge says', async () => {
    expect(missingPlaces('Draw 3 [card] from the deck.', 'You take 3 [card] from the face-up display.')).toEqual(['the deck']);
    expect(missingPlaces('Take 2 [gem] from the supply.', 'You gain 2 [gem].')).toEqual([]);
    const checks = await validateItems([{ slot: 'c1', note: 'Draw 3 [card] from the deck.' }], { c1: 'You take 3 [card] from the face-up display.' }, new FakeItemJudge());
    expect(checks[0].status).toBe('fix');
    expect(checks[0].failed.join(' ')).toContain('the card names the deck');
  });
});
