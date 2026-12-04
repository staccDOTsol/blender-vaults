import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsup';

// One self-contained ESM file. surebets-sdk (same repo, same version) is bundled from its source;
// @solana/web3.js stays a runtime dependency so there is one copy of it.
export default defineConfig({
  entry: { cli: 'src/cli.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  clean: true,
  sourcemap: false,
  splitting: false,
  dts: false,
  banner: { js: '#!/usr/bin/env node' },
  external: ['@solana/web3.js'],
  noExternal: ['surebets-sdk', '@noble/hashes'],
  esbuildOptions(options) {
    options.alias = { 'surebets-sdk': fileURLToPath(new URL('../surebets-sdk/src/index.ts', import.meta.url)) };
  },
});
