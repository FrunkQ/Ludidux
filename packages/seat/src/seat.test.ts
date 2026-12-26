import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { Runtime, Session } from '@ludidux/core';
import { packs } from '../../../packs/registry.js';
import { Seat, type PracticeRecord } from './seat.js';

const code = (text: string) => /YOUR DECISION, code ([a-z0-9]{4})/.exec(text)?.[1];

describe('seat connector', () => {
  it('plays a whole practice game and records one that replays to the same result', async () => {
    const done: PracticeRecord[] = [];
    const seat = new Seat({ packs, waitMs: 20_000, onFinished: (r) => done.push(r) });
    let text = await seat.practice({ game: 'hundred-four', seats: 3, opponents: 'random', name: 'Claude', model: 'test-model' });
    let calls = 0;
    while (!text.includes('GAME OVER')) {
      expect(code(text)).toBeTruthy();
      text = await seat.play({ move: 1, code: code(text)! });
      if (++calls > 500) throw new Error('never ended');
    }
    expect(done).toHaveLength(1);
    const [r] = done;
    expect(r.players[r.seat]).toBe('Claude (AI)');
    expect(r.modelAsReported).toBe('test-model');
    expect(Session.load(new Runtime(packs['hundred-four']), r.file).state.result).toEqual(r.result);
    await expect(seat.play({ move: 1, code: 'aaaa' })).rejects.toThrow('game is over');
    seat.leave();
  });

  it('refuses a wrong number or a code from another decision, and keeps its place', async () => {
    const seat = new Seat({ packs, waitMs: 20_000 });
    const text = await seat.practice({ game: 'hundred-four', seats: 3, opponents: 'random' });
    await expect(seat.play({ move: 999, code: code(text)! })).rejects.toThrow('no choice 999');
    await expect(seat.play({ move: 1, code: 'zzzz' })).rejects.toThrow('different decision');
    expect(code(await seat.turn())).toBe(code(text));
    seat.leave();
    await expect(seat.play({ move: 1, code: 'zzzz' })).rejects.toThrow('Not at a table');
  });

  it('answers an AI app over stdin and stdout, started from another folder', async () => {
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [resolve(import.meta.dirname, '../../../tools/seat.mjs')], cwd: '/', stderr: 'ignore' }));
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
      return { bad: !!r.isError, text: r.content[0].text };
    };
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(['join_table', 'leave_table', 'list_games', 'play', 'rules', 'start_practice', 'wait_for_turn']);
    expect((await call('list_games')).text).toContain('hundred-four');
    const first = await call('start_practice', { game: 'hundred-four', seats: 3, opponents: 'random' });
    expect((await call('rules')).text.length).toBeGreaterThan(200);
    expect((await call('play', { move: 1, code: code(first.text)! })).text).toContain('Played:');
    expect((await call('play', { move: 1, code: 'zzzz' })).bad).toBe(true);
    await client.close();
  });
});
