/**
 * Streaming audio mixer. Works in short chunks so a ten minute vlog never sits in memory,
 * and both the preview and the export listen to the same mix.
 */
import { ALL_FORMATS, AudioBufferSink, BlobSource, Input, type WrappedAudioBuffer } from 'mediabunny';
import type { MediaLoader } from './frames';
import { layout, totalDuration } from './timeline';
import type { ProjectDoc } from './types';

export const RATE = 48000;
type Stereo = [Float32Array, Float32Array];

export interface Voice {
  key: string;
  mediaId: string;
  start: number; // timeline seconds
  end: number;
  in: number; // source seconds at `start`
  speed: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}

const DECLICK = 0.005;

/** Everything audible, as a flat list. */
export function voices(doc: ProjectDoc): Voice[] {
  const end = totalDuration(doc);
  const out: Voice[] = [];
  for (const { clip, start, end: stop } of layout(doc.clips)) {
    if (!doc.media[clip.mediaId]?.hasAudio || clip.volume <= 0) continue;
    out.push({ key: clip.id, mediaId: clip.mediaId, start, end: stop, in: clip.in, speed: clip.speed, volume: clip.volume, fadeIn: DECLICK, fadeOut: DECLICK });
  }
  for (const a of doc.audio) {
    if (a.start >= end || a.volume <= 0) continue;
    const stop = Math.min(end, a.start + a.out - a.in);
    out.push({ key: a.id, mediaId: a.mediaId, start: a.start, end: stop, in: a.in, speed: 1, volume: a.volume, fadeIn: Math.max(DECLICK, a.fadeIn), fadeOut: Math.max(DECLICK, a.fadeOut) });
  }
  return out;
}

export function gainAt(v: Voice, t: number): number {
  const up = Math.min(1, (t - v.start) / v.fadeIn);
  const down = Math.min(1, (v.end - t) / v.fadeOut);
  return v.volume * Math.max(0, Math.min(up, down));
}

/** Leaves normal levels alone and rounds off peaks instead of letting them crackle. */
export function softClip(x: number): number {
  const a = Math.abs(x);
  if (a <= 0.8) return x;
  return Math.sign(x) * (0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2));
}

/** A run of source samples starting at `start` seconds. */
export interface Window {
  start: number;
  rate: number;
  data: Stereo;
}

/** Add one voice into the chunk that begins at t0, reading the source with cubic interpolation. */
export function addVoice(out: Stereo, t0: number, v: Voice, win: Window): void {
  const n = out[0].length;
  const first = Math.max(0, Math.ceil((v.start - t0) * RATE));
  const last = Math.min(n, Math.ceil((v.end - t0) * RATE));
  for (let c = 0; c < 2; c++) {
    const src = win.data[c]!;
    const dst = out[c]!;
    const at = (i: number) => src[i] ?? 0;
    for (let i = first; i < last; i++) {
      const t = t0 + i / RATE;
      const pos = (v.in + (t - v.start) * v.speed - win.start) * win.rate;
      const k = Math.floor(pos);
      const f = pos - k;
      const [a, b, d, e] = [at(k - 1), at(k), at(k + 1), at(k + 2)];
      const s = b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)));
      dst[i]! += s * gainAt(v, t);
    }
  }
}

function toStereo(buffer: AudioBuffer): Stereo {
  const ch = (i: number) => buffer.getChannelData(i);
  if (buffer.numberOfChannels === 1) return [ch(0), ch(0)];
  if (buffer.numberOfChannels < 6) return [ch(0), ch(1)];
  // 5.1: fold centre and surrounds in, otherwise speech disappears.
  const mix = (front: number, back: number) => ch(front).map((x, i) => 0.6 * (x + 0.707 * ch(2)[i]! + 0.707 * ch(back)[i]!));
  return [mix(0, 4), mix(1, 5)];
}

class SourceReader {
  private it: AsyncGenerator<WrappedAudioBuffer, void, unknown> | null = null;
  private blocks: { start: number; rate: number; data: Stereo }[] = [];
  private done = false;

  private constructor(
    private input: Input,
    private sink: AudioBufferSink,
  ) {}

  static async open(blob: Blob): Promise<SourceReader | null> {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await input.getPrimaryAudioTrack();
    if (track && (await track.canDecode())) return new SourceReader(input, new AudioBufferSink(track));
    input.dispose();
    return null;
  }

