// Canonical encoding (after SSE4 ADR 0003): one byte-exact text form for any
// JSON value, so state and view hashes match on every device.
// Rules: object keys sorted by code unit, no whitespace, integers only
// (game state is integers by design), no undefined, no NaN or Infinity.

import { sha256Hex } from './sha256.js';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export class CanonicalError extends Error {}

export function canonical(value: unknown, path = '$'): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value)) {
        throw new CanonicalError(`${path}: only safe integers are allowed in canonical data, got ${value}`);
      }
      return Object.is(value, -0) ? '0' : String(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) {
        return '[' + value.map((v, i) => canonical(v, `${path}[${i}]`)).join(',') + ']';
      }
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
      return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(obj[k], `${path}.${k}`)).join(',') + '}';
    }
    default:
      throw new CanonicalError(`${path}: ${typeof value} cannot be encoded canonically`);
  }
}

export function hashOf(value: unknown): string {
  return sha256Hex(canonical(value));
}

export function canonicalEqual(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}
