/**
 * The pictures of Pip that Forts shows where the living one would cost too much (src/ui/pip/pip-figure.js):
 * one still for every mood, and strips for beside the line of text in a battle. Drawn in a browser from the
 * 3D fox of pips-engine with the scene of the living one, so that they are the same fox to the pixel.
 *
 * Run `npm run pip` after a new pips-engine that changes Pip, look at the pictures, and commit them.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const FOLDER = new URL('../src/ui/pip/pictures/', import.meta.url);
/** Twice the largest Pip on a page (the map of a tablet), with his room. */
const STILL = 372;
/** One picture of a strip is drawn for a box of this many pixels: 60 on the page. */
const BOX = 120;
const STILLS = { idle: null, wave: 'wave', cheer: 'cheer', oops: 'oops', tired: 'tired', point: 'point', think: 'think' };
/** `long`: seconds; without it until he sits again. */
const STRIPS = {
  idle: { pose: null, fps: 12, long: 5 },
  talk: { pose: 'talk', fps: 12, long: 2.5 },
  point: { pose: 'point', fps: 12 },
  cheer: { pose: 'cheer', fps: 20 },
  oops: { pose: 'oops', fps: 15, long: 3.25 },
};
const QUALITY = { still: 0.86, strip: 0.66 };
const BUDGET_KB = 700;

const page = {
  name: 'pip-page',
  configureServer(server) {
    server.middlewares.use('/__pip.html', (request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><meta charset="utf-8">'));
  },
};
const server = await createServer({
  configFile: false, root: new URL('..', import.meta.url).pathname, logLevel: 'error', plugins: [page],
  server: { port: 0 }, optimizeDeps: { noDiscovery: true, include: [] },
});
await server.listen();
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'], executablePath: process.env.PIP_CHROMIUM || undefined });

/** In the page. */
async function draw({ stills, strips, still, box, quality }) {
  const { createPipScene, ROOM } = await import('/src/ui/pip/pip-scene.js');
  const made = [];
  const tick = 1 / 60;
  const webp = (canvas, q) => canvas.toDataURL('image/webp', q);
  /** Drawn at twice the size and made smaller: a smoother line than a graphics chip gives. */
  function studio(side) {
    const canvas = document.createElement('canvas');
    const scene = createPipScene(canvas, { preset: 'high', keep: true });
    scene.resize(side * 2);
    const flat = Object.assign(document.createElement('canvas'), { width: side, height: side });
    const pen = flat.getContext('2d', { willReadFrequently: true });
    pen.imageSmoothingQuality = 'high';
    return {
      scene, flat, pen,
      shoot() {
        scene.draw();
        pen.clearRect(0, 0, side, side);
        pen.drawImage(canvas, 0, 0, side, side);
      },
    };
  }

  for (const [name, pose] of Object.entries(stills)) {
    const { scene, flat, shoot } = studio(still);
    if (pose) {
      scene.pip.setCalm(true);
      scene.pip.setPose(pose);
      for (let t = 0; t < 1; t += tick) scene.pip.update(tick);
    }
    shoot();
    made.push({ name, data: webp(flat, quality.still) });
    scene.close();
  }

  const data = {};
  for (const [name, { pose, fps, long }] of Object.entries(strips)) {
    const side = Math.round(box * ROOM);
    const { scene, flat, pen, shoot } = studio(side);
    const { pip } = scene;
    pip.setPose(pose);
    // A cheer goes on until it is told to end; then it still makes its leaps.
    if (pose === 'cheer') pip.setPose(null);
    const every = Math.round(60 / fps);
    const pictures = [];
    let seated = 0;
    const seen = { left: side, top: side, right: 0, bottom: 0 };
    while (pictures.length < 200 && (long ? pictures.length < long * fps : seated < 0.7 * fps)) {
      shoot();
      const image = pen.getImageData(0, 0, side, side);
      for (let i = 3; i < image.data.length; i += 4) {
        if (image.data[i] < 8) continue;
        const [x, y] = [((i - 3) / 4) % side, Math.floor((i - 3) / 4 / side)];
        seen.left = Math.min(seen.left, x); seen.right = Math.max(seen.right, x + 1);
        seen.top = Math.min(seen.top, y); seen.bottom = Math.max(seen.bottom, y + 1);
      }
      pictures.push(await createImageBitmap(flat));
      if (!long && pip.pose === 'idle') seated += 1;
      for (let i = 0; i < every; i += 1) pip.update(tick);
    }
    scene.close();
    const [wide, tall] = [seen.right - seen.left, seen.bottom - seen.top];
    const columns = 8;
    const rows = Math.floor(pictures.length / columns);
    const strip = Object.assign(document.createElement('canvas'), { width: wide * columns, height: tall * rows });
    const to = strip.getContext('2d');
    for (let i = 0; i < columns * rows; i += 1) to.drawImage(pictures[i], seen.left, seen.top, wide, tall, (i % columns) * wide, Math.floor(i / columns) * tall, wide, tall);
    // Where the window stands in his box, as parts of that box.
    const edge = (side - box) / 2;
    const part = (value) => Number((value / box).toFixed(4));
    data[name] = { columns, rows, fps, x: part(seen.left - edge), y: part(seen.top - edge), wide: part(wide), tall: part(tall) };
    made.push({ name: `strip-${name}`, data: webp(strip, quality.strip), size: `${strip.width}x${strip.height}` });
  }
  return { made, data };
}

try {
  const tab = await browser.newPage();
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  await tab.goto(`${server.resolvedUrls.local[0]}__pip.html`);
  const { made, data } = await tab.evaluate(draw, { stills: STILLS, strips: STRIPS, still: STILL, box: BOX, quality: QUALITY });
  if (errors.length) throw new Error(errors.join('; '));
  mkdirSync(FOLDER, { recursive: true });
  let total = 0;
  for (const { name, data: url, size = '' } of made) {
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    writeFileSync(new URL(`${name}.webp`, FOLDER), bytes);
    total += bytes.length;
    console.log(`${name}: ${Math.round(bytes.length / 1024)} KB ${size}`);
  }
  const lines = Object.entries(data).map(([name, strip]) => `  ${name}: { ${Object.entries(strip).map(([key, value]) => `${key}: ${value}`).join(', ')} },`);
  writeFileSync(new URL('strips.js', FOLDER), `/**
 * @file Made by \`npm run pip\` (tools/pip-pictures.mjs), not by hand: how the strips of Pip are cut.
 * \`x\`, \`y\`, \`wide\` and \`tall\` say where one picture stands, as parts of his box on the page.
 */
export const STRIPS = Object.freeze({\n${lines.join('\n')}\n});\n`);
  console.log(`together ${Math.round(total / 1024)} KB`);
  if (total > BUDGET_KB * 1024) throw new Error(`more than ${BUDGET_KB} KB: they are all kept offline`);
} finally {
  await browser.close();
  await server.close();
}
