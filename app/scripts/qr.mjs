/**
 * npm run qr: builds the Android test app, serves it on the local network and shows a QR code to install it.
 *   --no-build     serve the APK from the last build
 *   --host <ip>    use this address when the detected one is wrong
 *   --port <n>     default 9100
 */
import { spawnSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { renderUnicodeCompact } from 'uqr';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = join(APP, 'src-capacitor', 'android');
const APK = join(ANDROID, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const JAVA = 21; // needed by Capacitor's Android project
const windows = process.platform === 'win32';

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function javaVersion(home) {
  try {
    return Number(/JAVA_VERSION="(\d+)/.exec(readFileSync(join(home, 'release'), 'utf8'))?.[1] ?? 0);
  } catch {
    return 0;
  }
}

/** JAVA_HOME when it is new enough, otherwise the Java that comes with Android Studio. */
function findJava() {
  const homes = [
    process.env.JAVA_HOME,
    join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Android', 'Android Studio', 'jbr'),
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    '/opt/android-studio/jbr',
  ];
  return homes.find((h) => h && javaVersion(h) >= JAVA) ?? fail(`Java ${JAVA}+ was not found. Install Android Studio, or set JAVA_HOME.`);
}

function findSdk() {
  const homes = [
    process.env.ANDROID_HOME,
    join(process.env.LOCALAPPDATA ?? homedir(), 'Android', 'Sdk'),
    join(homedir(), 'Library', 'Android', 'sdk'),
    join(homedir(), 'Android', 'Sdk'),
  ];
  return homes.find((h) => h && existsSync(h)) ?? fail('The Android SDK was not found. Open Android Studio once to install it.');
}

function run(command, cwd, env) {
  console.log(`\n> ${command}`);
  const { status } = spawnSync(command, { cwd, env, stdio: 'inherit', shell: true });
  if (status !== 0) fail(`Build failed at: ${command}`);
}

function build() {
  const env = { ...process.env, JAVA_HOME: findJava(), ANDROID_HOME: findSdk() };
  run('npx quasar build -m capacitor -T android --skip-pkg', APP, env);
  run(windows ? '.\\gradlew.bat assembleDebug' : 'sh ./gradlew assembleDebug', ANDROID, env);
}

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
