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

// Two pages: the painter (index.html) and the blend calibration tool (calibrate.html).
export default defineConfig({
  // Relative asset paths: the built dist/ folder works from any host or sub-path
  // (e.g. GitHub Pages at /repo-name/), not just a domain's root.
  base: './',
  plugins: [dropLocalFolder()],
  build: {
    // three.js alone is ~600 KB, so one ~850 KB app script is expected.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        calibrate: resolve(import.meta.dirname, 'calibrate.html'),
      },
    },
  },
});
