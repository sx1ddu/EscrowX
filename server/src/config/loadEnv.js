import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { applyDevelopmentDefaults } from './env.js';

/**
 * Loads environment variables for the API, worker and migration scripts.
 *
 * Lookup order (first file found wins for each variable; real environment
 * variables always take precedence because dotenv never overrides them):
 *   1. server/.env  — per-app override, useful when deploying the API alone
 *   2. <repo>/.env  — the single shared file documented in .env.example
 *
 * Importing this module has the side effect of loading the files once.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..', '..');
const repoRoot = path.resolve(serverRoot, '..');

export const ENV_FILES = [path.join(serverRoot, '.env'), path.join(repoRoot, '.env')];

if (process.env.NODE_ENV !== 'test') {
  for (const file of ENV_FILES) {
    if (fs.existsSync(file)) {
      dotenv.config({ path: file, quiet: true });
    }
  }
}

const defaulted = applyDevelopmentDefaults(process.env);
if (defaulted.length > 0 && process.env.NODE_ENV === 'development') {
  console.warn(`[config] Using development defaults for: ${defaulted.join(', ')} (set them in .env for anything shared)`);
}
