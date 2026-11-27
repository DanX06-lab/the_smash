import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getLiveVenueData } from './lib/live-fetcher.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const INQUIRIES_PATH = path.join(DATA_DIR, 'inquiries.json');
const PORT = Number(process.env.PORT || 3000);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > 64 * 1024) {
      throw new Error('Request body too large');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return JSON.parse(raw || '{}');
}

async function handlePhotoProxy(req, res, photoId) {
  try {
    const data = await getLiveVenueData();
    const photo = data.venue.photos.find((p) => p.id === photoId);
    if (!photo) {
      res.writeHead(404);
      res.end('Photo not found');
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const upstream = await fetch(photo.url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; TheSmashBrochure/1.0)'
      }
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      res.writeHead(502);
      res.end('Upstream photo unavailable');
      return;
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600'
    });
    res.end(buffer);
  } catch {
    res.writeHead(502);
    res.end('Photo fetch failed');
  }
}

async function handleInquiry(req, res) {
  try {
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const sport = String(body.sport || 'Badminton').trim();
    const slotPreference = String(body.slotPreference || 'Evening (6 PM – 10 PM)').trim();
    const message = String(body.message || '').trim();

    if (!name || !phone || phone.length < 7) {
      sendJson(res, 400, {
        ok: false,
        error: 'Please enter your name and a valid phone or WhatsApp number.'
      });
      return;
    }

    let existing = [];
    try {
      const raw = await fs.readFile(INQUIRIES_PATH, 'utf8');
      existing = JSON.parse(raw);
      if (!Array.isArray(existing)) existing = [];
    } catch {
      existing = [];
    }

    const entry = {
      id: `inq_${Date.now()}`,
      createdAt: new Date().toISOString(),
      name,
      phone,
      sport,
      slotPreference,
      message
    };

    existing.unshift(entry);
    await fs.writeFile(INQUIRIES_PATH, JSON.stringify(existing.slice(0, 200), null, 2));

    sendJson(res, 201, {
      ok: true,
      inquiry: entry,
      message: 'Inquiry saved! You can also call 074398 46078 or book instantly on District.'
    });
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err.message || 'Invalid request' });
  }
}

async function serveStatic(res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const data = await fs.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    sendJson(res, 200, { ok: true, service: 'the-smash-brochure', time: new Date().toISOString() });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/venue-live') {
    try {
      const forceRefresh = url.searchParams.get('refresh') === '1';
      const data = await getLiveVenueData({ forceRefresh });
      sendJson(res, 200, data);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/photo/')) {
    const photoId = decodeURIComponent(url.pathname.slice('/api/photo/'.length));
    await handlePhotoProxy(req, res, photoId);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/inquiry') {
    await handleInquiry(req, res);
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    await serveStatic(res, url.pathname);
    return;
  }

  res.writeHead(405);
  res.end('Method Not Allowed');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`The Smash brochure server listening on http://0.0.0.0:${PORT}`);
});
