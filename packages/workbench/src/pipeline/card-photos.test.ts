import { describe, expect, it } from 'vitest';
import { cropCalls, cropsPrompt, needsLook, parseCards, readAsBack, type CropInfo } from './card-photos.js';

const crop = (file: string, type: string, check: string[] = []): CropInfo => ({ file, sheet: `${type}/sheet1.jpg`, index: Number(file.replace(/\D/g, '')), type, check });

describe('reading cut cards', () => {
  it('asks for every word as printed, by image number, and for what it could not read', () => {
    const p = cropsPrompt(3, 'intrigue');
    expect(p).toContain('numbered 1 to 3');
    expect(p).toContain('of type "intrigue"');
    expect(p).toContain('exactly as printed');
    expect(p).toContain('Do not fill gaps from memory');
    expect(p).toContain('[score 2 VP]');
    expect(cropsPrompt(1, 'tile', 'KEY TEXT')).toContain('Icon key for this game (count every icon: several of the same icon mean that many): KEY TEXT');
    expect(cropsPrompt(1)).not.toContain('Icon key');
  });
  it('one call holds crops of one type only, a few at a time', () => {
    const calls = cropCalls([crop('a1', 'quest'), crop('a2', 'quest'), crop('b1', 'lord'), crop('a3', 'quest')], 2);
    expect(calls.map((c) => c.map((x) => x.file))).toEqual([['a1', 'a2'], ['a3'], ['b1']]);
  });
  it('reads records by image number, in any order', () => {
    const got = parseCards('```json\n[{"image":2,"name":"B","text":"x","legible":"yes"},{"image":1,"name":"A","text":"y","legible":"no: bottom cut"},{"bad":1}]\n```');
    expect(got.get(1)?.name).toBe('A');
    expect(got.get(2)?.name).toBe('B');
    expect(parseCards('nothing').size).toBe(0);
  });
  it('lists items that need a look: not read, unclear, or a doubtful crop', () => {
    const ok = { name: 'A', type: 'quest', text: 't', legible: 'yes' };
    expect(needsLook(crop('a1', 'quest'), undefined)).toBe('not read');
    expect(needsLook(crop('a1', 'quest'), { ...ok, legible: 'bottom line cut off' })).toBe('bottom line cut off');
    expect(needsLook(crop('a1', 'quest', ['may be two cards']), ok)).toBe('crop: may be two cards');
    expect(needsLook(crop('a1', 'quest'), ok)).toBeNull();
  });
  it('a reply that describes a card back is kept as the back, not a card', () => {
    expect(cropsPrompt(2)).toContain('"name": "BACK"');
    expect(readAsBack({ name: 'BACK' })).toBe(true);
    expect(readAsBack({ name: 'none (card back)' })).toBe(true);
    expect(readAsBack({ name: 'Backstab' })).toBe(false);
  });
});
