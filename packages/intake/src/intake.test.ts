import { describe, expect, it } from 'vitest';
import {
  backSvg, bytesSource, checkPack, componentDraft, emptyPack, guessColumns, imageKey, inventory, listZip, matchPictures,
  numbersIn, parseList, readEntry, readPackFile, rowsToItems, suggestSlots, textFaceSvg, writePackFile, writeZip,
  type AssetItem,
} from './index.js';

const enc = (s: string) => new TextEncoder().encode(s);

describe('lists', () => {
  it('reads CSV with quotes, commas and newlines in fields, and guesses columns', () => {
    const t = parseList('cards.csv', 'Number,Name,Cost,Text,Qty\n047,"Thing, Big",10,"Line one\nline two",2\n"048",Other,3,"Say ""hi""",\n');
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]!.Name).toBe('Thing, Big');
    expect(t.rows[0]!.Text).toBe('Line one\nline two');
    expect(t.rows[1]!.Text).toBe('Say "hi"');
    const map = guessColumns(t);
    expect(map).toMatchObject({ number: 'Number', name: 'Name', text: 'Text', count: 'Qty', fields: ['Cost'] });
    const items = rowsToItems(t, map, 'card');
    expect(items[0]).toMatchObject({ id: 'card-47', number: '047', name: 'Thing, Big', count: 2, fields: { Cost: '10' } });
    expect(items[1]).toMatchObject({ id: 'card-48', count: 1 });
  });

  it('reads JSON arrays, nested arrays and objects keyed by id', () => {
    expect(parseList('a.json', '[{"id":"1","name":"A","tags":["x","y"]}]').rows[0]).toEqual({ id: '1', name: 'A', tags: 'x, y' });
    expect(parseList('b.json', '{"meta":{"v":1},"cards":[{"name":"A"},{"name":"B"}]}').rows).toHaveLength(2);
    const keyed = parseList('c.json', '{"001":{"name":"A"},"002":{"name":"B"}}');
    expect(keyed.rows[1]).toEqual({ key: '002', name: 'B' });
  });

  it('reads plain lines, number first', () => {
    const t = parseList('list.txt', '001 First thing\nX12. Promo thing\nNo number here\n');
    expect(t.rows).toEqual([{ number: '001', name: 'First thing' }, { number: 'X12', name: 'Promo thing' }, { name: 'No number here' }]);
  });
});

describe('zip', () => {
  it('writes and reads back a stored zip', async () => {
    const z = writeZip([{ name: 'a.txt', data: enc('hello') }, { name: 'dir/b.json', data: enc('{"x":1}') }]);
    const src = bytesSource(z);
    const entries = await listZip(src);
    expect(entries.map((e) => e.name)).toEqual(['a.txt', 'dir/b.json']);
    expect(new TextDecoder().decode(await readEntry(src, entries[1]!))).toBe('{"x":1}');
  });

  it('reads deflated entries (as made by ordinary zip tools)', async () => {
    const { deflateRawSync, crc32 } = await import('node:zlib');
    const data = enc('compressed '.repeat(100));
    const comp = new Uint8Array(deflateRawSync(data));
    const name = enc('c.txt');
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc32(data), 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc32(data), 16);
    c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(0, 42);
    const cdOff = 30 + name.length + comp.length;
    const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10);
    e.writeUInt32LE(46 + name.length, 12); e.writeUInt32LE(cdOff, 16);
    const z = new Uint8Array(Buffer.concat([h, name, comp, c, name, e]));
    const src = bytesSource(z);
    const [entry] = await listZip(src);
    expect(entry!.method).toBe(8);
    expect(new TextDecoder().decode(await readEntry(src, entry!))).toBe('compressed '.repeat(100));
  });
});

