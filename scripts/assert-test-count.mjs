#!/usr/bin/env node
// Usage: node scripts/assert-test-count.mjs <vitest-json> <min>
// Exits 1 if fewer than <min> tests passed, or if no tests ran at all.
import { readFileSync } from 'node:fs';

const [file, minArg] = process.argv.slice(2);
const min = Number(minArg);
if (!file || minArg === undefined || !Number.isInteger(min) || min < 0) {
  console.error('usage: assert-test-count.mjs <vitest-json> <min>');
  process.exit(2);
}

const report = JSON.parse(readFileSync(file, 'utf8'));
const passed = report.numPassedTests;
const total = report.numTotalTests;
console.log(`tests: passed=${passed} total=${total} failed=${report.numFailedTests ?? '?'} min=${min}`);

if (!Number.isInteger(passed) || !Number.isInteger(total)) {
  console.error('FAIL: report lacks numPassedTests/numTotalTests');
  process.exit(1);
}
if (total === 0) {
  console.error('FAIL: no tests ran');
  process.exit(1);
}
if (passed < min) {
  console.error(`FAIL: ${passed} passed < required ${min}`);
  process.exit(1);
}
