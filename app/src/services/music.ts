/** Free music: the Incompetech library, and sites the user downloads from. Nothing about the user or their project is sent to them. */
import { Browser } from '@capacitor/browser';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { MediaRef } from '../engine/types';
import { kv } from './db';
import { importFile } from './media';

const native = Capacitor.isNativePlatform();
const FILES = 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/';
// The site does not allow calls from other web pages, so the browser version goes through the dev server, see quasar.config.ts.
const INCOMPETECH = native ? 'https://incompetech.com' : '/proxy/incompetech';
const TRACKS_URL = `${INCOMPETECH}/music/royalty-free/pieces.json`;
const PIECE = 2 ** 20;
const DAY = 864e5;
const LONGEST = 600; // seconds; longer tracks are large downloads and no use in a vlog

/** The wording the Incompetech licence page asks for. The titles go in front. */
export const INCOMPETECH_CREDIT = 'Kevin MacLeod (incompetech.com)\nLicensed under Creative Commons: By Attribution 4.0\nhttp://creativecommons.org/licenses/by/4.0/';
export const MOODS = ['Bright', 'Uplifting', 'Relaxed', 'Calming', 'Grooving', 'Bouncy', 'Humorous', 'Epic', 'Driving', 'Mysterious', 'Somber', 'Dark'];

export interface Track {
  title: string;
  file: string;
  seconds: number;
  moods: string[];
  instruments: string;
}

/** A site that opens in the phone's browser, where the user downloads a song. */
export interface Site {
  name: string;
  url: string;
  about: string;
  licence: string;
  /** Set when the site must be credited: a starting text for the song in this file. */
  credit?: (file: string) => string;
}

/** Checked 2026-12-25, see docs/specs/003-current-music.md. Read a site's terms before adding it. */
export const SITES: Site[] = [
  {
    name: 'NCS',
    url: 'https://ncs.io/',
    about: 'Current electronic and pop, popular with creators.',
    licence: 'Free for your own videos when you credit the song. Not for paid ads.',
    credit: (file) => `Song: ${songName(file)}\nMusic provided by NoCopyrightSounds`,
  },
  { name: 'Pixabay', url: 'https://pixabay.com/music/', about: 'A large library in many styles.', licence: 'Free, no credit needed.' },
];

/** The song as a person would write it, from the name of a downloaded file. */
export const songName = (file: string) =>
  file
    .replace(/\.\w{2,4}$/, '')
    .replace(/\s*\(\d+\)$/, '')
    .replace(/_/g, ' ')
    .trim();

/** On TikTok, Reels and Shorts NCS asks for these tags, so they always go with its credit. */
export function ncsCredit(text: string): string {
  const credit = text.trim();
  return /@nocopyrightsounds/i.test(credit) ? credit : `${credit}\n@nocopyrightsounds #ncs`;
}

/** The phone's own browser, because some of these sites refuse to run inside an app. */
export function openSite(site: Site) {
  if (native) void Browser.open({ url: site.url, toolbarColor: '#1f2630' });
  else window.open(site.url, '_blank', 'noopener');
}

export function parseTracks(raw: unknown): Track[] {
  if (!Array.isArray(raw)) throw new Error('Unexpected track list');
  return (raw as Record<string, string | null>[])
    .filter((x) => x.title && x.filename && /^\d+:\d\d:\d\d$/.test(x.length ?? ''))
    .sort((a, b) => (b.uploaded ?? '').localeCompare(a.uploaded ?? ''))
    .map((x) => {
      const [h, m, s] = x.length!.split(':').map(Number);
      return {
        title: x.title!,
        file: x.filename!,
        seconds: h! * 3600 + m! * 60 + s!,
        moods: (x.feel ?? '').split(',').map((f) => f.trim()).filter(Boolean),
        instruments: x.instruments ?? '',
      };
    })
    .filter((t) => t.seconds <= LONGEST);
}