describe('matching pictures', () => {
  const items: AssetItem[] = [
    { id: 'card-1', kind: 'card', count: 1, number: '001', name: 'Alpha' },
    { id: 'card-2', kind: 'card', count: 1, number: '002', name: 'Beta Gamma' },
    { id: 'card-3', kind: 'card', count: 1, name: 'Gamma' },
  ];

  it('finds number tokens in file names', () => {
    expect(numbersIn('TM_047b-front')).toContain('47b');
    expect(numbersIn('card 12')).toEqual(['12']);
  });

  it('matches by number, then by name (longest first), and spots backs', () => {
    const m = matchPictures([{ path: 'scans/002.jpg' }, { path: 'scans/Gamma.png' }, { path: 'scans/back.jpg' }, { path: 'scans/x-001-alpha.jpg' }, { path: 'notes.txt' }], items);
    const by = Object.fromEntries(m.map((x) => [x.path, x]));
    expect(by['scans/002.jpg']).toMatchObject({ itemId: 'card-2', reason: 'number' });
    expect(by['scans/x-001-alpha.jpg']).toMatchObject({ itemId: 'card-1', reason: 'number' });
    expect(by['scans/Gamma.png']).toMatchObject({ itemId: 'card-3', reason: 'name' });
    expect(by['scans/back.jpg']!.back).toBe(true);
    expect(m).toHaveLength(4);
  });

  it('falls back to order only when nothing else matched and counts agree', () => {
    const plain: AssetItem[] = [{ id: 'a', kind: 'tile', count: 1 }, { id: 'b', kind: 'tile', count: 1 }];
    const m = matchPictures([{ path: 'img10.png' }, { path: 'img2.png' }], plain);
    expect(m.map((x) => [x.path, x.itemId, x.reason])).toEqual([['img2.png', 'a', 'order'], ['img10.png', 'b', 'order']]);
  });

  it('suggests rule pack slots by number', () => {
    expect(suggestSlots(items, [{ slot: 'card-2', type: 'card', count: 1 }, { slot: 'x', type: 'card', count: 1, props: { number: 1 } }]))
      .toEqual({ 'card-1': 'x', 'card-2': 'card-2' });
  });
});

describe('faces, inventory and the pack file', () => {
  it('draws a text face and a default back as SVG, escaping text', () => {
    const svg = textFaceSvg({ id: 'c', kind: 'card', count: 1, name: 'A <b> & c', text: 'word '.repeat(80), fields: { cost: '3' } });
    expect(svg).toContain('A &#60;b&#62; &#38; c');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(backSvg({ colour: '#336699', pattern: 'dots', label: 'Deck' })).toContain('Deck');
  });

  it('counts items and draft components without names or text', () => {
    const p = emptyPack('p', 'Test');
    p.items = [
      { id: 'card-1', kind: 'card', group: 'red', count: 2, name: 'Secret name' },
      { id: 'card-2', kind: 'card', group: 'blue', count: 1 },
      { id: 'tile-1', kind: 'tile', count: 5, face: { key: 'img/1', mime: 'image/png', w: 400, h: 400 } },
    ];
    expect(inventory(p).find((l) => l.kind === 'tile')).toMatchObject({ copies: 5, withFace: 1 });
    const draft = componentDraft(p);
    expect(JSON.stringify(draft)).not.toContain('Secret');
    expect(draft.components.map((c) => c.type)).toEqual(['card-2', 'card-1', 'tile']);
  });

  it('round-trips a pack file with its pictures, and checks problems', async () => {
    const png = enc('fake-png-bytes');
    const key = await imageKey(png);
    const p = emptyPack('p', 'Test');
    p.items = [{ id: 'card-1', kind: 'card', count: 1, face: { key, mime: 'image/png' }, back: 'b1' }];
    p.backs = [{ id: 'b1', generated: { colour: '#000', pattern: 'plain' } }];
    const file = await writePackFile(p, async (k) => (k === key ? png : null));
    const back = await readPackFile(file);
    expect(back.pack.items[0]!.face!.key).toBe(key);
    expect(new TextDecoder().decode(back.images.get(key)!.data)).toBe('fake-png-bytes');
    expect(checkPack(back.pack, (k) => back.images.has(k))).toEqual([]);
    p.items.push({ id: 'card-1', kind: 'card', count: 0, back: 'nope' });
    expect(checkPack(p).length).toBe(3);
  });
});
