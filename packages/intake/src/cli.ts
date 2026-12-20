// Look inside a big archive without unpacking it, on the person's own machine:
//   npm run intake -- zip <file.zip>      what the zip holds (pictures, lists, folders)
//   npm run intake -- list <file>         how a list file reads (columns guessed)
//   npm run intake -- cut <folder> --out <dir> [--type quest] [--again]
//                                         cut every item out of every scanned sheet
//                                         (type from each sheet's subfolder)
// Prints counts and file names only; nothing is copied anywhere.

import { open } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { listZip, readEntry, type ByteSource } from './zip.js';
import { guessColumns, parseList } from './list.js';
import { isImagePath } from './match.js';
import { cutFolder } from './node.js';

async function fileSource(path: string): Promise<ByteSource & { close(): Promise<void> }> {
  const fh = await open(path, 'r');
  const { size } = await fh.stat();
  return {
    size,
    read: async (offset, length) => { const b = new Uint8Array(length); await fh.read(b, 0, length, offset); return b; },
    close: () => fh.close(),
  };
}

const [cmd, path] = process.argv.slice(2);
if (cmd === 'zip' && path) {
  const src = await fileSource(path);
  const entries = (await listZip(src)).filter((e) => !e.dir);
  const folders = new Map<string, { pictures: number; other: number; bytes: number }>();
  for (const e of entries) {
    const f = e.name.includes('/') ? e.name.slice(0, e.name.lastIndexOf('/')) : '.';
    const r = folders.get(f) ?? { pictures: 0, other: 0, bytes: 0 };
    if (isImagePath(e.name)) r.pictures++; else r.other++;
    r.bytes += e.size;
    folders.set(f, r);
  }
  console.log(`${entries.length} files, ${(entries.reduce((s, e) => s + e.size, 0) / 1e9).toFixed(2)} GB unpacked`);
  for (const [f, r] of [...folders].sort()) console.log(`${String(r.pictures).padStart(6)} pictures ${String(r.other).padStart(4)} other  ${(r.bytes / 1e6).toFixed(0).padStart(6)} MB  ${f}`);
  const lists = entries.filter((e) => /\.(csv|tsv|json|txt|xlsx?)$/i.test(e.name));
  console.log(`\nList-like files (${lists.length}):`);
  for (const e of lists.slice(0, 40)) console.log(`  ${e.name} (${e.size} bytes)`);
  console.log('\nFirst picture names:');
  for (const e of entries.filter((x) => isImagePath(x.name)).slice(0, 15)) console.log(`  ${e.name}`);
  const firstList = lists.find((e) => /\.(csv|tsv|json|txt)$/i.test(e.name) && e.size < 20e6);
  if (firstList) {
    const t = parseList(firstList.name, new TextDecoder().decode(await readEntry(src, firstList)));
    console.log(`\n${firstList.name}: ${t.rows.length} rows; columns ${JSON.stringify(guessColumns(t))}`);
  }
  await src.close();
} else if (cmd === 'list' && path) {
  const t = parseList(path, readFileSync(path, 'utf8'));
  console.log(`${t.rows.length} rows; columns ${JSON.stringify(guessColumns(t))}`);
  console.log(t.rows.slice(0, 3));
} else if (cmd === 'cut' && path) {
  const args = process.argv.slice(4);
  const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const out = flag('--out');
  if (!out) throw new Error('give --out <dir> for the crops');
  const recs = cutFolder(path, out, { type: flag('--type'), again: args.includes('--again'), log: (s) => console.log(s) });
  const check = recs.filter((r) => r.check.length);
  console.log(`\n${recs.length} items in ${out}/crops.json; ${check.length} to check:`);
  for (const r of check) console.log(`  ${r.file}: ${r.check.join('; ')}`);
} else {
  console.log('usage: npm run intake -- zip <file.zip> | list <file> | cut <folder> --out <dir> [--type t] [--again]');
}
