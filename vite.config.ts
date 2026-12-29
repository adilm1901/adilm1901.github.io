import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * public/local/ is a developer drop folder for files from your own game
 * (e.g. a base head mesh). Vite copies all of public/ into the build, so this
 * removes it again: EA's files must never end up on a website.
 */
const dropLocalFolder = (): Plugin => ({
  name: 'drop-local-folder',
  apply: 'build',
  closeBundle() {
    rmSync(resolve(import.meta.dirname, 'dist/local'), { recursive: true, force: true });
  },
});

export default defineConfig({
  // Relative asset paths: the built dist/ folder works from any host or sub-path
  // (e.g. GitHub Pages at /repo-name/), not just a domain's root.
  base: './',
  plugins: [dropLocalFolder()],
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        painter: resolve(import.meta.dirname, 'makeup-painter/index.html'),
      },
    },
    // three.js alone is ~600 KB and the practice head ~100 KB, so one ~1 MB app script is expected.
    chunkSizeWarningLimit: 1200,
  },
});
