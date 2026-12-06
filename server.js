import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import analyzeHandler from './api/analyze.js';
import { config } from "dotenv";
config({ path: ".env.local" });
const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_DIR = join(__dirname, 'public');
const SHARED_DIR = join(__dirname, 'shared');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Load .env.local if present (without overwriting existing env)
try {
  const envText = await readFile(join(__dirname, '.env.local'), 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
} catch {
  // .env.local is optional
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/analyze') {
    return analyzeHandler(req, res);
  }

  let filePath;
  if (urlPath.startsWith('/shared/')) {
    const rel = normalize(urlPath.slice('/shared/'.length)).replace(/^(\.\.(\/|\\|$))+/, '');
    filePath = join(SHARED_DIR, rel);
  } else {
    const reqPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const rel = normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
    filePath = join(PUBLIC_DIR, rel);
  }

  try {
    const content = await readFile(filePath);
    const ext = extname(filePath);
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.statusCode = 200;
    res.end(content);
  } catch {
    res.statusCode = 404;
    res.end('Not Found');
  }
});

const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, () => {
  console.log(`Brief Forge local server running at http://localhost:${PORT}`);
});

