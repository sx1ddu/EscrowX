import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const clientDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(clientDir, '..');

/**
 * The project keeps one shared .env in the repository root. Only its VITE_*
 * values are copied into process.env here (real environment variables and a
 * client/.env still win). Letting Vite read the root file itself (envDir or
 * loadEnv) would also apply the server's NODE_ENV=development to `vite build`
 * and ship a development React bundle.
 */
function loadRootViteEnv() {
  const file = path.join(repoRoot, '.env');
  if (!fs.existsSync(file)) return;
  const parsed = parseEnv(fs.readFileSync(file, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (key.startsWith('VITE_') && process.env[key] === undefined) process.env[key] = value;
  }
}

export default defineConfig(() => {
  loadRootViteEnv();

  return {
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
  },
  test: {
    environment: 'jsdom',
    environmentOptions: {
      jsdom: {
        url: 'http://localhost:5000/',
      },
    },
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    css: false,
  },
  };
});