/** Every word must appear somewhere in the title, moods or instruments. */
export function searchTracks(tracks: Track[], query: string, mood: string | null): Track[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return tracks.filter((t) => {
    if (mood && !t.moods.includes(mood)) return false;
    const text = `${t.title} ${t.moods.join(' ')} ${t.instruments}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

async function getJson(url: string): Promise<unknown> {
  if (native) {
    const r = await CapacitorHttp.get({ url, responseType: 'json', connectTimeout: 10_000, readTimeout: 20_000 });
    if (r.status !== 200) throw new Error(`Status ${r.status}`);
    return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  }
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Status ${r.status}`);
  return r.json();
}

async function getPiece(url: string, from: number, to: number): Promise<{ status: number; total: number; data: Uint8Array<ArrayBuffer> }> {
  const headers = { Range: `bytes=${from}-${to}` };
  let status: number;
  let range: string | null | undefined;
  let data: Uint8Array<ArrayBuffer>;
  if (native) {
    const r = await CapacitorHttp.get({ url, headers, responseType: 'arraybuffer', connectTimeout: 10_000, readTimeout: 20_000 });
    status = r.status;
    range = Object.entries(r.headers).find(([k]) => k.toLowerCase() === 'content-range')?.[1];
    data = status < 300 ? Uint8Array.from(atob(r.data as string), (c) => c.charCodeAt(0)) : new Uint8Array();
  } else {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
    status = r.status;
    range = r.headers.get('content-range');
    data = new Uint8Array(await r.arrayBuffer());
  }
  return { status, total: Number(/\/(\d+)$/.exec(range ?? '')?.[1] ?? NaN), data };
}

export interface Loaded<T> {
  items: T[];
  /** The list is the last copy, because the site could not be reached. */
  offline: boolean;
}

async function cached<T>(key: string, maxAge: number, load: () => Promise<T[]>, probe?: () => Promise<unknown>): Promise<Loaded<T>> {
  const old = await kv.get<{ at: number; items: T[] }>(key);
  try {
    if (old && probe && Date.now() - old.at < maxAge) {
      await probe();
      return { items: old.items, offline: false };
    }
    const items = await load();
    await kv.set(key, { at: Date.now(), items });
    return { items, offline: false };
  } catch (e) {
    if (old) return { items: old.items, offline: true };
    throw new Error('The list could not be loaded. Check your connection and try again.', { cause: e });
  }
}

/** The list is about 900 KB, so it is fetched once a day. In between, one byte tells whether there is a connection. */
export const loadTracks = () => cached('music:tracks', DAY, async () => parseTracks(await getJson(TRACKS_URL)), () => getPiece(TRACKS_URL, 0, 0));

export const previewUrl = (t: Track) => FILES + encodeURIComponent(t.file);

/** Phones lose their connection for a moment all the time, so a piece gets three tries before the song is given up. */
async function getSongPiece(url: string, at: number, signal: AbortSignal) {
  for (let attempt = 1; ; attempt++) {
    try {
      const p = await getPiece(url, at, at + PIECE - 1);
      // 200 means the server sent the whole file at once.
      if ((p.status !== 206 && !(p.status === 200 && at === 0)) || !p.data.length) throw new Error(`Status ${p.status}`);
      signal.throwIfAborted();
      return p;
    } catch (e) {
      signal.throwIfAborted();
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, attempt * 1000));
      signal.throwIfAborted();
    }
  }
}

/** Fetches the track in pieces, for progress and cancelling, and stores it like a file picked from the phone. */
export async function importTrack(t: Track, signal: AbortSignal, onProgress: (p: number) => void): Promise<MediaRef> {
  const url = `${INCOMPETECH}/music/royalty-free/mp3-royaltyfree/${encodeURIComponent(t.file)}`;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  let total = Infinity;
  try {
    while (at < total) {
      const p = await getSongPiece(url, at, signal);
      parts.push(p.data);
      at += p.data.length;
      total = p.status === 200 ? at : p.total;
      if (!Number.isFinite(total)) throw new Error('No file size');
      onProgress(at / total);
    }
  } catch (e) {
    signal.throwIfAborted();
    throw new Error(`${t.title} could not be fetched. Check your connection and try again.`, { cause: e });
  }
  const ref = await importFile(new File(parts, t.title, { type: 'audio/mpeg' }), 'audio');
  signal.throwIfAborted(); // a stored copy nobody uses is removed when the editor closes
  return { ...ref, credit: { title: t.title, source: INCOMPETECH_CREDIT } };
}
