/** Updating a test build from the computer that runs "npm run qr". Store builds do not have the Updater plugin. */
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';

interface UpdaterPlugin {
  info(): Promise<{ version: string; build: number; allowed: boolean }>;
  scan(): Promise<{ text: string }>;
  allow(): Promise<void>;
  openAppSettings(): Promise<void>;
  install(o: { url: string }): Promise<void>;
  cancel(): Promise<void>;
  addListener(event: 'progress', listener: (e: { percent: number }) => void): Promise<{ remove(): Promise<void> }>;
}

/** Our own Android plugin, see UpdaterPlugin.java. */
export const Updater = registerPlugin<UpdaterPlugin>('Updater');
export const canUpdate = Capacitor.isPluginAvailable('Updater');

export interface Build {
  version: string;
  /** Build time in minutes since 1970. */
  build: number;
  size: number;
}

/** The address of the app when this is the code npm run qr shows, otherwise null. */
export function parseCode(text: string): string | null {
  try {
    const url = new URL(text.trim());
    return /^https?:$/.test(url.protocol) && url.pathname === '/daycut' ? `${url.origin}/daycut.apk` : null;
  } catch {
    return null;
  }
}

export function parseBuild(raw: unknown): Build {
  const b = raw as Partial<Build & { app: string }> | null;
  if (b?.app !== 'daycut' || typeof b.version !== 'string' || !Number.isInteger(b.build) || !Number.isInteger(b.size)) throw new Error('Not a DayCut build');
  return { version: b.version, build: b.build!, size: b.size! };
}

export const compareBuilds = (offered: number, installed: number): 'newer' | 'same' | 'older' =>
  offered > installed ? 'newer' : offered === installed ? 'same' : 'older';

/** Builds from before this feature all have number 1, which holds no date. */
export const buildDate = (build: number) =>
  build > 1e6 ? new Date(build * 60_000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';

export async function fetchBuild(apkUrl: string): Promise<Build> {
  const r = await CapacitorHttp.get({ url: apkUrl.replace(/\.apk$/, '.json'), responseType: 'json', connectTimeout: 8000, readTimeout: 8000 });
  if (r.status !== 200) throw new Error(`Status ${r.status}`);
  return parseBuild(typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
}

const MESSAGES: Record<string, string> = {
  NOT_DAYCUT: 'The downloaded file is not DayCut, so it was not installed.',
  OTHER_KEY:
    'This version was built on a different computer, so it cannot replace the one you have. Use the computer that built your current version. Do not remove DayCut to get around this: that deletes the projects and clips on this phone.',
  NOT_NEWER: 'The downloaded version is not newer than yours, so it was not installed.',
  DOWNLOAD: 'The update could not be downloaded. Check that the phone is on the same Wi-Fi and npm run qr is still running. Nothing has changed on this phone.',
};
export const errorCode = (e: unknown) => (e as { code?: string } | null)?.code ?? '';
export const updateError = (e: unknown) => MESSAGES[errorCode(e)] ?? MESSAGES.DOWNLOAD!;
