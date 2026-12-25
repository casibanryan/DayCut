import { Capacitor, registerPlugin } from '@capacitor/core';
import { ALL_FORMATS, AudioBufferSink, BlobSource, CanvasSink, Input } from 'mediabunny';
import { reactive } from 'vue';
import { uid } from '../engine/timeline';
import type { MediaRef } from '../engine/types';
import { mediaDb } from './db';

const cache = new Map<string, Promise<Blob | null>>();

export function loadMedia(id: string): Promise<Blob | null> {
  let p = cache.get(id);
  if (!p) {
    p = mediaDb.get(id);
    cache.set(id, p);
    void p.then((b) => b ?? cache.delete(id));
  }
  return p;
}

export async function removeMedia(id: string) {
  cache.delete(id);
  await mediaDb.remove(id);
}

function toJpeg(image: CanvasImageSource, w: number, h: number, side: number): string {
  const scale = Math.min(1, side / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

interface AudioPickerPlugin {
  pick(): Promise<{ path?: string; name: string; type: string }>;
  clear(): Promise<void>;
}
/** Our own Android plugin, see AudioPickerPlugin.java. */
const AudioPicker = registerPlugin<AudioPickerPlugin>('AudioPicker');
export const hasAudioPicker = Capacitor.isPluginAvailable('AudioPicker');

/** The song the user picks, starting in their downloads, or null when they go back. */
export async function pickAudio(): Promise<File | null> {
  const { path, name, type } = await AudioPicker.pick();
  if (!path) return null;
  try {
    const blob = await (await fetch(Capacitor.convertFileSrc(path))).blob();
    return new File([await blob.arrayBuffer()], name, { type });
  } finally {
    void AudioPicker.clear();
  }
}

/** Copies a picked file into the app's own storage and reads what the editor needs to know. */
export async function importFile(file: File, want: 'visual' | 'audio' = 'visual'): Promise<MediaRef> {
  const ref: MediaRef = { id: uid(), name: file.name || 'Clip', kind: 'image', duration: 0, width: 0, height: 0, hasAudio: false };
  if (file.type.startsWith('image/') && want === 'visual') {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
      throw new Error(`${ref.name} is not a photo this phone can open`);
    });
    Object.assign(ref, { width: bmp.width, height: bmp.height });
    bmp.close();
  } else {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      const video = await input.getPrimaryVideoTrack();
      const audio = await input.getPrimaryAudioTrack();
      const audioOk = !!audio && (await audio.canDecode());
      if (want === 'visual') {
        if (!video) throw new Error(`${ref.name} has no picture. Add it with Music instead.`);
        if (!(await video.canDecode())) throw new Error(`This phone cannot play the format of ${ref.name}`);
        Object.assign(ref, { kind: 'video', duration: await video.computeDuration(), width: await video.getDisplayWidth(), height: await video.getDisplayHeight(), hasAudio: audioOk });
      } else {
        if (!audioOk) throw new Error(`${ref.name} has no sound this phone can play`);
        Object.assign(ref, { kind: 'audio', duration: await audio.computeDuration(), hasAudio: true });
      }
    } catch (e) {
      if (e instanceof Error && e.message.includes(ref.name)) throw e;
      throw new Error(`${ref.name} could not be read`, { cause: e });
    } finally {
      input.dispose();
    }
  }
  try {
    await mediaDb.put(ref.id, file);
  } catch (e) {
    throw new Error('There is not enough free space on this phone', { cause: e });
  }
  void navigator.storage?.persist?.(); // ask the system not to clear our clips
  return ref;
}

export interface Strip {
  step: number;
  images: string[];
}
const strips = reactive(new Map<string, Strip>());
const waves = reactive(new Map<string, { perSecond: number; peaks: number[] }>());
const started = new Set<string>();

/** Small stills along the clip. Fills in while you work. */
export function thumbnails(media: MediaRef): Strip | undefined {
  if (!started.has(media.id)) {
    started.add(media.id);
    void buildStrip(media).catch((e) => console.warn('No thumbnails for', media.name, e));
  }
  return strips.get(media.id);
}

async function buildStrip(media: MediaRef) {
  const blob = await loadMedia(media.id);
  if (!blob) return;
  if (media.kind === 'image') {
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    strips.set(media.id, { step: 1, images: [toJpeg(bmp, bmp.width, bmp.height, 160)] });
    bmp.close();
    return;
  }
  const count = Math.max(1, Math.min(80, Math.ceil(media.duration)));
  const step = media.duration / count;
  strips.set(media.id, { step, images: [] });
  const strip = strips.get(media.id)!;
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return;
    const sink = new CanvasSink(track, { height: 112, poolSize: 1 });
    const start = await track.getFirstTimestamp();
    const times = Array.from({ length: count }, (_, i) => Math.max(start, i * step));
    for await (const f of sink.canvasesAtTimestamps(times)) strip.images.push(f ? toJpeg(f.canvas, f.canvas.width, f.canvas.height, 160) : (strip.images.at(-1) ?? ''));
  } finally {
    input.dispose();
  }
}

export function waveform(media: MediaRef) {
  const key = `w:${media.id}`;
  if (!started.has(key)) {
    started.add(key);
    void buildWave(media).catch((e) => console.warn('No waveform for', media.name, e));
  }
  return waves.get(media.id);
}

async function buildWave(media: MediaRef) {
  const blob = await loadMedia(media.id);
  if (!blob) return;
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return;
    const perSecond = 20;
    const peaks = new Array<number>(Math.ceil(media.duration * perSecond) + 1).fill(0);
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) {
      const d = buffer.getChannelData(0);
      for (let i = 0; i < d.length; i += 8) {
        const k = Math.floor((timestamp + i / buffer.sampleRate) * perSecond);
        if (k >= 0 && k < peaks.length) peaks[k] = Math.max(peaks[k]!, Math.abs(d[i]!));
      }
    }
    waves.set(media.id, { perSecond, peaks });
  } finally {
    input.dispose();
  }
}
