import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: false,
  clean: true,
  target: 'es2020',
  platform: 'neutral',
  treeshake: true,
  splitting: false,
  external: ['@solana/web3.js', '@noble/hashes', 'buffer'],
});
