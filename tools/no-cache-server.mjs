#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/** Raw static proof server with Cache-Control: no-store and no transforms. */
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { resolve, extname } from 'node:path';

const args = process.argv.slice(2);
const value = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const port = Number(value('--port', '8140'));
const root = resolve(value('--root', process.cwd()));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

createServer((request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://proof.local').pathname);
    let path = resolve(root, `.${pathname}`);
    if (path !== root && !path.startsWith(`${root}/`)) {
      response.writeHead(403); response.end('forbidden'); return;
    }
    if (statSync(path).isDirectory()) path = resolve(path, 'index.html');
    const stat = statSync(path);
    response.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream',
      'Content-Length': stat.size, 'Cache-Control': 'no-store, max-age=0', 'Pragma': 'no-cache', 'Expires': '0' });
    if (request.method === 'HEAD') { response.end(); return; }
    createReadStream(path).pipe(response);
  } catch (error) {
    response.writeHead(404, { 'Cache-Control': 'no-store' });
    response.end(String(error.message));
  }
}).listen(port, '127.0.0.1', () => console.log(`no-store proof server ${port} root=${root}`));
