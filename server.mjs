import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, 'dist');
const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.log('[server] dist/index.html missing — running web build...');
  const build = spawnSync('npm', ['run', 'build:web'], {
    cwd: __dirname,
    stdio: 'inherit',
  });
  if (build.status !== 0) {
    process.exit(build.status ?? 1);
  }
}

const API_ROUTES = new Map([
  ['/api/forecast', () => import('./functions/api/forecast.js')],
  ['/api/avalanche', () => import('./functions/api/avalanche.js')],
  ['/api/metalerts', () => import('./functions/api/metalerts.js')],
  ['/api/roads', () => import('./functions/api/roads.js')],
  ['/api/calendar.ics', () => import('./functions/api/calendar.ics.js')],
  ['/api/activity.gpx', () => import('./functions/api/activity.gpx.js')],
  ['/api/route.gpx', () => import('./functions/api/route.gpx.js')],
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.gpx': 'application/gpx+xml; charset=utf-8',
  '.ics': 'text/calendar; charset=utf-8',
};

const apiModuleCache = new Map();

async function getApiHandler(pathname) {
  const loader = API_ROUTES.get(pathname);
  if (!loader) return null;
  if (!apiModuleCache.has(pathname)) {
    apiModuleCache.set(pathname, await loader());
  }
  return apiModuleCache.get(pathname);
}

async function sendWebResponse(res, webRes, isHead) {
  res.statusCode = webRes.status;
  webRes.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'content-encoding' || lower === 'transfer-encoding') {
      return;
    }
    res.setHeader(key, value);
  });

  if (isHead || !webRes.body) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(webRes.body);
  nodeStream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 502;
    }
    res.end();
  });
  nodeStream.pipe(res);
}

function getCacheControl(relPath) {
  if (relPath === 'sw.js') return 'no-cache, no-store, must-revalidate';
  if (relPath === 'manifest.json') return 'public, max-age=3600';
  if (relPath.startsWith('_expo/') || relPath.startsWith('assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'no-cache';
}

function serveFile(res, filePath, relPath, isHead) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);

  res.statusCode = 200;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', stat.size);
  res.setHeader('Cache-Control', getCacheControl(relPath));

  if (isHead) {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end('Internal server error');
    } else {
      res.end();
    }
  });
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  const method = (req.method || 'GET').toUpperCase();
  const isHead = method === 'HEAD';
  const rawUrl = req.url || '/';
  const url = new URL(rawUrl, `http://${req.headers.host || `${host}:${port}`}`);

  if (url.pathname.startsWith('/api/')) {
    if (method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
      res.end();
      return;
    }

    try {
      const mod = await getApiHandler(url.pathname);
      if (!mod) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'API route not found' }));
        return;
      }

      const handler = isHead && typeof mod.onRequestHead === 'function'
        ? mod.onRequestHead
        : mod.onRequestGet;

      if (typeof handler !== 'function') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'Method not allowed' }));
        return;
      }

      const webReq = new Request(url.toString(), {
        method,
        headers: req.headers,
      });

      const webRes = await handler({
        request: webReq,
        waitUntil: (promise) => {
          Promise.resolve(promise).catch(() => {});
        },
      });

      await sendWebResponse(res, webRes, isHead);
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'API proxy error',
          detail: err instanceof Error ? err.message : String(err),
        })
      );
    }
    return;
  }

  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(url.pathname);
  } catch {
    res.statusCode = 400;
    res.end('Bad request');
    return;
  }

  const trimmed = decodedPathname.replace(/^\/+/, '');
  const candidate = path.resolve(distDir, trimmed);
  const insideDist = candidate === distDir || candidate.startsWith(`${distDir}${path.sep}`);

  if (insideDist && trimmed.length > 0 && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    serveFile(res, candidate, trimmed.replace(/\\/g, '/'), isHead);
    return;
  }

  const indexPath = path.join(distDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    serveFile(res, indexPath, 'index.html', isHead);
    return;
  }

  res.statusCode = 404;
  res.end('Not found');
});

server.listen(port, host, () => {
  console.log(`TO Guides web server listening on http://${host}:${port}`);
});
