// Card wording, for any game: rules text apart from flavour and copyright, and every symbol as one fixed word.
//
// A card's words reach many places (the record from a scan, the notes on the approved sheet, the model's item
// lines, the judge's questions, the tests). If the same symbol is "purple cube" in one place, "wizard" in another
// and "[1 wizard cube]" in a third, every step has to guess that they are the same thing. So each game has an icon
// key: one fixed token per symbol, with what it looks like and the words people use for it. The reader may write
// only those tokens; anything else becomes [unknown-symbol] for a person to look at; and a lint finds the other words.

export interface IconToken {
  /** The fixed word, written in square brackets wherever the symbol stands, with a count before it: "2 [wizard]". */
  token: string;
  /** What the symbol looks like on the card, for the reader. */
  looks: string;
  /** Other words for it (lower case), all of which become the token. */
  synonyms: string[];
}
export type IconKey = IconToken[];
export const UNKNOWN_SYMBOL = 'unknown-symbol';

/** The reader's instruction for a key. */
export function keyInstruction(key: IconKey): string {
  return `Write every symbol as a count and one of these fixed words in square brackets, and no other words for it: ${key.map((k) => `[${k.token}] = ${k.looks}`).join('; ')}. For example "Take 2 [${key[0]?.token ?? 'x'}]". A symbol that is none of these: [${UNKNOWN_SYMBOL}].`;
}

/**
 * One text in the key's fixed words: each bracketed symbol ("[2 wizard cubes]", "[1 purple cube (wizard)]",
 * "[score 2 VP]") becomes "<count> [token]"; a bracket naming no token becomes [unknown-symbol]. Returns the text and
 * the brackets it could not place.
 */
export function normaliseSymbols(text: string, key: IconKey): { text: string; unknown: string[] } {
  const unknown: string[] = [];
  const out = text.replace(/\[([^\]]+)\]/g, (whole, inner: string) => {
    const lower = inner.toLowerCase();
    if (key.some((k) => k.token === lower) || lower === UNKNOWN_SYMBOL) return whole;
    const hit = key.find((k) => [k.token, ...k.synonyms].some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`).test(lower)));
    if (!hit) { unknown.push(inner); return `[${UNKNOWN_SYMBOL}]`; }
    const n = /(\d+)/.exec(lower)?.[1];
    return n && n !== '1' ? `${n} [${hit.token}]` : n === '1' ? `1 [${hit.token}]` : `[${hit.token}]`;
  });
  // "1 [x]" after a word that already gave the count ("Take 1 1 [x]") is left as the reader wrote it.
  return { text: out.replace(/\b(\d+) \1 \[/g, '$1 ['), unknown };
}

/** Other words for a symbol written as plain text (its own fixed word is fine), for a lint over records, sheets and lines. */
export function symbolLint(text: string, key: IconKey): string[] {
  const plain = text.replace(/\[[^\]]+\]/g, ' ');
  const found: string[] = [];
  for (const k of key) for (const w of k.synonyms) if (w !== k.token && new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`, 'i').test(plain)) found.push(`"${w}" (use [${k.token}])`);
  return found;
}

/**
 * Rules wording apart from flavour and copyright, for records read before the reader returned them apart:
 * quoted lines, a "Flavor:" tail and a trademark/copyright line are taken out of the rules text.
 */
export function splitFlavour(text: string): { rules: string; flavour: string; copyright: string } {
  let rules = text;
  let copyright = '';
  rules = rules.replace(/\s*(?:™|TM|\(TM\))\s*&\s*©.*$/is, (m) => { copyright = m.trim(); return ''; });
  rules = rules.replace(/\s*©\s*\d{4}.*$/is, (m) => { copyright ||= m.trim(); return ''; });
  const flav: string[] = [];
  rules = rules.replace(/\s*(?:Flavou?r(?: text)?|Footer)\s*:\s*(.*)$/is, (_m, f: string) => { flav.push(f.trim()); return ''; });
  rules = rules.replace(/\s*["“]([^"”]{3,})["”]\s*/g, (_m, f: string) => { flav.push(f.trim()); return ' '; });
  return { rules: rules.replace(/\s+/g, ' ').trim(), flavour: flav.join(' ').replace(/^["“]|["”]$/g, '').trim(), copyright };
}
