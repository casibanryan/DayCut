import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyDoc, makeClip } from '../src/engine/timeline';
import type { MediaRef } from '../src/engine/types';

let failAt = -1;
vi.mock('mediabunny', () => ({
  ALL_FORMATS: [],
  BlobSource: class {},
  Input: class {
    getPrimaryAudioTrack = async () => ({ canDecode: async () => true });
    dispose() {}
  },
  /** A minute of constant sound in blocks of 0.1 s, read as slowly as a phone would. */
  AudioBufferSink: class {
    async *buffers(from: number) {
      for (let i = Math.floor(from * 10); i < 600; i++) {
        await new Promise((r) => setTimeout(r, 0));
        if (i === failAt) {
          failAt = -1;
          throw new Error('decoder lost');
        }
        yield { timestamp: i / 10, buffer: { sampleRate: 48000, numberOfChannels: 1, getChannelData: () => new Float32Array(4800).fill(0.5) } };
      }
    }
  },
}));
const { Mixer } = await import('../src/engine/mixer');

const media = (id: string, kind: MediaRef['kind']): MediaRef => ({ id, name: id, kind, duration: 60, width: 1, height: 1, hasAudio: kind === 'audio' });
const doc = emptyDoc();
doc.media = { v: media('v', 'video'), m: media('m', 'audio') };
doc.clips = [makeClip(doc.media.v!)];
doc.audio = [{ id: 'a', mediaId: 'm', start: 0, in: 0, out: 60, volume: 1, fadeIn: 0, fadeOut: 0 }];

const N = 9600;
const middle = (d: [Float32Array, Float32Array]) => d[0][N / 2];
const mixer = () => new Mixer(async () => new Blob());
beforeEach(() => (failAt = -1));

describe('music while playing', () => {
  it('keeps playing after a jump while the previous part is still loading', async () => {
    for (const to of [5, 20, 40]) {
      const m = mixer();
      await m.chunk(doc, 10, N);
      const before = m.chunk(doc, 30, N);
      const after = m.chunk(doc, to, N);
      await before;
      expect(middle(await after)).toBeCloseTo(0.5);
      for (let i = 1; i < 6; i++) expect(middle(await m.chunk(doc, to + i * 0.2, N))).toBeCloseTo(0.5);
    }
  });
  it('comes back after one part fails to load', async () => {
    const m = mixer();
    await m.chunk(doc, 0, N);
    failAt = 5;
    await expect(m.chunk(doc, 0.4, N)).rejects.toThrow('decoder lost');
    expect(middle(await m.chunk(doc, 0.6, N))).toBeCloseTo(0.5);
  });
});
