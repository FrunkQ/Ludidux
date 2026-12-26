// Starts the seat connector from any folder: node <Ludidux folder>/tools/seat.mjs
// (AI apps start it themselves, from wherever they happen to run). See packages/seat/README.md.
import { register } from 'tsx/esm/api';

register();
await import('../packages/seat/src/main.ts');
