/**
 * npm run e2e: installs the test app on an Android emulator, runs the flows in e2e/ and checks the exported video.
 *   --build   build the app first; do this after changing code
 *
 * The flows wipe the app's data, so this only ever uses an emulator, never a connected phone.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ALL_FORMATS, FilePathSource, Input } from 'mediabunny';
import { APK, APP, build, fail, findJava, findSdk, windows } from './android.mjs';

const OUT = join(APP, 'e2e-out');
const EXPORTS = '/sdcard/Movies/DayCut';
const SONG = '/sdcard/Download/E2E Artist - E2E Song.wav';
const { values: args } = parseArgs({ options: { build: { type: 'boolean' } } });

const adbPath = join(findSdk(), 'platform-tools', windows ? 'adb.exe' : 'adb');
const maestro = join(homedir(), '.maestro', 'bin', windows ? 'maestro.bat' : 'maestro');
if (!existsSync(maestro)) fail('Maestro is not installed. See https://docs.maestro.dev/get-started/installing-maestro');

if (args.build) build();
if (!existsSync(APK)) fail('There is no APK yet. Run: npm run e2e -- --build');

const devices = spawnSync(adbPath, ['devices'], { encoding: 'utf8' }).stdout ?? '';
const device = /^(emulator-\d+)\s+device/m.exec(devices)?.[1] ?? fail('No emulator is running. Start one in Android Studio, under Device Manager.');

function adb(...command) {
  const r = spawnSync(adbPath, ['-s', device, ...command], { encoding: 'utf8' });
  if (r.status !== 0) fail(`adb ${command.join(' ')}\n${r.stderr || r.stdout}`);
  return r.stdout;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
adb('install', '-r', APK);
// Files left by earlier runs. Only names these tests create.
adb('shell', `rm -f /sdcard/Movies/sample*.mp4 ${EXPORTS}/E2E* '${SONG}'`);
adb('push', join(APP, 'e2e', 'media', 'song.wav'), SONG); // stands in for a song the user downloaded
adb('shell', 'content call --uri content://media --method scan_volume --arg external_primary');

const flows = spawnSync(`"${maestro}" --device ${device} test --test-output-dir "${OUT}" "${join(APP, 'e2e')}"`, {
  cwd: OUT,
  env: { ...process.env, JAVA_HOME: findJava(), MAESTRO_CLI_NO_ANALYTICS: '1' },
  stdio: 'inherit',
  shell: true,
});
if (flows.status !== 0) fail(`A flow failed. Screenshots and logs: ${OUT}`);

// Emulators usually cannot encode H.264, so there the app saves WebM instead of MP4.
const name = /^E2E first cut\.(mp4|webm)$/m.exec(adb('shell', `ls ${EXPORTS}`).replaceAll('\r', ''))?.[0] ?? fail('The exported video is not in the gallery.');
const file = join(OUT, name);
adb('pull', `${EXPORTS}/${name}`, file);
const input = new Input({ source: new FilePathSource(file), formats: ALL_FORMATS });
const video = await input.getPrimaryVideoTrack();
const audio = await input.getPrimaryAudioTrack();
const duration = await input.computeDuration();
const width = await video?.getDisplayWidth();
const height = await video?.getDisplayHeight();
input.dispose();
console.log(`\nExported ${name}: ${width} x ${height}, ${duration.toFixed(2)} s, sound: ${audio ? 'yes' : 'no'}`);

const problems = [];
if (width !== 720 || height !== 1280) problems.push('the size should be 720 x 1280');
if (!(duration > 0.5 && duration < 5.5)) problems.push('the cut 6 s clip should last between 0.5 and 5.5 s');
if (!audio) problems.push('the sound is missing');
if (problems.length) fail(`The exported video is wrong: ${problems.join('; ')}.`);
console.log('All end-to-end checks passed.');
