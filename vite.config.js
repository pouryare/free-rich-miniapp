import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  root: 'web',
  // Served from the root of app<id>.tgcloud.ai, so the default base is right.
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2020' },
  resolve: { alias: { '@tgcloud': path.resolve(root, 'tgcloud') } },
  server: { fs: { allow: [root] } },
});
