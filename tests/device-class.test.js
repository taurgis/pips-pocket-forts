import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDevice, iosMajor } from '../src/platform/device-class.js';
import { QualityManager } from '../src/render/QualityManager.js';

const IPHONE_15 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP_15 = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Safari/605.1.15';
const IPHONE_17 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.7 Mobile/15E148 Safari/604.1';
const IPHONE_26 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const MAC = IPAD_DESKTOP_15;

test('iOS version is read from iPhone and "desktop" iPad user agents', () => {
  assert.equal(iosMajor({ userAgent: IPHONE_15 }), 15);
  assert.equal(iosMajor({ userAgent: IPAD_DESKTOP_15, platform: 'MacIntel', maxTouchPoints: 5 }), 15);
  assert.equal(iosMajor({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 0 }), 0, 'a real Mac is not iOS');
});

test('older iPhones/iPads get Balanced in Auto (never High), newer ones keep the normal guess', () => {
  assert.deepEqual(
    [classifyDevice({ userAgent: IPHONE_15 }).ceiling, classifyDevice({ userAgent: IPAD_DESKTOP_15, platform: 'MacIntel', maxTouchPoints: 5 }).startTier],
    ['medium', 'medium'],
  );
  assert.equal(classifyDevice({ userAgent: IPHONE_17 }).startTier, 'medium');
  assert.equal(classifyDevice({ userAgent: IPHONE_17 }).ceiling, 'high');
  assert.equal(classifyDevice({ userAgent: IPHONE_26 }).startTier, null);
  assert.equal(classifyDevice({ userAgent: IPHONE_26 }, { width: 320, height: 568 }).legacy, true, '4-inch iPhone');
  assert.equal(classifyDevice({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)' }).ceiling, 'high');
});

test('an old iPad web app that names no version still gets Balanced', () => {
  const app = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', platform: 'MacIntel', maxTouchPoints: 5 };
  assert.equal(classifyDevice(app, {}, false).ceiling, 'medium');
  assert.equal(classifyDevice(app, {}, true).ceiling, 'high');
  assert.equal(classifyDevice({ ...app, maxTouchPoints: 0 }, {}, false).ceiling, 'high', 'an older browser on a real Mac');
});

function renderer() {
  let ratio = 1;
  return { setPixelRatio: (r) => { ratio = r; }, getPixelRatio: () => ratio, shadowMap: { enabled: true } };
}

test('Auto never climbs above the device ceiling, a manual choice still can', () => {
  const q = new QualityManager(renderer(), { mode: 'auto', ceiling: 'medium', initialTier: 'high' });
  assert.equal(q.tier, 'medium');
  for (let i = 0; i < 60 * 30; i++) q.sample(1 / 60); // 30 s of perfect frames
  assert.equal(q.tier, 'medium');
  for (let i = 0; i < 30 * 30; i++) q.sample(1 / 30); // a struggling device still steps down
  assert.equal(q.tier, 'low');
  q.setMode('high');
  assert.equal(q.tier, 'high');
  q.setMode('auto');
  assert.equal(q.tier, 'medium');
});
