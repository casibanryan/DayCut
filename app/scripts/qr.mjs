/**
 * npm run qr: builds DayCut, serves it on the local network and shows one QR code for every phone.
 * Android phones get the test app. iPhones cannot install an app from a link, so they open the browser version.
 *   --no-build     serve the last build
 *   --host <ip>    use this address when the detected one is wrong
 *   --port <n>     default 9100; the browser version uses the next port
 */
import { createSocket } from 'node:dgram';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { renderUnicodeCompact } from 'uqr';
import { APK, apkInfo, build, buildWeb, fail } from './android.mjs';
import { WEB, webServer } from './web.mjs';

/** The address this computer uses to reach the network. Skips WSL and VM adapters. Sends nothing. */
function lanAddress() {
  return new Promise((resolve) => {
    const socket = createSocket('udp4');
    const done = (address) => {
      socket.close();
      resolve(address);
    };
    socket.once('error', () => done(null));
    socket.connect(53, '1.1.1.1', () => done(socket.address().address));
  });
}

const { values: args } = parseArgs({
  options: { 'no-build': { type: 'boolean' }, host: { type: 'string' }, port: { type: 'string', default: '9100' } },
});

const host = args.host ?? (await lanAddress()) ?? fail('No network found. Connect to Wi-Fi, or pass the address: npm run qr -- --host 192.168.1.20');
if (!args['no-build']) {
  buildWeb();
  build();
}
if (!existsSync(APK) || !existsSync(WEB)) fail('There is no build yet. Run npm run qr without --no-build.');

const port = Number(args.port);
const url = `http://${host}:${port}/daycut`;
const webUrl = `https://${host}:${port + 1}/`;
const server = createServer((req, res) => {
  // The address in the code. iPads say they are a Mac.
  if (req.url === '/daycut') {
    const apple = /iPhone|iPad|iPod|Macintosh/.test(req.headers['user-agent'] ?? '');
    res.writeHead(302, { Location: apple ? webUrl : '/daycut.apk', 'Cache-Control': 'no-store' }).end();
    return;
  }
  // Settings, App update in the app asks for this after scanning the code.
  if (req.url === '/daycut.json' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(apkInfo()));
    return;
  }
  if (req.url !== '/daycut.apk' || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Disposition': 'attachment; filename="daycut.apk"',
    'Content-Length': statSync(APK).size,
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  console.log(`Download started from ${req.socket.remoteAddress}`);
  createReadStream(APK).on('error', () => res.destroy()).pipe(res);
});
const web = await webServer(host);
const listen = (s, p) =>
  new Promise((resolve) => {
    s.on('error', (e) => fail(e.code === 'EADDRINUSE' ? `Port ${p} is in use. Try: npm run qr -- --port ${port + 10}` : e.message));
    s.listen(p, '0.0.0.0', resolve);
  });
await listen(server, port);
await listen(web, port + 1);

const { size, mtime } = statSync(APK);
console.log(`\n${renderUnicodeCompact(url)}\n
Scan with a phone on the same Wi-Fi, or open ${url}

Android   Installs the app (${(size / 2 ** 20).toFixed(1)} MB, built ${mtime.toLocaleString()}).
          Already have DayCut? Scan it in the app instead: Settings, Scan update code.
iPhone    Opens DayCut in Safari. The first time, Safari warns that the connection is not private, because this
          computer made its own certificate. Tap Show Details, then "visit this website".
          Best on iOS 26 or newer. It works only while this command is running.

The backend is not included. To back up from an Android phone, start the backend and enter
http://${host}:8000 in the app under Settings, Backup server.

Ctrl+C to stop.`);
