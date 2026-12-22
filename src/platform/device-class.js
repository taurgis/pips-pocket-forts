/**
 * @file Recognises older iPhones / iPads so "Auto" graphics starts at Balanced
 * and never climbs to High there (docs/research/touch.md, section "Older devices").
 * The live frame-rate check can still step down to Battery saver.
 *
 * Safari hides the usual hints: no navigator.deviceMemory, and
 * navigator.hardwareConcurrency is clamped for privacy, so it says little about
 * speed. What does work: the iOS version. A device still on iOS 15 or older is
 * almost always one Apple stopped updating (iPhone 6s/7/SE 1, iPad Air 2,
 * iPad mini 4 and older); iOS 16-17 is the next group (iPhone 8/X, iPad 5th/6th
 * gen). A 320 px-wide iPhone (SE 1 / 5s) is old whatever it reports.
 * The live frame-rate check in QualityManager still corrects any wrong guess.
 */

/** iPadOS 13+ claims to be a Mac; a Mac has no touch screen. */
const isDesktopIpad = ({ userAgent = '', platform = '', maxTouchPoints = 0 }) => !/iPhone|iPad|iPod/i.test(userAgent)
  && platform === 'MacIntel' && Number(maxTouchPoints) > 1;

/** iOS / iPadOS major version, or 0 when not iOS or not named. */
export function iosMajor(nav = {}) {
  const { userAgent = '' } = nav;
  const mobile = /iPhone|iPad|iPod/i.test(userAgent);
  if (!mobile && !isDesktopIpad(nav)) return 0;
  const os = /OS (\d+)[_.]\d/.exec(userAgent);
  if (mobile && os) return Number(os[1]);
  const version = /Version\/(\d+)/.exec(userAgent);
  return version ? Number(version[1]) : 0;
}

/**
 * `recent` says the browser has what Safari 16 brought: an iPad installed as a
 * web app can name no version at all, and then this is the only hint.
 *
 * @returns {{ ios: boolean, iosMajor: number, legacy: boolean, startTier: 'medium'|null, ceiling: 'medium'|'high' }}
 *   startTier null = no opinion (use the generic hardware guess); ceiling caps
 *   how far Auto may step up.
 */
export function classifyDevice(nav = {}, screen = {}, recent = 'toSorted' in Array.prototype) {
  const major = iosMajor(nav);
  const unnamedOld = !major && !recent && isDesktopIpad(nav);
  const ios = major > 0 || unnamedOld;
  const shortSide = Math.min(Number(screen.width) || 0, Number(screen.height) || 0);
  if (ios && (unnamedOld || major <= 15 || (shortSide > 0 && shortSide <= 320))) {
    return { ios, iosMajor: major, legacy: true, startTier: 'medium', ceiling: 'medium' };
  }
  if (ios && major <= 17) return { ios, iosMajor: major, legacy: false, startTier: 'medium', ceiling: 'high' };
  return { ios, iosMajor: major, legacy: false, startTier: null, ceiling: 'high' };
}
