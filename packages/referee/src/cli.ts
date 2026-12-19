// ludidux referee: run playouts for one or more packs and player counts.
//   npm run referee -- --pack eight-ranks (or a private local-* pack on this machine) --games 1000 [--seats 2,3,4] [--bots random|greedy] [--campaign 3] [--json reports/x.json]
// --campaign n chains n games of a legacy pack (each starts from what the earlier ones recorded); legacy packs chain 3 by default.
// Exits with code 1 if any game breaks an invariant.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { allPacks } from '../../../packs/local.js';
import { formatReport } from './format.js';
import { simulate, type SimReport } from './simulate.js';
import type { BotKind } from './bots.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

// Registered packs, plus private packs/local-* ones on this machine.
const packs = await allPacks();
const names = (arg('pack') ?? Object.keys(packs).join(',')).split(',');
const games = Number(arg('games') ?? 1000);
const bots = (arg('bots') ?? 'random') as BotKind;
const reports: SimReport[] = [];
let failed = false;

for (const name of names) {
  const pack = packs[name];
  if (!pack) {
    console.error(`unknown pack "${name}"; known: ${Object.keys(packs).join(', ')}`);
    process.exit(2);
  }
  const counts = arg('seats')
    ? arg('seats')!.split(',').map(Number)
    : Array.from({ length: pack.players.max - pack.players.min + 1 }, (_, i) => pack.players.min + i);
  for (const seats of counts) {
    const r = simulate(pack, { seats, games, bots, secrecyEvery: Number(arg('secrecy-every') ?? 1), sealedEvery: arg('sealed-every') === undefined ? undefined : Number(arg('sealed-every')), campaign: arg('campaign') === undefined ? undefined : Number(arg('campaign')) });
    reports.push(r);
    console.log(formatReport(r));
    if (r.failures) failed = true;
  }
}
const out = arg('json');
if (out) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(reports, null, 2));
}
process.exit(failed ? 1 : 0);
