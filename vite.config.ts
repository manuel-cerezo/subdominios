import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        como: resolve(import.meta.dirname, 'como-funciona/index.html'),
        notFound: resolve(import.meta.dirname, '404.html'),
      },
    },
  },
  // `npm run dev` serves the page; `npm run dev:api` (wrangler dev, port 8790) serves the API.
  server: { proxy: { '/api': 'http://localhost:8790' } },
  test: { include: ['test/**/*.test.ts'] },
});
