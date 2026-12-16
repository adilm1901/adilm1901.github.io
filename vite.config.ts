import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Two pages: the painter (index.html) and the blend calibration tool (calibrate.html).
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        calibrate: resolve(import.meta.dirname, 'calibrate.html'),
      },
    },
  },
});
