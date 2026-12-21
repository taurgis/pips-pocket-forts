/**
 * @file Whole numbers 0–99 spelled out in NL / FR / DE / EN.
 *
 * The parental gate shows its question in words ("zeven keer acht") so that a
 * young child who only knows digits cannot simply copy the numbers into a
 * calculator-style guess. Pure and DOM-free so it is unit-tested in Node.
 */

const NL_UNITS = ['nul', 'een', 'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen', 'tien', 'elf', 'twaalf', 'dertien', 'veertien', 'vijftien', 'zestien', 'zeventien', 'achttien', 'negentien'];
const NL_TENS = ['', '', 'twintig', 'dertig', 'veertig', 'vijftig', 'zestig', 'zeventig', 'tachtig', 'negentig'];
const FR_UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const FR_TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
const DE_UNITS = ['null', 'ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const DE_TENS = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'];
const EN_UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function dutch(n) {
  if (n < 20) return NL_UNITS[n];
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  if (!unit) return NL_TENS[tens];
  const joiner = NL_UNITS[unit].endsWith('e') ? 'ën' : 'en';
  return `${NL_UNITS[unit]}${joiner}${NL_TENS[tens]}`;
}

function french(n) {
  if (n < 20) return FR_UNITS[n];
  if (n < 70) {
    const tens = Math.floor(n / 10);
    const unit = n % 10;
    if (!unit) return FR_TENS[tens];
    return `${FR_TENS[tens]}${unit === 1 ? ' et un' : `-${FR_UNITS[unit]}`}`;
  }
  if (n < 80) return n === 71 ? 'soixante et onze' : `soixante-${FR_UNITS[n - 60]}`;
  if (n === 80) return 'quatre-vingts';
  return `quatre-vingt-${FR_UNITS[n - 80]}`;
}

function german(n) {
  if (n < 20) return n === 1 ? 'eins' : DE_UNITS[n];
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  return unit ? `${DE_UNITS[unit]}und${DE_TENS[tens]}` : DE_TENS[tens];
}

function english(n) {
  if (n < 20) return EN_UNITS[n];
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  return unit ? `${EN_TENS[tens]}-${EN_UNITS[unit]}` : EN_TENS[tens];
}

/**
 * Spell a whole number from 0 to 99 in words.
 *
 * @param {number} value - Integer 0..99 (anything else is clamped and rounded).
 * @param {'nl'|'fr'|'de'|'en'} locale
 * @returns {string}
 */
export function numberWords(value, locale) {
  const n = Math.max(0, Math.min(99, Math.round(Number(value) || 0)));
  if (locale === 'fr') return french(n);
  if (locale === 'de') return german(n);
  if (locale === 'en') return english(n);
  return dutch(n);
}
