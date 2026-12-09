#!/usr/bin/env node
/**
 * Build-time check for the API (the server has no compile step).
 * Imports every entry point so a broken import, missing export, syntax error
 * or missing dependency fails `npm run build` instead of surfacing at deploy.
 * No database or network connection is opened.
 */
process.env.NODE_ENV = process.env.NODE_ENV === 'production' ? 'test' : process.env.NODE_ENV || 'test';

const entries = [
  '../src/app.js',
  '../src/server.js',
  '../src/worker.js',
  './migrations/run.js',
];

let failed = false;
for (const entry of entries) {
  try {
    await import(new URL(entry, import.meta.url));
    console.log(`ok   ${entry}`);
  } catch (err) {
    failed = true;
    console.error(`FAIL ${entry}: ${err.message}`);
  }
}
if (failed) process.exit(1);
console.log('Server entry points load cleanly.');
process.exit(0);
