import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * Inject <link rel="modulepreload"> for the vendor chunk and the entry
 * chunk so both downloads start during HTML parsing instead of waiting
 * for the module graph to be discovered. Build-time only.
 */
function modulePreloadHints() {
  let entryFile = null;
  let vendorFile = null;
  return {
    name: 'modulepreload-hints',
    generateBundle(_options, bundle) {
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (asset.type !== 'chunk') continue;
        if (fileName.includes('assets/vendor-')) vendorFile = fileName;
        if (asset.isEntry) entryFile = fileName;
      }
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const links = [];
        if (entryFile) links.push(`<link rel="modulepreload" href="/${entryFile}">`);
        if (vendorFile) links.push(`<link rel="modulepreload" href="/${vendorFile}">`);
        if (!links.length) return html;
        return html.replace('</head>', `${links.join('\n')}\n</head>`);
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), modulePreloadHints()],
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
