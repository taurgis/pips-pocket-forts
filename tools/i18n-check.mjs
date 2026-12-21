#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Locale checker for translators.
 *   node tools/i18n-check.mjs --dump          print the full English tree (core + features) as JSON
 *   node tools/i18n-check.mjs es ja ar        check lazy locale files against English
 */
import { loadEnglishTree, compareTrees } from '../tests/helpers/i18n-tree.mjs';

const english = await loadEnglishTree();
const args = process.argv.slice(2);
if (args[0] === '--dump') {
  process.stdout.write(`${JSON.stringify(english, null, 1)}\n`);
} else {
  let failed = false;
  for (const code of args) {
    const tree = (await import(`../src/ui/locales/${code}.js`)).default;
    const problems = compareTrees(tree, english, code);
    const names = Object.values(tree.levels || {});
    if (new Set(names).size !== names.length) problems.push('level names are not unique');
    console.log(problems.length ? `${code}: ${problems.length} problem(s)\n  ${problems.join('\n  ')}` : `${code}: OK`);
    failed ||= problems.length > 0;
  }
  process.exitCode = failed ? 1 : 0;
}
