import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyDoc, musicCredit } from '../src/engine/timeline';
import type { AudioItem, MediaRef } from '../src/engine/types';

const store = new Map<string, unknown>();
vi.mock('../src/services/db', () => ({ kv: { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => void store.set(k, v) } }));
const imported = vi.fn(async (f: File) => ({ id: 'x', name: f.name, kind: 'audio', duration: 9, width: 0, height: 0, hasAudio: true, size: f.size }));
vi.mock('../src/services/media', () => ({ importFile: (f: File) => imported(f) }));
const { importTrack, loadTracks, ncsCredit, parseTracks, searchTracks, SITES, songName } = await import('../src/services/music');

const raw = [
  { title: 'Old Waltz', filename: 'Old Waltz.mp3', length: '00:01:05', feel: 'Relaxed, Bright', instruments: 'Piano', uploaded: '2010-01-01' },
  { title: 'New Beat', filename: 'New Beat.mp3', length: '00:10:00', feel: null, instruments: null, uploaded: '2025-01-01' },
  { title: 'Endless', filename: 'Endless.mp3', length: '00:48:36', feel: 'Calming', instruments: '', uploaded: '2026-01-02' },
  { title: 'Broken', filename: '', length: '', feel: '', instruments: '', uploaded: '2026-01-01' },
];
const track = parseTracks(raw)[1]!;

afterEach(() => {
  vi.unstubAllGlobals();
  imported.mockClear();
  store.clear();
});

describe('track list', () => {
  it('reads newest first and skips unusable entries', () => {
    expect(parseTracks(raw).map((t) => [t.title, t.seconds, t.moods])).toEqual([['New Beat', 600, []], ['Old Waltz', 65, ['Relaxed', 'Bright']]]);
  });
  it('searches title, mood and instrument together with the mood filter', () => {
    const all = parseTracks(raw);
    expect(searchTracks(all, 'piano  BRIGHT', null).map((t) => t.title)).toEqual(['Old Waltz']);
    expect(searchTracks(all, '', 'Relaxed')).toHaveLength(1);
    expect(searchTracks(all, 'beat', 'Relaxed')).toHaveLength(0);
  });
  it('falls back to the last list without a connection', async () => {
    vi.stubGlobal('fetch', async () => Response.json(raw));
    expect(await loadTracks()).toMatchObject({ offline: false, items: { length: 2 } });
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')));
    expect(await loadTracks()).toMatchObject({ offline: true, items: { length: 2 } });
    store.clear();
    await expect(loadTracks()).rejects.toThrow('Check your connection');
  });
});

describe('fetching a track', () => {
  const size = 2.5 * 2 ** 20;
  const serve = async (_url: string, o: { headers: { Range: string } }) => {
    const [from, to] = o.headers.Range.slice(6).split('-').map(Number);
    const end = Math.min(to!, size - 1);
    return new Response(new Uint8Array(end - from! + 1), { status: 206, headers: { 'content-range': `bytes ${from}-${end}/${size}` } });
  };
  it('joins the pieces and adds the credit', async () => {
    vi.stubGlobal('fetch', serve);
    const seen: number[] = [];
    const m = await importTrack(track, new AbortController().signal, (p) => seen.push(p));
    expect(m).toMatchObject({ name: 'Old Waltz', size, credit: { title: 'Old Waltz' } });
    expect(seen).toEqual([0.4, 0.8, 1]);
  });
  it('tries a piece again when the connection drops for a moment', async () => {
    vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal('fetch', (url: string, o: { headers: { Range: string } }) => (++calls === 2 ? Promise.reject(new TypeError('dropped')) : serve(url, o)));
    const song = importTrack(track, new AbortController().signal, () => {});
    await vi.runAllTimersAsync();
    expect(await song).toMatchObject({ size });
    expect(calls).toBe(4);
    vi.useRealTimers();
  });
  it('stores nothing when cancelled or when a piece fails', async () => {
    const job = new AbortController();
    vi.stubGlobal('fetch', serve);
    await expect(importTrack(track, job.signal, () => job.abort())).rejects.toThrow(/abort/i);
    vi.stubGlobal('fetch', async () => new Response('no', { status: 404 }));
    await expect(importTrack(track, new AbortController().signal, () => {})).rejects.toThrow('could not be fetched');
    expect(imported).not.toHaveBeenCalled();
  });
});

it('credits only the free music that is used, each title once', () => {
  const doc = emptyDoc();
  const media = (id: string, credit?: MediaRef['credit']): MediaRef => ({ id, name: id, kind: 'audio', duration: 9, width: 0, height: 0, hasAudio: true, ...(credit ? { credit } : {}) });
  const item = (id: string, mediaId: string): AudioItem => ({ id, mediaId, start: 0, in: 0, out: 9, volume: 1, fadeIn: 0, fadeOut: 0 });
  doc.media = { a: media('a', { title: 'A', source: 'S' }), b: media('b', { title: 'B', source: 'S' }), a2: media('a2', { title: 'A', source: 'S' }), gone: media('gone', { title: 'C', source: 'S' }), own: media('own') };
  doc.audio = [item('1', 'a'), item('2', 'b'), item('3', 'a2'), item('4', 'own')];
  expect(musicCredit(doc)).toBe('Music: "A", "B"\nS');
  doc.audio = [item('4', 'own')];
  expect(musicCredit(doc)).toBe('');
});

describe('songs from other sites', () => {
  it('names the song from the downloaded file', () => {
    expect(songName('Egzod, Neoni - Royalty [NCS Release] (1).mp3')).toBe('Egzod, Neoni - Royalty [NCS Release]');
    expect(songName('happy_day.m4a')).toBe('happy day');
  });
  it('asks for a credit only where the site needs one', () => {
    expect(SITES.map((s) => [s.name, !!s.credit])).toEqual([['NCS', true], ['Pixabay', false]]);
  });
  it('adds the tags NCS wants, once', () => {
    const credit = ncsCredit(' Song: A\nMusic provided by NoCopyrightSounds ');
    expect(credit).toBe('Song: A\nMusic provided by NoCopyrightSounds\n@nocopyrightsounds #ncs');
    expect(ncsCredit(credit)).toBe(credit);
  });
  it('gives a pasted credit back as it is', () => {
    const doc = emptyDoc();
    doc.media = { a: { id: 'a', name: 'a', kind: 'audio', duration: 9, width: 0, height: 0, hasAudio: true, credit: { title: '', source: 'Song: A' } } };
    doc.audio = [{ id: '1', mediaId: 'a', start: 0, in: 0, out: 9, volume: 1, fadeIn: 0, fadeOut: 0 }];
    expect(musicCredit(doc)).toBe('Song: A');
  });
});
