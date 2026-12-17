// Prints one markdown table row (package | tests | coverage) for the CI Step Summary.
// Usage: node scripts/ci-coverage-row.mjs <package-dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: ci-coverage-row.mjs <package-dir>');
  process.exit(2);
}
const read = (file) => JSON.parse(readFileSync(join(dir, 'coverage', file), 'utf8'));
const { total } = read('coverage-summary.json');
const results = read('test-results.json');
const pct = (m) => `${total[m].pct}%`;
console.log(
  `| ${dir} | ${results.numTotalTests} | ${results.numPassedTests} | ${results.numFailedTests} | ${pct('lines')} | ${pct('statements')} | ${pct('branches')} | ${pct('functions')} |`,
);
