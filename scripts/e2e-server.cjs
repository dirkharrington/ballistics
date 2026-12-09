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

function startServer(port = PORT) {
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
    fs.stat(resolved, (err, stat) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const target = stat.isDirectory() ? path.join(resolved, 'index.html') : resolved;
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    });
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
