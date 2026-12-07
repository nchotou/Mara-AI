import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      // Setting `deny` replaces Vite's own list, so its defaults are repeated
      // here before the additions: the dev server must never hand out the
      // SQLite file, which holds transcripts and the owner cookie values.
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        '**/data/**',
        '*.db',
        '*.db-wal',
        '*.db-shm',
        '*.sqlite*',
      ],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'text'],
      // Logic that can run without a browser. React components and the thin
      // adapters over getUserMedia / Web Speech are verified in the browser.
      include: ['src/shared/**/*.ts', 'src/server/**/*.ts', 'src/client/call/**/*.ts', 'src/client/lib/**/*.ts'],
      exclude: ['**/*.test.ts', '**/testkit.ts', 'src/server/index.ts', 'src/client/call/adapters/**', 'src/client/call/ports.ts'],
      thresholds: { lines: 80, functions: 80, statements: 80, branches: 70 },
    },
  },
});
