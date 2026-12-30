/**
 * A new version takes over while the page of before still runs, in a real browser (Chromium). An iPad may stop a hidden
 * page before it can reload. The languages and the album are fetched later, under names that the new version does not
 * have, so that page must make room. Run after a build, by `npm run e2e`.
 */
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const BASE = '/pips-pocket-forts/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

/** The next deploy: another page, and every script under another name. */
async function nextVersion() {
  const folder = await mkdtemp(join(tmpdir(), 'forts-next-'));
  await cp('dist', folder, { recursive: true });
  const assets = join(folder, 'assets');
  const names = (await readdir(assets)).filter((name) => name.endsWith('.js'));
  assert.ok(names.some((name) => /^fr-/.test(name)), 'French is a file of its own');
  const renamed = (text) => names.reduce((all, name) => all.replaceAll(name, name.replace(/\.js$/, 'Next.js')), text);
  for (const name of names) {
    const text = await readFile(join(assets, name), 'utf8');
    await rm(join(assets, name));
    await writeFile(join(assets, renamed(name)), renamed(text));
  }
  for (const name of ['index.html', 'sw.js']) await writeFile(join(folder, name), renamed(await readFile(join(folder, name), 'utf8')));
  const change = async (name, from, to) => {
    const text = await readFile(join(folder, name), 'utf8');
    assert.match(text, from);
    await writeFile(join(folder, name), text.replace(from, to));
  };
  await change('index.html', /<\/title>/, '</title><meta name="next-version">');
  await change('sw.js', /url:"index\.html",revision:"[^"]*"/, 'url:"index.html",revision:"next-version"');
  return folder;
}

const next = await nextVersion();
let folder = 'dist';
const server = createServer(async (request, response) => {
  const path = normalize(new URL(request.url, 'http://localhost').pathname);
  try {
    assert.ok(path.startsWith(BASE));
    const name = path.slice(BASE.length) || 'index.html';
    const body = await readFile(join(folder, name));
    response.writeHead(200, { 'content-type': TYPES[extname(name)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
const url = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch({ executablePath: process.env.PIP_CHROMIUM || undefined });

/** The page of before, on the start screen, with the new version waiting. */
async function waiting() {
  folder = 'dist';
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, locale: 'nl-NL' });
  const page = await context.newPage();
  const up = () => page.waitForSelector('#loading.done', { state: 'attached', timeout: 60_000 });
  await page.goto(url);
  await up();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await up();
  folder = next;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((found) => found.update()));
  await page.waitForSelector('#update-button', { state: 'visible', timeout: 60_000 });
  return { context, page, up };
}

const isNext = (page) => page.waitForFunction(() => document.querySelector('meta[name="next-version"]'), undefined, { timeout: 15_000 });
const takeFrench = async (page) => {
  await page.click('#menu-language');
  await page.click('.lang-tile[data-lang="fr"]');
};

try {
  {
    const { context, page, up } = await waiting();
    // Hidden and seen again in one step, so that nothing of the change of worker comes in between.
    await page.evaluate(() => {
      for (const value of ['hidden', 'visible']) {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
        document.dispatchEvent(new Event('visibilitychange'));
      }
    });
    await isNext(page);
    await up();
    await takeFrench(page);
    await page.waitForFunction(() => document.documentElement.lang === 'fr', undefined, { timeout: 15_000 });
    console.log('taken up again: the new version is there, with its languages');
    await context.close();
  }
  {
    const { context, page, up } = await waiting();
    await page.evaluate(() => new Promise((done) => {
      navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
      navigator.serviceWorker.getRegistration().then((found) => found.waiting.postMessage({ type: 'SKIP_WAITING' }));
    }));
    await page.waitForTimeout(3000);
    assert.equal(await page.locator('meta[name="next-version"]').count(), 0, 'no reload in plain sight');
    await takeFrench(page);
    await isNext(page);
    await up();
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'fr', 'the language that was chosen');
    console.log('taken over in plain sight: a language that is gone brings the new version, in that language');
    await context.close();
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  await rm(next, { recursive: true, force: true });
}
