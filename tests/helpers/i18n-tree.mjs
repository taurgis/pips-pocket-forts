/**
 * @file Test/tool helper: the full English message tree (core locale + every
 * feature's `registerFeatureMessages` copy) and small key/placeholder utilities
 * used by the locale-parity tests and `tools/i18n-check.mjs`.
 */
import * as nodeModule from 'node:module';

// Feature modules import their CSS; Node cannot load .css, so stub it out.
// registerHooks (Node 22.15+) runs in-thread; CI runs Node 20, which only has
// the off-thread module.register (fine here: features are imported dynamically).
const CSS_STUB = `export async function load(url, context, nextLoad) {
  if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
  return nextLoad(url, context);
}`;
if (typeof nodeModule.registerHooks === 'function') {
  nodeModule.registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
      return nextLoad(url, context);
    },
  });
} else {
  nodeModule.register(`data:text/javascript,${encodeURIComponent(CSS_STUB)}`);
}

globalThis.document ??= { documentElement: { lang: '', dir: '' }, title: '' };

/** Every feature module that registers its own messages. */
export const FEATURE_MODULES = ['album', 'daily', 'forecast', 'ghost-hand', 'goals', 'hint-paw', 'incoming', 'plan-mode'];

/** Plural categories CLDR uses; an object made only of these keys is one plural leaf. */
const PLURAL_KEYS = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

/** @param {unknown} value */
export function isPluralLeaf(value) {
  return Boolean(value) && typeof value === 'object' && 'other' in value
    && Object.keys(value).every((key) => PLURAL_KEYS.has(key));
}

/** Dot paths of every leaf (a string or a plural object). */
export function leafKeys(object, prefix = '') {
  return Object.entries(object).flatMap(([key, value]) => (value && typeof value === 'object' && !isPluralLeaf(value)
    ? leafKeys(value, `${prefix}${key}.`)
    : [`${prefix}${key}`]));
}

/** @param {object} object @param {string} path */
export function readPath(object, path) {
  return path.split('.').reduce((value, part) => value?.[part], object);
}

/** Sorted, de-duplicated `{name}` placeholders of a leaf (all plural forms together). */
export function placeholders(leaf) {
  const texts = isPluralLeaf(leaf) ? Object.values(leaf) : [leaf];
  return [...new Set(texts.flatMap((text) => String(text).match(/\{[a-zA-Z]+\}/g) || []))].sort();
}

/** English tree with `features` filled in by importing every feature module. */
export async function loadEnglishTree() {
  const i18n = await import('../../src/ui/i18n.js');
  for (const name of FEATURE_MODULES) {
    const mod = await import(`../../src/ui/features/${name}.js`);
    if (mod.MESSAGES) i18n.registerFeatureMessages(name, mod.MESSAGES);
  }
  await i18n.ensureLocale('en');
  const { en } = await import('../../src/ui/locales/en.js');
  return en;
}

/**
 * Compare a locale tree with English: missing/extra keys, lost placeholders,
 * empty strings, and plural objects missing a CLDR category for the locale.
 *
 * @param {object} tree
 * @param {object} english
 * @param {string} locale
 * @returns {string[]} problems (empty = OK)
 */
export function compareTrees(tree, english, locale) {
  const problems = [];
  const want = new Set(leafKeys(english));
  const have = new Set(leafKeys(tree));
  for (const key of want) if (!have.has(key)) problems.push(`missing ${key}`);
  for (const key of have) if (!want.has(key)) problems.push(`extra ${key}`);
  // Categories real counts can hit (0–200); e.g. French/Spanish "many" only covers millions.
  const rules = new Intl.PluralRules(locale);
  const categories = [...new Set(Array.from({ length: 201 }, (_, n) => rules.select(n)))];
  for (const key of want) {
    if (!have.has(key)) continue;
    const leaf = readPath(tree, key);
    const texts = isPluralLeaf(leaf) ? Object.values(leaf) : [leaf];
    if (texts.some((text) => typeof text !== 'string' || !text.trim())) problems.push(`empty ${key}`);
    const expected = placeholders(readPath(english, key)).join(',');
    const got = placeholders(leaf).join(',');
    if (expected !== got) problems.push(`placeholders ${key}: want [${expected}] got [${got}]`);
    if (isPluralLeaf(leaf)) {
      for (const category of categories) if (!(category in leaf)) problems.push(`plural ${key} lacks "${category}"`);
      if (!expected.includes('{count}') && !expected.includes('{n}')) problems.push(`plural ${key} has no {count}/{n}`);
    }
  }
  return problems;
}
