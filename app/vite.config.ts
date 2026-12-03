import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/blender/',
  plugins: [react()],
  resolve: {
    alias: {
      buffer: 'buffer/',
    },
  },
  define: {
    global: 'globalThis',
  },
  optimizeDeps: {
    include: [
      'buffer',
      '@solana/web3.js',
      '@wallet-standard/app',
      'lucide-react',
      'lightweight-charts',
    ],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          charts: ['lightweight-charts'],
          solana: ['@solana/web3.js', '@solana/spl-token', '@wallet-standard/app'],
        },
      },
    },
  },
});
