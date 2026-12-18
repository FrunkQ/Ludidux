import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), mockup: resolve(__dirname, 'mockup.html'), table: resolve(__dirname, 'table.html'), play: resolve(__dirname, 'play.html'), workbench: resolve(__dirname, 'workbench.html'), import: resolve(__dirname, 'import.html'), learn: resolve(__dirname, 'learn.html') } },
  },
});
