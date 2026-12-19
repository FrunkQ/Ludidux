import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packageRoot, readCredit } from '../credits-plugin.js';
import { liveLinks } from './site-links.js';

describe('credits', () => {
  it('finds the package a bundled module comes from', () => {
    expect(packageRoot('/r/node_modules/peerjs/dist/bundler.mjs')).toBe('/r/node_modules/peerjs');
    expect(packageRoot('/r/node_modules/@msgpack/msgpack/dist/index.js')).toBe('/r/node_modules/@msgpack/msgpack');
    expect(packageRoot('/r/node_modules/a/node_modules/b/x.js?commonjs-proxy')).toBe('/r/node_modules/a/node_modules/b');
    expect(packageRoot('C:\\r\\node_modules\\sdp\\sdp.js')).toBe('C:/r/node_modules/sdp');
    expect(packageRoot('/r/apps/web/src/main.ts')).toBeUndefined();
  });

  it('reads licence, author and licence text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cred-'));
    const root = join(dir, 'pkg');
    mkdirSync(root);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'pkg', version: '1.2.3', license: 'MIT', author: 'Ann Example <a@b.c> (https://x)', repository: 'git+https://github.com/x/pkg.git' }));
    writeFileSync(join(root, 'LICENSE'), 'MIT text');
    expect(readCredit(root)).toEqual({ name: 'pkg', version: '1.2.3', license: 'MIT', author: 'Ann Example', homepage: 'https://github.com/x/pkg', text: 'MIT text' });
  });

  it('shows only filled-in https links', () => {
    expect(liveLinks([{ label: 'A', url: '', blurb: '' }, { label: 'B', url: 'http://x', blurb: '' }, { label: 'C', url: 'https://ko-fi.com/x', blurb: '' }]).map((l) => l.label)).toEqual(['C']);
  });
});
