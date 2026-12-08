import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  root: 'web',
  // Served from the root of app<id>.tgcloud.ai, so the default base is right.
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'es2020',
    rollupOptions: {
      output: {
        // Split the heavy, rarely-changing vendor code (React + TipTap/
        // ProseMirror) into its own chunk: it stays cacheable across app
        // updates, so repeat opens only re-download the small app chunk.
        manualChunks(id) {
          if (id.includes('node_modules')) return 'vendor';
          return undefined;
        },
      },
    },
  },
  resolve: { alias: { '@tgcloud': path.resolve(root, 'tgcloud') } },
  server: { fs: { allow: [root] } },
});
