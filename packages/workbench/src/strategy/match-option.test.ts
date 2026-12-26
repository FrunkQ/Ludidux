import { describe, expect, it } from 'vitest';
import { matchOption } from './model-player.js';

const opts = [
  { id: 'a', words: 'place agent on space-06' },
  { id: 'b', words: 'place agent on space-07' },
  { id: 'c', words: 'R' },
  { id: 'd', words: 'pass' },
];

describe('matchOption', () => {
  it('takes the id, or the option a reply names by its words, and nothing ambiguous', () => {
    expect(matchOption(opts, 'b')?.id).toBe('b');
    expect(matchOption(opts, 'space-06')?.id).toBe('a');
    expect(matchOption(opts, 'R')?.id).toBe('c');
    expect(matchOption(opts, 'd: pass')?.id).toBe('d');
    expect(matchOption(opts, 'place agent')).toBeUndefined();
    expect(matchOption(opts, undefined)).toBeUndefined();
  });
});

import { fieldsOf } from './model-player.js';
describe('fieldsOf', () => {
  it('pulls the choice out of broken JSON', () => {
    expect(fieldsOf('```json\n{"choice": "o2", "why": "gets \\"rogues\\"", "pad": "PLAN: cut off').choice).toBe('o2');
    expect(fieldsOf('{"why": "x", "choice":"o7"').choice).toBe('o7');
  });
});
