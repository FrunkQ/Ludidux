import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { credits } from './credits-plugin.js';

// Private packs (packs/local-*, git-ignored) are bundled into any build made on a
// machine that has them, names and all. Refuse such a build unless asked for on
// purpose, so it cannot be deployed by accident.
function localPacks(): string[] {
  const dir = resolve(__dirname, '../../packs');
  return existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith('local-') && existsSync(resolve(dir, n, 'pack.ts'))) : [];
}

export default defineConfig(({ command }) => {
  const local = command === 'build' ? localPacks() : [];
  if (local.length && process.env.LUDIDUX_ALLOW_LOCAL !== '1')
    throw new Error(`Refusing to build: private packs on this machine would be bundled (${local.join(', ')}). Never deploy this build. Set LUDIDUX_ALLOW_LOCAL=1 to build anyway for local use.`);
  return {
    plugins: [credits()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
      rollupOptions: { input: { main: resolve(__dirname, 'index.html'), engine: resolve(__dirname, 'engine.html'), mockup: resolve(__dirname, 'mockup.html'), table: resolve(__dirname, 'table.html'), play: resolve(__dirname, 'play.html'), workbench: resolve(__dirname, 'workbench.html'), import: resolve(__dirname, 'import.html'), learn: resolve(__dirname, 'learn.html'), maps: resolve(__dirname, 'maps.html'), box: resolve(__dirname, 'box.html'), about: resolve(__dirname, 'about.html') } },
    },
  };
});
