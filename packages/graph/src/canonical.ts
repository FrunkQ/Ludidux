// Canonical encoding (after SSE4 ADR 0003): one byte-exact text form for any
// JSON value, so state and view hashes match on every device.
// Rules: object keys sorted by code unit, no whitespace, integers only
// (game state is integers by design), no undefined, no NaN or Infinity.

import { sha256Hex } from './sha256.js';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export class CanonicalError extends Error {}

export function canonical(value: unknown, path = '$'): string {
  return enc(value, { up: null, key: path });
}

// The path is only spelled out for an error message, so building it costs nothing on the hot path.
interface At { up: At | null; key: string | number }
const spell = (at: At): string => (at.up ? spell(at.up) + (typeof at.key === 'number' ? `[${at.key}]` : `.${at.key}`) : String(at.key));

function enc(value: unknown, at: At): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value)) {
        throw new CanonicalError(`${spell(at)}: only safe integers are allowed in canonical data, got ${value}`);
      }
      return Object.is(value, -0) ? '0' : String(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) {
        let out = '[';
        for (let i = 0; i < value.length; i++) out += (i ? ',' : '') + enc(value[i], { up: at, key: i });
        return out + ']';
      }
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
      let out = '{';
      for (let i = 0; i < keys.length; i++) out += (i ? ',' : '') + JSON.stringify(keys[i]) + ':' + enc(obj[keys[i]], { up: at, key: keys[i] });
      return out + '}';
    }
    default:
      throw new CanonicalError(`${spell(at)}: ${typeof value} cannot be encoded canonically`);
  }
}

export function hashOf(value: unknown): string {
  return sha256Hex(canonical(value));
}

export function canonicalEqual(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}
