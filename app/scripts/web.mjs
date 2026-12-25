/** Serves the browser version of DayCut over https for iPhones, which cannot install an app from a link. */
import { X509Certificate } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:https';
import { isIP } from 'node:net';
import { extname, join, normalize, sep } from 'node:path';
import { generate } from 'selfsigned';
import { APP } from './android.mjs';

export const WEB = join(APP, 'dist', 'spa');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
/** The music sites do not allow calls from other web pages. Same paths as the dev server, see quasar.config.ts. */
const PROXY = { '/proxy/incompetech/': 'https://incompetech.com/', '/proxy/apple/': 'https://rss.marketingtools.apple.com/' };

/** Safari only gives a page the video tools over https. The certificate is kept, so the phone has to accept it only once. */
async function certificate(host) {
  const folder = join(APP, 'node_modules', '.cache', 'daycut');
  const file = join(folder, 'https.json');
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, 'utf8'));
    const soon = Date.now() + 864e5;
    if (kept.host === host && new Date(new X509Certificate(kept.cert).validTo).getTime() > soon) return kept;
  }
  const made = await generate([{ name: 'commonName', value: host }], {
    keySize: 2048,
    algorithm: 'sha256',
    notAfterDate: new Date(Date.now() + 365 * 864e5),
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: [isIP(host) ? { type: 7, ip: host } : { type: 2, value: host }] },
    ],
  });
  const result = { host, key: made.private, cert: made.cert };
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, JSON.stringify(result), { mode: 0o600 });
  return result;
}

function proxy(req, res, url) {
  const headers = req.headers.range ? { range: req.headers.range } : {};
  const out = request(url, { method: req.method, headers }, (r) => {
    const kept = ['content-type', 'content-length', 'content-range', 'accept-ranges'].filter((h) => r.headers[h]);
    res.writeHead(r.statusCode, Object.fromEntries(kept.map((h) => [h, r.headers[h]])));
    r.pipe(res);
  });
  out.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
  res.on('close', () => out.destroy());
  out.end();
}

export async function webServer(host) {
  const { key, cert } = await certificate(host);
  return createServer({ key, cert }, (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) return void res.writeHead(405).end();
    const path = req.url.split('?')[0];
    const site = Object.keys(PROXY).find((p) => path.startsWith(p));
    if (site) return proxy(req, res, PROXY[site] + path.slice(site.length));

    let file;
    try {
      file = normalize(join(WEB, path === '/' ? 'index.html' : decodeURIComponent(path)));
    } catch {
      return void res.writeHead(400).end();
    }
    if (!file.startsWith(WEB + sep) || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
    // Built files have a hash in their name. The page itself must always be the newest.
    const cache = path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': statSync(file).size, 'Cache-Control': cache });
    if (req.method === 'HEAD') return void res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}
