/**
 * Decoded frames on demand. The look-ahead design comes from OpenCut classic's video cache (MIT),
 * reduced to one decoder per clip and changed to pick frames by timestamp, so phone footage with
 * a variable frame rate stays exact.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input, type WrappedCanvas } from 'mediabunny';
import type { Clip, MediaRef } from './types';

export type MediaLoader = (mediaId: string) => Promise<Blob | null>;

export interface Picture {
  image: CanvasImageSource;
  width: number;
  height: number;
}

const FORWARD_LIMIT = 2; // seconds to decode through before seeking is cheaper

class ClipDecoder {
  private it: AsyncGenerator<WrappedCanvas, void, unknown> | null = null;
  private cur: WrappedCanvas | null = null;
  private next: WrappedCanvas | null = null;
  private from = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  private constructor(
    private input: Input,
    private sink: CanvasSink,
  ) {}

  static async open(blob: Blob, maxSide: number): Promise<ClipDecoder> {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error('This phone cannot decode this video');
      const w = await track.getDisplayWidth();
      const h = await track.getDisplayHeight();
      const scale = Math.min(1, maxSide / Math.max(w, h));
      const sink = new CanvasSink(track, {
        width: Math.max(2, Math.round(w * scale)),
        height: Math.max(2, Math.round(h * scale)),
        fit: 'fill',
        poolSize: 3,
      });
      return new ClipDecoder(input, sink);
    } catch (e) {
      input.dispose();
      throw e;
    }
  }

  frame(t: number): Promise<WrappedCanvas | null> {
    const run = this.queue.then(() => (this.closed ? null : this.resolve(t)));
    this.queue = run.catch(() => {});
    return run;
  }

  private async resolve(t: number): Promise<WrappedCanvas | null> {
    if (this.it && this.cur && t >= this.from && t < this.cur.timestamp + FORWARD_LIMIT) {
      while (this.next && this.next.timestamp <= t + 1e-4) {
        this.cur = this.next;
        this.next = (await this.it.next()).value ?? null;
      }
      this.from = Math.min(t, this.cur.timestamp);
      return this.cur;
    }
    // Past the last frame: keep showing it.
    if (this.it && this.cur && !this.next && t >= this.cur.timestamp) return this.cur;
    await this.it?.return();
    this.it = this.sink.canvases(t);
    this.cur = (await this.it.next()).value ?? null;
    this.next = this.cur ? ((await this.it.next()).value ?? null) : null;
    this.from = this.cur ? Math.min(t, this.cur.timestamp) : t;
    return this.cur;
  }

  close() {
    this.closed = true;
    void this.queue.then(async () => {
      await this.it?.return();
      this.input.dispose();
    });
  }
}

export class FrameProvider {
  private decoders = new Map<string, Promise<ClipDecoder>>();
  private images = new Map<string, Promise<Picture | null>>();

  constructor(
    private load: MediaLoader,
    private maxSide: number,
  ) {}

  async get(clip: Clip, media: MediaRef, t: number): Promise<Picture | null> {
    if (media.kind === 'image') return this.image(media.id);
    try {
      const wrapped = await (await this.decoder(clip.id, media.id)).frame(t);
      return wrapped && { image: wrapped.canvas, width: wrapped.canvas.width, height: wrapped.canvas.height };
    } catch (e) {
      console.warn('No frame for', media.name, e);
      return null;
    }
  }

  private decoder(clipId: string, mediaId: string) {
    const key = `${clipId}:${mediaId}`;
    let d = this.decoders.get(key);
    if (!d) {
      d = this.load(mediaId).then((blob) => {
        if (!blob) throw new Error('File is not on this phone');
        return ClipDecoder.open(blob, this.maxSide);
      });
      d.catch(() => {});
      this.decoders.set(key, d);
    }
    return d;
  }

  private image(mediaId: string) {
    let p = this.images.get(mediaId);
    if (!p) {
      p = this.load(mediaId).then(async (blob) => {
        if (!blob) return null;
        const full = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        const scale = Math.min(1, this.maxSide / Math.max(full.width, full.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(full.width * scale));
        canvas.height = Math.max(1, Math.round(full.height * scale));
        canvas.getContext('2d')!.drawImage(full, 0, 0, canvas.width, canvas.height);
        full.close();
        return { image: canvas, width: canvas.width, height: canvas.height };
      });
      p = p.catch(() => null);
      this.images.set(mediaId, p);
    }
    return p;
  }

  /** Phones allow only a few video decoders at once, so close the ones we are not near. */
  keepOnly(clips: Clip[]) {
    const keys = new Set(clips.map((c) => `${c.id}:${c.mediaId}`));
    const media = new Set(clips.map((c) => c.mediaId));
    for (const [key, d] of this.decoders) {
      if (keys.has(key)) continue;
      this.decoders.delete(key);
      d.then((x) => x.close()).catch(() => {});
    }
    for (const id of this.images.keys()) if (!media.has(id)) this.images.delete(id);
  }

  dispose() {
    this.keepOnly([]);
  }
}
