'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const DIST_DIR = path.resolve(__dirname, '../dist');
const HOST = '127.0.0.1';
const PORT = Number(process.env.E2E_PORT || 4173);
const PREFIX = '/ballistics/';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
};

function preloadDistFiles(dir, baseDir = dir, map = new Map()) {
  if (!fs.existsSync(dir)) return map;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      preloadDistFiles(full, baseDir, map);
    } else if (entry.isFile()) {
      const relPosix = path.relative(baseDir, full).split(path.sep).join('/');
      const ext = path.extname(entry.name).toLowerCase();
      map.set(relPosix, {
        buf: fs.readFileSync(full),
        contentType: MIME_TYPES[ext] || 'application/octet-stream',
        cacheControl: relPosix.startsWith('assets/')
          ? 'public, max-age=3600, immutable'
          : 'no-cache',
      });
    }
  }
  return map;
}

function startServer(port = PORT) {
  const fileMap = preloadDistFiles(DIST_DIR);

  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/' || urlPath === '/ballistics') {
      res.writeHead(302, { Location: PREFIX });
      res.end();
      return;
    }
    const relPath = urlPath.startsWith(PREFIX)
      ? urlPath.slice(PREFIX.length)
      : urlPath.replace(/^\/+/, '');
    const resolved = path.resolve(DIST_DIR, relPath || 'index.html');
    if (!resolved.startsWith(DIST_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const relPosix = path.relative(DIST_DIR, resolved).split(path.sep).join('/') || 'index.html';
    const entry = fileMap.get(relPosix) || fileMap.get(`${relPosix}/index.html`);
    if (!entry) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': entry.contentType,
      'Cache-Control': entry.cacheControl,
      'Content-Length': entry.buf.length,
    });
    res.end(entry.buf);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.removeListener('error', reject);
      const actualPort = server.address().port;
      resolve({
        server,
        port: actualPort,
        baseUrl: `http://${HOST}:${actualPort}${PREFIX}`,
      });
    });
  });
}

if (require.main === module) {
  startServer(PORT)
    .then(({ baseUrl }) => {
      console.log(`e2e-server listening on ${baseUrl}`);
    })
    .catch(err => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { startServer };
