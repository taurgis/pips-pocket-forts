/**
 * @file How it is going, in the grown-ups corner: first one screen of tiles, to see in one look, and
 * what a tap on a tile opens. The same page as in the other Pip games (pips-engine `docs/parents.md`),
 * in the look of this one.
 *
 * No score, no percentage, no comparison and no time per island.
 */

import { LOG_DAYS, WEEK_DAYS, playedDays } from 'pips-engine/platform/play-log.js';
import { FEAT_IDS } from '../core/sticker-feats.js';
import { CHAPTER_COUNT, CHAPTER_SIZE, LEVEL_COUNT, chapterOf } from '../levels/catalog.js';
import { MESSAGES as ALBUM } from './features/album-text.js';
import { getLocale, registerFeatureMessages, t } from './i18n.js';

registerFeatureMessages('album', ALBUM);

/**
 * What the page says, from the save alone.
 *
 * @param {import('../platform/store.js').SaveStore} store
 */
export function progressModel(store, now = new Date()) {
  const beaten = new Set(store.beaten);
  const here = beaten.size < LEVEL_COUNT ? chapterOf(store.unlocked) : 0;
  const places = Array.from({ length: CHAPTER_COUNT }, (_, i) => {
    const first = i * CHAPTER_SIZE + 1;
    const done = Array.from({ length: CHAPTER_SIZE }, (__, n) => first + n).filter((id) => beaten.has(id)).length;
    return { chapter: i + 1, done, of: CHAPTER_SIZE, here: here === i + 1 };
  });
  return {
    days: playedDays(store, LOG_DAYS, now, 'islands'),
    done: beaten.size,
    of: LEVEL_COUNT,
    places,
    medals: Object.keys(store.medals).length,
    stickers: FEAT_IDS.filter((id) => store.stickers[id]).map((id) => ({ id, times: store.stickers[id] })),
  };
}

const total = (days) => ({
  on: days.filter(({ minutes }) => minutes > 0).length,
  minutes: days.reduce((sum, { minutes }) => sum + minutes, 0),
});

const unit = (name, unitDisplay = 'short') =>
  new Intl.NumberFormat(getLocale(), { style: 'unit', unit: name, unitDisplay });

/** "52 min", its number large and its unit small. */
const amount = (value, name, display) => `<span class="progress-amount">${unit(name, display).formatToParts(value)
  .map(({ type, value: text }) => (type === 'integer' ? `<b>${text}</b>` : text)).join('')}</span>`;

