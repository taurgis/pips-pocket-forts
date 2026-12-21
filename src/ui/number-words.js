// SPDX-License-Identifier: MIT
/**
 * @file Whole numbers 0–99 spelled out in every UI language.
 *
 * `Intl` has no "spell out" formatter, so each language has a small rule set
 * (or, for Hindi, where 0–99 are all irregular, a full table). Chinese and
 * Japanese use kanji numerals and Korean Sino-Korean Hangul numerals: still
 * words, not digits. See docs/research/languages.md.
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

const ES_UNITS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve',
  'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const ES_TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
function spanish(n) {
  if (n < 30) return ES_UNITS[n];
  const unit = n % 10;
  return unit ? `${ES_TENS[Math.floor(n / 10)]} y ${ES_UNITS[unit]}` : ES_TENS[Math.floor(n / 10)];
}

// Brazilian spelling (dezesseis, dezessete, dezenove); pt-PT writes dezasseis/dezassete/dezanove.
const PT_UNITS = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const PT_TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
function portuguese(n) {
  if (n < 20) return PT_UNITS[n];
  const unit = n % 10;
  return unit ? `${PT_TENS[Math.floor(n / 10)]} e ${PT_UNITS[unit]}` : PT_TENS[Math.floor(n / 10)];
}

const IT_UNITS = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove'];
const IT_TENS = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta'];
function italian(n) {
  if (n < 20) return IT_UNITS[n];
  const unit = n % 10;
  let tens = IT_TENS[Math.floor(n / 10)];
  if (!unit) return tens;
  if (unit === 1 || unit === 8) tens = tens.slice(0, -1); // ventuno, ventotto
  return `${tens}${unit === 3 ? 'tré' : IT_UNITS[unit]}`;
}

const PL_UNITS = ['zero', 'jeden', 'dwa', 'trzy', 'cztery', 'pięć', 'sześć', 'siedem', 'osiem', 'dziewięć', 'dziesięć', 'jedenaście', 'dwanaście', 'trzynaście', 'czternaście', 'piętnaście', 'szesnaście', 'siedemnaście', 'osiemnaście', 'dziewiętnaście'];
const PL_TENS = ['', '', 'dwadzieścia', 'trzydzieści', 'czterdzieści', 'pięćdziesiąt', 'sześćdziesiąt', 'siedemdziesiąt', 'osiemdziesiąt', 'dziewięćdziesiąt'];
const RU_UNITS = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const RU_TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const TR_UNITS = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const TR_TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
const ID_UNITS = ['nol', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'];

/** Units/teens table + tens table, joined with a space (Polish, Russian). */
function spaced(n, units, tens) {
  if (n < 20) return units[n];
  const unit = n % 10;
  return unit ? `${tens[Math.floor(n / 10)]} ${units[unit]}` : tens[Math.floor(n / 10)];
}

function turkish(n) {
  if (n < 10) return TR_UNITS[n];
  const unit = n % 10;
  return unit ? `${TR_TENS[Math.floor(n / 10)]} ${TR_UNITS[unit]}` : TR_TENS[Math.floor(n / 10)];
}

function indonesian(n) {
  if (n < 10) return ID_UNITS[n];
  if (n === 10) return 'sepuluh';
  if (n === 11) return 'sebelas';
  if (n < 20) return `${ID_UNITS[n - 10]} belas`;
  const unit = n % 10;
  const tens = `${ID_UNITS[Math.floor(n / 10)]} puluh`;
  return unit ? `${tens} ${ID_UNITS[unit]}` : tens;
}

// Arabic: the abstract counting forms (masculine, nominative), units before tens joined by "و".
const AR_UNITS = ['صفر', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const AR_TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
function arabic(n) {
  if (n < 20) return AR_UNITS[n];
  const unit = n % 10;
  return unit ? `${AR_UNITS[unit]} و${AR_TENS[Math.floor(n / 10)]}` : AR_TENS[Math.floor(n / 10)];
}

// Hindi: every number 0–99 has its own word.
const HI = ('शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस '
  + 'बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस '
  + 'चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ '
  + 'साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी '
  + 'अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे').split(' ');

/** Kanji numerals (Chinese and Japanese): 七十七, 十二, 二十. */
const KANJI = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
function kanji(n, zero) {
  if (n === 0) return zero;
  if (n < 10) return KANJI[n];
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  return `${tens > 1 ? KANJI[tens] : ''}十${unit ? KANJI[unit] : ''}`;
}

/** Sino-Korean numerals in Hangul: 칠십칠, 십이. */
const KO = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
function korean(n) {
  if (n < 10) return KO[n];
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  return `${tens > 1 ? KO[tens] : ''}십${unit ? KO[unit] : ''}`;
}

const SPELLERS = {
  nl: dutch, fr: french, de: german, en: english,
  es: spanish, pt: portuguese, it: italian,
  pl: (n) => spaced(n, PL_UNITS, PL_TENS), ru: (n) => spaced(n, RU_UNITS, RU_TENS),
  tr: turkish, id: indonesian, ar: arabic, hi: (n) => HI[n],
  'zh-Hans': (n) => kanji(n, '零'), ja: (n) => kanji(n, 'ゼロ'), ko: korean,
};

/**
 * Spell a whole number from 0 to 99 in words.
 *
 * @param {number} value - Integer 0..99 (anything else is clamped and rounded).
 * @param {string} locale - UI locale id.
 * @returns {string}
 */
export function numberWords(value, locale) {
  const n = Math.max(0, Math.min(99, Math.round(Number(value) || 0)));
  return (SPELLERS[locale] || dutch)(n);
}
