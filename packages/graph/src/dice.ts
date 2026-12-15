// Dice expressions shared by board games and (later) role-playing rules:
// "2d6+1", "4d6k3" (keep highest 3), "d20", "3d6-2", "2d10kl1" (keep lowest 1).

export interface DiceTerm {
  count: number;
  sides: number;
  keep?: { n: number; lowest: boolean };
}
export interface DiceExpr {
  terms: DiceTerm[];
  modifier: number;
  text: string;
}

const TERM = /^(\d*)d(\d+)(?:k(l?)(\d+))?$/;

export function parseDice(text: string): DiceExpr {
  const clean = text.replace(/\s+/g, '').toLowerCase();
  if (!clean) throw new SyntaxError('empty dice expression');
  const parts = clean.match(/[+-]?[^+-]+/g) ?? [];
  const terms: DiceTerm[] = [];
  let modifier = 0;
  for (const raw of parts) {
    const sign = raw.startsWith('-') ? -1 : 1;
    const body = raw.replace(/^[+-]/, '');
    if (/^\d+$/.test(body)) {
      modifier += sign * Number(body);
      continue;
    }
    const m = TERM.exec(body);
    if (!m || sign < 0) throw new SyntaxError(`bad dice term "${raw}" in "${text}"`);
    const count = m[1] ? Number(m[1]) : 1;
    const sides = Number(m[2]);
    if (count < 1 || sides < 1) throw new SyntaxError(`bad dice term "${raw}"`);
    const term: DiceTerm = { count, sides };
    if (m[4]) term.keep = { n: Number(m[4]), lowest: m[3] === 'l' };
    terms.push(term);
  }
  return { terms, modifier, text };
}

/** Roll using a draw function that returns an integer in [0, n). */
export function rollDice(expr: DiceExpr, drawInt: (n: number) => number): { total: number; rolls: number[][] } {
  let total = expr.modifier;
  const rolls: number[][] = [];
  for (const t of expr.terms) {
    const r = Array.from({ length: t.count }, () => drawInt(t.sides) + 1);
    rolls.push(r);
    let kept = r;
    if (t.keep) {
      const sorted = [...r].sort((a, b) => (t.keep!.lowest ? a - b : b - a));
      kept = sorted.slice(0, t.keep.n);
    }
    total += kept.reduce((a, b) => a + b, 0);
  }
  return { total, rolls };
}