const duration = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours ? amount(hours, 'hour') : ''}${rest || !hours ? amount(rest, 'minute') : ''}`;
};

const dayName = (day, weekday) => new Intl.DateTimeFormat(getLocale(), { weekday }).format(new Date(`${day}T12:00:00`));

/** One bar a day with its name under it; `large` has the minutes over it too. */
function bars(days, large) {
  const short = days.map(({ day }) => dayName(day, 'short'));
  // One letter where "short" is a whole word, as in Arabic.
  const names = short.some((name) => name.length > 4) ? days.map(({ day }) => dayName(day, 'narrow')) : short;
  const most = Math.max(20, ...days.map(({ minutes }) => minutes));
  const list = days.map(({ day, minutes }, i) => `<span role="listitem" aria-label="${dayName(day, 'long')}: ${unit('minute', 'long').format(minutes)}">`
    + `<span class="progress-room" aria-hidden="true">${large && minutes ? `<span class="progress-minutes">${minutes}</span>` : ''}`
    + `${minutes ? `<span class="progress-bar" style="height:${Math.round((minutes / most) * 100)}%"></span>` : ''}</span>`
    + `<span class="progress-day" aria-hidden="true">${names[i]}</span></span>`).join('');
  return `<span class="progress-week${large ? ' is-large' : ''}" ${large ? 'role="list"' : 'aria-hidden="true"'}>${list}</span>`;
}

const road = (places) => `<span class="progress-road" aria-hidden="true">${places
  .map(({ done, of }) => `<span class="is-${done >= of ? 'done' : done ? 'busy' : 'open'}"></span>`).join('')}</span>`;

const open = (id, className, inner) =>
  `<button type="button" class="progress-tile ${className}" data-progress="${id}" data-fk="progress-${id}">${inner}</button>`;

const secret = (icon, key) => `<p class="progress-private">${icon('lock')}<span>${t(key)}</span></p>`;

/** The tiles, all on one screen of a phone. @param {(name: string) => string} icon */
export function progressTiles(model, icon) {
  const week = model.days.slice(-WEEK_DAYS);
  const { on, minutes } = total(week);
  const number = (id, drawing, figure, text, extra, wide) => open(id, `is-${id}${wide ? ' is-wide' : ''}`,
    `<span class="progress-top">${icon(drawing)}<b class="progress-figure">${figure}</b>${icon('chevron')}</span>`
    + `<span class="progress-word">${text}</span>${extra}`);
  const alone = model.stickers.length === 0;
  return `<div class="progress-tiles">${open('week', 'is-week is-wide',
    `<span class="progress-top"><span class="progress-word">${t('progress.week')}</span>`
    + `${on ? `<span class="progress-sum">${duration(minutes)}</span>` : ''}${icon('chevron')}</span>`
    + `${on ? bars(week, false) : `<span class="progress-none">${t('progress.noDays')}</span>`}`)}${
    number('road', 'map', model.done, t('progress.ofIslands', { of: model.of }), road(model.places), alone)}${
    alone ? '' : number('stickers', 'spark', model.stickers.length, t('progress.stickers'), '', false)}${
    open('ask', 'is-ask is-wide',
      `${icon('read')}<span class="progress-say"><small>${t('progress.ask')}</small><span>${t('progress.question')}</span></span>${icon('chevron')}`)
  }</div>${secret(icon, 'progress.here')}`;
}

const row = ({ text, mark, end, tick }, icon) => `<li class="progress-row"><span class="progress-name">${text}</span>`
  + `${mark ? `<span class="progress-mark">${mark}</span>` : ''}${end ? `<span class="progress-end">${end}</span>` : ''}${tick ? icon('check') : ''}</li>`;

const rows = (list, icon) => `<ul class="progress-rows">${list.map((one) => row(one, icon)).join('')}</ul>`;

const help = (text) => `<p class="setting-help">${text}</p>`;

const stretch = (name, days) => {
  const { on, minutes } = total(days);
  return { text: name, end: `${amount(on, 'day', 'long')} ${duration(minutes)}` };
};

const DETAILS = {
  week: (model, icon) => {
    const week = model.days.slice(-WEEK_DAYS);
    return {
      title: t('progress.played'),
      html: `${total(week).on ? bars(week, true) : ''}${rows([stretch(t('progress.week'), week), stretch(t('progress.month'), model.days)], icon)}`
        + secret(icon, 'progress.private'),
    };
  },
  road: (model, icon) => {
    const places = model.places.filter((place) => place.done || place.here).map((place) => ({
      text: t(`chapters.${place.chapter}`), end: `<span dir="ltr">${place.done} / ${place.of}</span>`, tick: place.done >= place.of,
      mark: place.here ? t('progress.now') : '',
    }));
    const medals = model.medals ? rows([{ text: t('progress.challenges'), end: String(model.medals) }], icon) : '';
    return { title: t('progress.islands'), html: `${road(model.places)}${rows(places, icon)}${medals}${help(t('progress.about'))}` };
  },
  stickers: (model, icon) => ({
    title: t('progress.stickersTitle'),
    html: rows(model.stickers.map(({ id, times }) => ({ text: t(`features.album.feats.${id}`), end: times > 1 ? `<span dir="ltr">×${times}</span>` : '' })), icon)
      + help(t('progress.stickersHelp')),
  }),
  ask: (_model, icon) => ({
    title: t('progress.ask'),
    html: `<p class="progress-question">${t('progress.question')}</p>${help(t('progress.together'))}${secret(icon, 'progress.private')}`,
  }),
};

/** What a tap on a tile opens. @param {string} id @param {(name: string) => string} icon */
export function progressDetail(model, id, icon) {
  return DETAILS[id](model, icon);
}
