#!/usr/bin/env node
// Runs every *.test.mjs / *.test.js file under test/ with the built-in test runner.
//
// `node --test "test/**/*.test.mjs"` leaves the glob to the test runner, which only expands it from
// Node 21. Before that, and in Windows cmd, the pattern is taken as a literal file name and nothing
// runs. Finding the files here keeps `npm test` working on Node 22 or later and on Windows.
//
//   node scripts/run-tests.mjs [extra node --test flags]
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { walk } from './lib/common.mjs';

const files = walk('test', (p) => /\.test\.(mjs|js)$/.test(p)).sort();
if (!files.length) {
  console.error('no test files under test/');
  process.exit(1);
}
const r = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...files.map((f) => path.normalize(f))], { stdio: 'inherit' });
process.exit(r.status ?? 1);
