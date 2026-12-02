#!/usr/bin/env node
// Tiny zero-dependency static server for local viewing. Binds to 127.0.0.1 only.
// Usage: node scripts/serve.js [port]   (or PORT=5173 npm start)

import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

export const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
});

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/** Map a URL path to a file inside root, or null if it escapes root or does not exist. */
export function resolvePath(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const target = normalize(join(root, decoded));
  if (target !== root && !target.startsWith(root + sep)) return null;
  try {
    const stats = statSync(target);
    if (stats.isDirectory()) {
      const index = join(target, 'index.html');
      return statSync(index).isFile() ? index : null;
    }
    return stats.isFile() ? target : null;
  } catch {
    return null;
  }
}

export function createStaticServer({ root = ROOT } = {}) {
  return createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', ...SECURITY_HEADERS });
      res.end('Method not allowed');
      return;
    }
    const url = req.url ?? '/';
    const pathOnly = url.split('?')[0];
    // Directory URLs without a trailing slash would break relative links (./app.js), so redirect.
    if (!pathOnly.endsWith('/') && !extname(pathOnly)) {
      const file = resolvePath(root, pathOnly);
      if (file && file.endsWith(`${sep}index.html`)) {
        res.writeHead(301, { Location: `${pathOnly}/`, ...SECURITY_HEADERS });
        res.end();
        return;
      }
    }
    const file = resolvePath(root, url);
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('Not found');
      return;
    }
    const type = MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, ...SECURITY_HEADERS });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);
  const server = createStaticServer();
  server.on('error', (error) => {
    process.stderr.write(`Could not start the server: ${error.message}\n`);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    const { port: actual } = server.address();
    process.stdout.write(`Small Business AI Toolkit demo: http://127.0.0.1:${actual}/app/\nServing ${ROOT} on 127.0.0.1 only. Press Ctrl+C to stop.\n`);
  });
}
