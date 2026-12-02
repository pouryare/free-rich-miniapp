import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: { environment: 'jsdom', globals: true, include: ['tests/**/*.test.js'] },
  resolve: {
    alias: {
      '@tgcloud': path.resolve(root, 'tgcloud'),
      // tgcloud modules import the platform SDK, which only exists on the platform.
      'sdk/db': path.resolve(root, 'tests/mocks/sdk-db.js'),
      sdk: path.resolve(root, 'tests/mocks/sdk.js'),
    },
  },
});
