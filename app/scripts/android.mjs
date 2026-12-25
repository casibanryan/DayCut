/** Shared by the qr and e2e commands: finds the Android tools and builds the test app. */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = join(APP, 'src-capacitor', 'android');
export const APK = join(ANDROID, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

/** Version, build number and size of the last build. The build number is the build time in minutes since 1970. */
export function apkInfo() {
  const { versionName, versionCode } = JSON.parse(readFileSync(join(dirname(APK), 'output-metadata.json'), 'utf8')).elements[0];
  return { app: 'daycut', version: versionName, build: versionCode, size: statSync(APK).size };
}

const JAVA = 21; // needed by Capacitor's Android project
export const windows = process.platform === 'win32';

export function fail(message) {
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
export function findJava() {
  const homes = [
    process.env.JAVA_HOME,
    join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Android', 'Android Studio', 'jbr'),
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    '/opt/android-studio/jbr',
  ];
  return homes.find((h) => h && javaVersion(h) >= JAVA) ?? fail(`Java ${JAVA}+ was not found. Install Android Studio, or set JAVA_HOME.`);
}

export function findSdk() {
  const homes = [
    process.env.ANDROID_HOME,
    join(process.env.LOCALAPPDATA ?? homedir(), 'Android', 'Sdk'),
    join(homedir(), 'Library', 'Android', 'sdk'),
    join(homedir(), 'Android', 'Sdk'),
  ];
  return homes.find((h) => h && existsSync(h)) ?? fail('The Android SDK was not found. Open Android Studio once to install it.');
}

export function run(command, cwd, env) {
  console.log(`\n> ${command}`);
  const { status } = spawnSync(command, { cwd, env, stdio: 'inherit', shell: true });
  if (status !== 0) fail(`Failed: ${command}`);
}

export function build() {
  const env = { ...process.env, JAVA_HOME: findJava(), ANDROID_HOME: findSdk() };
  run('npx quasar build -m capacitor -T android --skip-pkg', APP, env);
  run(windows ? '.\\gradlew.bat assembleDebug' : 'sh ./gradlew assembleDebug', ANDROID, env);
}

/** The browser version, which iPhones use. */
export const buildWeb = () => run('npx quasar build', APP, process.env);
