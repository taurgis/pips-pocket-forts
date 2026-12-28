/**
 * The built game in a real browser: it comes up, a battle starts and runs for a
 * while, Pip is alive on a card, without an error and without asking another host. Run after a build:
 * `npm run e2e` (Chromium), `npm run e2e -- webkit` (the engine of Safari).
 */
import assert from 'node:assert/strict';
import * as playwright from 'playwright';
import { preview } from 'vite';

const engine = process.argv[2] ?? 'chromium';
const server = await preview({ preview: { port: 4188, strictPort: false } });
const browser = await playwright[engine].launch(engine === 'chromium' ? { executablePath: process.env.PIP_CHROMIUM || undefined } : {});

try {
  const url = server.resolvedUrls.local[0];
  for (const viewport of [{ width: 375, height: 667 }, { width: 1024, height: 768 }]) {
    const page = await browser.newPage({ viewport, hasTouch: true });
    const problems = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text());
    });
    page.on('request', (request) => {
      if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(url).origin) {
        problems.push(`request to another host: ${request.url()}`);
      }
    });
    await page.goto(url);
    await page.waitForSelector('#loading.done', { state: 'attached', timeout: 60_000 });
    await page.click('#play-button');
    await page.waitForSelector('#pause-button', { state: 'visible', timeout: 60_000 });
    // Long enough for troops to march and the island to be drawn many times.
    await page.waitForTimeout(10_000);
    assert.ok(await page.isVisible('#pause-button'), 'the battle is still on the screen');
    for (const hidden of ['#unsupported', '#boot-error', '#draw-failed', '#context-recovery']) {
      assert.ok(!await page.isVisible(hidden), `${hidden} is showing`);
    }
    assert.equal(await page.locator('.coach-card .has-strip .pip-strip').count(), 1, 'Pip moves beside the line of text');
    // The battle stands still: Pip on the card is the living 3D fox, on a canvas of his own.
    await page.click('#pause-button');
    await page.waitForSelector('.modal-hero.has-live canvas', { state: 'visible', timeout: 30_000 });
    await page.click('#pause-resume');
    await page.waitForSelector('.pip-avatar canvas', { state: 'detached' });
    assert.deepEqual(problems, []);
    console.log(`${engine} ${viewport.width}x${viewport.height}: a battle and a card run without an error`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
