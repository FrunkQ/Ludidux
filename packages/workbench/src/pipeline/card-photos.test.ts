import { describe, expect, it } from 'vitest';
import { mergeCards, parseCards, PHOTO_PROMPT } from './card-photos.js';

describe('reading card photos', () => {
  it('asks for every word as printed and says what it could not read', () => {
    expect(PHOTO_PROMPT).toContain('exactly as printed');
    expect(PHOTO_PROMPT).toContain('Do not fill gaps from memory');
  });
  it('reads the records in a reply', () => {
    const r = parseCards('```json\n[{"name":"A","type":"card","text":"Take 2.","legible":"yes"},{"bad":1}]\n```');
    expect(r).toEqual([{ name: 'A', type: 'card', text: 'Take 2.', legible: 'yes' }]);
    expect(parseCards('nothing')).toEqual([]);
  });
  it('one record per item: a clean reading replaces an unclear one, not the other way round', () => {
    const unclear = { name: 'A', type: 'card', text: 'Take ?', legible: 'bottom line cut off', photo: '1.jpg' };
    const clean = { name: 'A', type: 'card', text: 'Take 2.', legible: 'yes', photo: '2.jpg' };
    expect(mergeCards([unclear, clean])).toEqual([clean]);
    expect(mergeCards([clean, unclear])).toEqual([clean]);
    expect(mergeCards([clean, { ...clean, name: 'B' }])).toHaveLength(2);
  });
});
