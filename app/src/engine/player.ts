import { FrameProvider, type MediaLoader } from './frames';
import { Mixer, RATE } from './mixer';
import { Renderer } from './renderer';
import { totalDuration } from './timeline';
import type { FilterPreset, ProjectDoc } from './types';

const CHUNK = 0.4;
const AHEAD = 3; // enough for a slow phone to open the next clip; every edit and jump stops playback first

/** Live preview. The audio clock leads and the picture follows, so sound never stutters. */
export class Player {
  time = 0;
  playing = false;
  filters: FilterPreset[] = [];
  muted = false;
  onTime: (t: number) => void = () => {};
  onStop: () => void = () => {};

  private renderer: Renderer;
  private mixer: Mixer;
  private audio: AudioContext | null = null;
  private nodes = new Set<AudioBufferSourceNode>();
  private run = 0;
  private busy = false;
  private again = false;
  private disposed = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private doc: () => ProjectDoc,
    load: MediaLoader,
  ) {
    this.renderer = new Renderer(new FrameProvider(load, 1280));
    this.mixer = new Mixer(load);
  }

  /** Redraw the current moment. Calls made while a frame is decoding collapse into one. */
  async draw(): Promise<void> {
    if (this.disposed) return;
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    try {
      do {
        this.again = false;
        await this.renderer.render(this.canvas.getContext('2d')!, this.doc(), this.time, this.filters);
      } while (this.again && !this.disposed);
    } finally {
      this.busy = false;
    }
  }

  seek(t: number) {
    const was = this.playing;
    if (was) this.pause();
    this.time = Math.max(0, Math.min(t, totalDuration(this.doc())));
    this.onTime(this.time);
    void this.draw();
  }

  async play(): Promise<void> {
    const end = totalDuration(this.doc());
    if (this.playing || end <= 0) return;
    if (this.time >= end - 0.05) this.time = 0;
    this.playing = true;
    const run = ++this.run;
    this.audio ??= new AudioContext({ sampleRate: RATE, latencyHint: 'playback' });
    await this.audio.resume(); // must follow the tap, or iPhone keeps it muted
    const from = this.time;
    const first = await this.buffer(from);
    if (run !== this.run) return;
    const t0 = this.audio.currentTime + 0.08;
    this.schedule(first, t0);
    void this.feed(run, from, t0);

    const latency = this.audio.outputLatency || 0;
    const tick = async () => {
      if (run !== this.run || this.disposed) return;
      const t = from + Math.max(0, this.audio!.currentTime - t0 - latency);
      const stop = totalDuration(this.doc());
      this.time = Math.min(t, stop);
      this.onTime(this.time);
      await this.draw();
      if (run !== this.run) return;
      if (t >= stop) {
        this.pause();
        return;
      }
      requestAnimationFrame(() => void tick());
    };
    requestAnimationFrame(() => void tick());
  }

  private async feed(run: number, from: number, t0: number) {
    for (let at = CHUNK; run === this.run && from + at < totalDuration(this.doc()); at += CHUNK) {
      const buffer = await this.buffer(from + at);
      if (run !== this.run) return;
      this.schedule(buffer, t0 + at);
      const wait = t0 + at - this.audio!.currentTime - AHEAD;
      if (wait > 0) await new Promise((r) => setTimeout(r, wait * 1000));
    }
  }

  private async buffer(t: number): Promise<AudioBuffer> {
    const n = Math.round(CHUNK * RATE);
    const b = this.audio!.createBuffer(2, n, RATE);
    if (this.muted) return b;
    try {
      const data = await this.mixer.chunk(this.doc(), t, n);
      b.getChannelData(0).set(data[0]);
      b.getChannelData(1).set(data[1]);
    } catch (e) {
      console.warn('No sound at', t, e); // a short gap, instead of silence until the end
    }
    return b;
  }

  private schedule(buffer: AudioBuffer, at: number) {
    const ctx = this.audio!;
    const late = Math.max(0, ctx.currentTime - at);
    if (late >= buffer.duration) return;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    node.onended = () => this.nodes.delete(node);
    this.nodes.add(node);
    node.start(at + late, late);
  }

  pause() {
    if (!this.playing) return;
    this.run++;
    this.playing = false;
    for (const n of this.nodes) n.stop();
    this.nodes.clear();
    this.onStop();
  }

  dispose() {
    this.pause();
    this.disposed = true;
    this.renderer.dispose();
    this.mixer.dispose();
    void this.audio?.close();
  }
}
