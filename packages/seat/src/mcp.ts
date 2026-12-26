// The seat as tools for an AI app (Model Context Protocol). The person adds this
// to their own Claude, Codex or Antigravity app; the app runs it and decides when
// to call it. Ludidux holds no sign-in, sees no account and calls no model here.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Seat } from './seat.js';

const HOW = `Play one seat of a board game in Ludidux, like any other player at the table.
Start with join_table (a table open in this computer's browser) or start_practice (a game against built-in players), then read rules once.
Each turn: read the position, then call play with the number of your choice and the code shown. play waits for your next turn and shows it, so one call per move is enough. Keep playing until it says GAME OVER, unless the person asks you to stop.
You only know what the tools show you. Do not look for the game's files, code or seed on this computer: that would be reading the other players' cards. If the rules do not settle something, say so.
Keep a short notepad (your plan, a backup plan, what the others seem to be after) by passing notes with play.`;

export function seatServer(seat: Seat): McpServer {
  const server = new McpServer({ name: 'ludidux-seat', version: '0.1.0' }, { instructions: HOW });
  const answer = async (f: () => string | Promise<string>) => {
    try {
      return { content: [{ type: 'text' as const, text: await f() }] };
    } catch (e) {
      return { isError: true, content: [{ type: 'text' as const, text: (e as Error).message }] };
    }
  };
  const looks = { readOnlyHint: true, openWorldHint: false };
  const acts = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
  const name = z.string().max(40).optional().describe('What to call you at the table, e.g. "Claude"');

  server.registerTool('join_table', { title: 'Join a table', description: 'Take a free seat at a Ludidux table open in this computer’s browser. Give the room code only if more than one table is open.', inputSchema: { room: z.string().max(80).optional().describe('Room code shown on the table page'), name }, annotations: acts }, (a) => answer(() => seat.join(a)));
  server.registerTool('list_games', { title: 'List games', description: 'The games you can start a practice game of, with how many can play.', annotations: looks }, () => answer(() => seat.games()));
  server.registerTool(
    'start_practice',
    {
      title: 'Start a practice game',
      description: 'Start a new game against built-in players (no page needed). Leaves any game you are in.',
      inputSchema: {
        game: z.string().describe('A name from list_games'),
        seats: z.number().int().min(1).max(12).optional().describe('Players in all, you included'),
        opponents: z.string().optional().describe('greedy (one step ahead, the default), random, greedy-careful, rollout (stronger, slow)'),
        name,
        model: z.string().max(80).optional().describe('Your exact model name and version if you know it, for the results file. Leave it out if you are not sure.'),
      },
      annotations: acts,
    },
    (a) => answer(() => seat.practice(a)),
  );
  server.registerTool('rules', { title: 'Read the rules', description: 'The rules of the game you are playing. Read them once at the start.', annotations: looks }, () => answer(() => seat.rules()));
  server.registerTool('wait_for_turn', { title: 'Look, or wait for my turn', description: 'Shows the table as your seat sees it and your numbered choices, waiting up to 45 seconds if it is not your turn yet.', annotations: looks }, () => answer(() => seat.turn()));
  server.registerTool(
    'play',
    {
      title: 'Play a move',
      description: 'Play one of your numbered choices, then wait for your next turn and show it.',
      inputSchema: { move: z.number().int().min(1).describe('The number of your choice'), code: z.string().describe('The code shown with this decision'), notes: z.string().max(4000).optional().describe('Your notepad, rewritten in full (under 120 words). Leave out to keep it as it is.') },
      annotations: acts,
    },
    (a) => answer(() => seat.play(a)),
  );
  server.registerTool('leave_table', { title: 'Leave the game', description: 'Leave the game you are in. At a table, the person can then free the seat.', annotations: acts }, () => answer(() => seat.leave()));
  return server;
}
