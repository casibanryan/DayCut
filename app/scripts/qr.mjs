/**
 * npm run qr: builds the Android test app, serves it on the local network and shows a QR code to install it.
 *   --no-build     serve the APK from the last build
 *   --host <ip>    use this address when the detected one is wrong
 *   --port <n>     default 9100
 */
import { createSocket } from 'node:dgram';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { renderUnicodeCompact } from 'uqr';
import { APK, build, fail } from './android.mjs';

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
if (!args['no-build']) build();
if (!existsSync(APK)) fail('There is no APK yet. Run npm run qr without --no-build.');

const url = `http://${host}:${args.port}/daycut.apk`;
const server = createServer((req, res) => {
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
server.on('error', (e) => fail(e.code === 'EADDRINUSE' ? `Port ${args.port} is in use. Try: npm run qr -- --port 9101` : e.message));
server.listen(Number(args.port), '0.0.0.0', () => {
  const { size, mtime } = statSync(APK);
  console.log(`\n${renderUnicodeCompact(url)}\n
Scan with an Android phone on the same Wi-Fi, or open ${url}
APK: ${(size / 2 ** 20).toFixed(1)} MB, built ${mtime.toLocaleString()}

The backend is not inside the app. To back up from the phone, start the backend and enter
http://${host}:8000 in the app under Settings, Backup server.

Ctrl+C to stop.`);
});
