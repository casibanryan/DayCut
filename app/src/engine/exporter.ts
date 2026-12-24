/** Renders the project to a video file on the phone. Pipeline modelled on OpenCut classic (MIT). */
import {
  AudioBufferSource,
  canEncodeAudio,
  canEncodeVideo,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  WebMOutputFormat,
  type StreamTargetChunk,
} from 'mediabunny';
import { FrameProvider, type MediaLoader } from './frames';
import { Mixer, RATE, voices } from './mixer';
import { Renderer } from './renderer';
import { frameSize, structuredCloneSafe, totalDuration } from './timeline';
import type { FilterPreset, ProjectDoc } from './types';

export interface ExportOptions {
  shortSide: number;
  fps: number;
  filters: FilterPreset[];
  signal: AbortSignal;
  onProgress: (p: number) => void;
}

export interface ExportResult {
  blob: Blob;
  extension: 'mp4' | 'webm';
  width: number;
  height: number;
}

/**
 * Collects the output as Blob pieces, which the system can keep on disk, instead of one huge array.
 * The muxer goes back to patch a few header bytes at the end; those are laid over when joining.
 */
export class BlobWriter {
  private parts: Blob[] = [];
  private patches: { at: number; data: Uint8Array<ArrayBuffer> }[] = [];
  private size = 0;

  readonly stream = new WritableStream<StreamTargetChunk>({
    write: ({ data, position }) => {
      if (position === this.size) {
        this.parts.push(new Blob([data]));
        this.size += data.byteLength;
      } else if (position + data.byteLength <= this.size) this.patches.push({ at: position, data: data.slice() });
      else throw new Error('Unexpected gap in the video file');
    },
  });

  finish(type: string): Blob {
    let file = new Blob(this.parts);
    for (const p of this.patches) file = new Blob([file.slice(0, p.at), p.data, file.slice(p.at + p.data.byteLength)]);
    return new Blob([file], { type });
  }
}

export async function exportVideo(source: ProjectDoc, load: MediaLoader, o: ExportOptions): Promise<ExportResult> {
  const doc = structuredCloneSafe(source); // later edits must not leak into a running export
  const duration = totalDuration(doc);
  if (duration <= 0) throw new Error('Add a clip before exporting');
  const { width, height } = frameSize(doc, o.shortSide);

  const mp4 = await canEncodeVideo('avc', { width, height, quality: new Quality('high') });
  if (!mp4 && !(await canEncodeVideo('vp9', { width, height, quality: new Quality('high') })))
    throw new Error(`This phone cannot make a ${o.shortSide}p video. Pick a smaller size.`);
  if (mp4 && !(await canEncodeAudio('aac'))) (await import('@mediabunny/aac-encoder')).registerAacEncoder();

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const longest = Math.max(width, height);
  // Decode above the output size so cropped clips keep detail.
  const renderer = new Renderer(new FrameProvider(load, Math.min(3840, Math.round(longest * 1.5))));
  const mixer = new Mixer(load);
  const writer = new BlobWriter();
  const output = new Output({
    format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(),
    target: new StreamTarget(writer.stream, { chunked: true, chunkSize: 4 * 2 ** 20 }),
  });
  const video = new CanvasSource(canvas, { codec: mp4 ? 'avc' : 'vp9', quality: new Quality('high'), keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: o.fps });
  const audio = voices(doc).length ? new AudioBufferSource({ codec: mp4 ? 'aac' : 'opus', bitrate: 192_000 }) : null;
  if (audio) output.addAudioTrack(audio);

  try {
    await output.start();
    const frames = Math.max(1, Math.round(duration * o.fps));
    const samples = Math.round((frames / o.fps) * RATE);
    let written = 0;
    for (let i = 0; i < frames; i++) {
      o.signal.throwIfAborted();
      const t = i / o.fps;
      while (audio && written < samples && written / RATE < t + 0.5) {
        const n = Math.min(RATE, samples - written);
        const data = await mixer.chunk(doc, written / RATE, n);
        const b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE });
        b.getChannelData(0).set(data[0]);
        b.getChannelData(1).set(data[1]);
        await audio.add(b);
        written += n;
      }
      await renderer.render(ctx, doc, t, o.filters);
      await video.add(t, 1 / o.fps);
      o.onProgress((i + 1) / frames);
    }
    await output.finalize();
  } catch (e) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {});
    throw e;
  } finally {
    renderer.dispose();
    mixer.dispose();
  }
  return { blob: writer.finish(mp4 ? 'video/mp4' : 'video/webm'), extension: mp4 ? 'mp4' : 'webm', width, height };
}