  async read(from: number, to: number): Promise<Window> {
    const pad = 0.002;
    from = Math.max(0, from - pad);
    to += pad;
    const end = () => {
      const b = this.blocks[this.blocks.length - 1];
      return b ? b.start + b.data[0].length / b.rate : -1;
    };
    const head = this.blocks[0]?.start ?? Infinity;
    if (!this.it || from < head - 1e-3 || (from > end() + 0.5 && !this.done)) {
      await this.it?.return();
      this.blocks = [];
      this.done = false;
      this.it = this.sink.buffers(from);
    }
    while (!this.done && end() < to) {
      const { value } = await this.it.next().catch((e: unknown) => {
        this.it = null; // the next read starts afresh instead of taking this for the end of the sound
        throw e;
      });
      if (!value) this.done = true;
      else this.blocks.push({ start: value.timestamp, rate: value.buffer.sampleRate, data: toStereo(value.buffer) });
    }
    // Keep one spare block behind so small overlaps between chunks do not cause a seek.
    while (this.blocks.length > 2 && this.blocks[1]!.start + this.blocks[1]!.data[0].length / this.blocks[1]!.rate < from) this.blocks.shift();
    const rate = this.blocks[0]?.rate ?? RATE;
    const n = Math.ceil((to - from) * rate) + 4;
    const data: Stereo = [new Float32Array(n), new Float32Array(n)];
    const start = Math.floor(from * rate) / rate;
    for (const b of this.blocks) {
      const at = Math.round((b.start - start) * rate);
      const skip = Math.max(0, -at);
      const len = Math.min(b.data[0].length - skip, n - Math.max(0, at));
      if (len <= 0) continue;
      for (let c = 0; c < 2; c++) data[c]!.set(b.data[c]!.subarray(skip, skip + len), Math.max(0, at));
    }
    return { start, rate, data };
  }

  close() {
    void this.it?.return();
    this.input.dispose();
  }
}

export class Mixer {
  private readers = new Map<string, Promise<SourceReader | null>>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(private load: MediaLoader) {}

  /**
   * One chunk at a time. After a jump, the chunk from before it can still be loading. Both use the same readers, and mixing the
   * two made a reader believe its sound had ended, which silenced it for the rest of the video.
   */
  chunk(doc: ProjectDoc, t0: number, frames: number): Promise<Stereo> {
    const next = this.last.then(() => this.mix(doc, t0, frames));
    this.last = next.catch(() => {});
    return next;
  }

  private async mix(doc: ProjectDoc, t0: number, frames: number): Promise<Stereo> {
    const out: Stereo = [new Float32Array(frames), new Float32Array(frames)];
    const t1 = t0 + frames / RATE;
    const all = voices(doc);
    for (const v of all) {
      if (v.end <= t0 || v.start >= t1) continue;
      const reader = await this.reader(v);
      if (!reader) continue;
      const at = (t: number) => v.in + (t - v.start) * v.speed;
      const win = await reader.read(at(Math.max(t0, v.start)), at(Math.min(t1, v.end)));
      addVoice(out, t0, v, win);
    }
    for (const c of out) for (let i = 0; i < c.length; i++) c[i] = softClip(c[i]!);
    // Open what comes next, so a slow file does not leave a gap, and close sources we have moved past.
    const soon = all.filter((v) => v.end > t0 - 1 && v.start < t1 + 5);
    for (const v of soon) void this.reader(v);
    const near = new Set(soon.map((v) => `${v.key}:${v.mediaId}`));
    for (const [key, r] of this.readers) {
      if (near.has(key)) continue;
      this.readers.delete(key);
      void r.then((x) => x?.close());
    }
    return out;
  }

  private reader(v: Voice) {
    const key = `${v.key}:${v.mediaId}`;
    let r = this.readers.get(key);
    if (!r) {
      r = this.load(v.mediaId)
        .then((b) => (b ? SourceReader.open(b) : null))
        .catch((e: unknown) => {
          console.warn('Sound could not be opened, trying again', e);
          this.readers.delete(key);
          return null;
        });
      this.readers.set(key, r);
    }
    return r;
  }

  dispose() {
    for (const r of this.readers.values()) void r.then((x) => x?.close());
    this.readers.clear();
  }
}
