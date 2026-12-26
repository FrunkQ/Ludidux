// Started by the person's AI app (see README). Talks to it over stdin and stdout,
// so nothing else may print there.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { allPacks } from '../../../packs/local.js';
import { seatServer } from './mcp.js';
import { Seat, type SeatOptions } from './seat.js';

console.log = console.error;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const opt = (name: string, env: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : process.env[env];
};
const file = (path: string | undefined) => {
  if (!path) return undefined;
  if (!existsSync(path)) throw new Error(`no such file: ${path}`);
  return readFileSync(path, 'utf8');
};
const names = file(opt('names', 'LUDIDUX_NAMES'));
const seat = new Seat({
  packs: await allPacks(),
  workbench: opt('workbench', 'LUDIDUX_WORKBENCH'),
  rules: file(opt('rules', 'LUDIDUX_RULES')),
  names: names ? (JSON.parse(names) as SeatOptions['names']) : undefined,
  onFinished: (r) => {
    mkdirSync(resolve(root, 'runs'), { recursive: true });
    appendFileSync(resolve(root, 'runs/seat-games.jsonl'), JSON.stringify(r) + '\n');
  },
});
const transport = new StdioServerTransport();
const server = seatServer(seat);
await server.connect(transport);
// The app closed: leave the table rather than linger.
process.stdin.on('close', () => {
  seat.leave();
  process.exit(0);
});
