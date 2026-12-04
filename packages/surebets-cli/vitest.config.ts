import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      'surebets-sdk': here('../surebets-sdk/src/index.ts'),
      '@solana/web3.js': here('./node_modules/@solana/web3.js'),
    },
    dedupe: ['@solana/web3.js'],
  },
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 60_000,
  },
});
