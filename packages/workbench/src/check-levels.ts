// Contradiction check for rules written at three levels (packages/library:
// Learn.levels). A cheap model (Jev) reads one level's whole text and is asked,
// for each exact rule, whether the text agrees, contradicts it, or does not say.
// The same question is put with a false version of each rule, which the text must
// NOT agree with: that shows how far the checker's answers can be trusted.
//
//   npx tsx packages/workbench/src/check-levels.ts hearts-trick
//
// Needs OPENROUTER_API_KEY. Each cost is written to the ledger and summed below.
// Writes runs/levels-<game>.json and prints what a person should look at.

import { mkdirSync, writeFileSync } from 'node:fs';
import { library } from '../../library/src/index.js';
import { askJev } from './strategy/model-player.js';

const short = process.argv[2] ?? 'hearts-trick';
const learn = library[`ldx.${short}`]?.learn;
if (!learn?.levels || !learn.points) throw new Error(`${short} has no rule levels`);

const ANSWERS = {
  agrees: 'The text says this, or it follows from what the text says (common card game terms the text uses count).',
  contradicts: 'The text says something that cannot be true together with this statement.',
  silent: 'The text does not say either way.',
};
interface Asked { level: string; id: string; kind: 'true' | 'false'; statement: string; choice?: string; sure: number }

const jobs: (() => Promise<Asked>)[] = [];
for (const [level, sections] of Object.entries(learn.levels)) {
  const text = sections.map((s) => `${s.heading}\n${s.paras.map((p) => p.text).join('\n')}`).join('\n\n');
  for (const pt of learn.points)
    for (const kind of ['true', 'false'] as const) {
      const statement = kind === 'true' ? pt.says : pt.wrong;
      if (!statement) continue;
      jobs.push(async () => {
        const r = await askJev(`levels-${short}`, `Rules of a card game:\n\n${text}`, `Going only by the rules text, how does it stand to this statement? Statement: "${statement}"`, ANSWERS);
        return { level, id: pt.id, kind, statement, choice: r.choice, sure: r.choice ? (r.probabilities[r.choice] ?? 0) : 0 };
      });
    }
}
const out: Asked[] = [];
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < jobs.length) out.push(await jobs[next++]());
}));
out.sort((a, b) => a.level.localeCompare(b.level) || a.id.localeCompare(b.id) || a.kind.localeCompare(b.kind));

mkdirSync('runs', { recursive: true });
writeFileSync(`runs/levels-${short}.json`, JSON.stringify(out, null, 1));
for (const level of Object.keys(learn.levels)) {
  const n = (kind: string, choice: string) => out.filter((a) => a.level === level && a.kind === kind && a.choice === choice).length;
  console.log(`${level}: true rules ${n('true', 'agrees')} agree, ${n('true', 'contradicts')} contradict, ${n('true', 'silent')} silent | false rules ${n('false', 'contradicts')} caught, ${n('false', 'silent')} silent, ${n('false', 'agrees')} MISSED`);
}
console.log('\nTo look at:');
for (const a of out) if (a.kind === 'true' ? a.choice !== 'agrees' : a.choice !== 'contradicts') console.log(`  ${a.level} ${a.id} [${a.kind} statement] ${a.choice} (${a.sure.toFixed(2)}): ${a.statement}`);
