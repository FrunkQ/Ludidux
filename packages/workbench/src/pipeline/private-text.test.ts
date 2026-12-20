import { describe, expect, it } from 'vitest';
import { isPrivate, nameWords, privateText } from './private-text.js';

describe('publishing runs on a private game', () => {
  it('only local-* games are private', () => {
    expect(isPrivate('local-x')).toBe(true);
    expect(isPrivate('gin-rummy')).toBe(false);
    expect(isPrivate(undefined)).toBe(false);
  });
  it('keeps numbers and identifiers, hides free text and private names', () => {
    const run = { id: 'local-x-sonnet-1', tier: 'sonnet-1', cost: 1.5, ok: true, question: 'May you buy the Golden Fish twice?', gate: 'referee', note: 'Fish', list: ['R4', 'two words'] };
    expect(privateText(run, ['Fish'])).toEqual({ id: 'local-x-sonnet-1', tier: 'sonnet-1', cost: 1.5, ok: true, question: '(private game)', gate: 'referee', note: '(private game)', list: ['R4', '(private game)'] });
  });
  it('a distinctive word of a name hides an identifier that holds it, plain game words do not', () => {
    expect(nameWords('Golden Harbour Quest 2')).toEqual(['golden', 'harbour']);
    const names = ['Golden Harbour Quest 2', ...nameWords('Golden Harbour Quest 2')];
    expect(privateText(['not-harbour', 'quest-12', 'any-own'], names)).toEqual(['(private game)', 'quest-12', 'any-own']);
  });
});
