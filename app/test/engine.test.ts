import { describe, expect, it } from 'vitest';
import { BlobWriter } from '../src/engine/exporter';
import { addVoice, gainAt, RATE, softClip, voices, type Voice } from '../src/engine/mixer';
import { placeClip } from '../src/engine/renderer';
import {
  clipAt, clipLength, emptyDoc, frameSize, layout, makeClip, moveClip, snap, sourceTime, splitAudio, splitClip, totalDuration, transitionLength, trimAudio, trimClip, withTextsAttached,
} from '../src/engine/timeline';
import type { MediaRef, ProjectDoc, TextItem } from '../src/engine/types';

const video = (id: string, duration: number): MediaRef => ({ id, name: id, kind: 'video', duration, width: 1920, height: 1080, hasAudio: true });
function project(...lengths: number[]): ProjectDoc {
  const doc = emptyDoc();
  lengths.forEach((d, i) => {
    const m = video(`m${i}`, d);
    doc.media[m.id] = m;
    doc.clips.push(makeClip(m));
  });
  return doc;
}
const text = (start: number): TextItem => ({ id: 't', text: 'Hi', start, duration: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', style: 'plain', font: 'clean', anim: 'none' });

describe('cutting', () => {
  it('splits without losing or repeating a moment, also at double speed', () => {
    const doc = project(10);
    doc.clips[0]!.speed = 2;
    expect(totalDuration(doc)).toBe(5);
    splitClip(doc, 2);
    expect(doc.clips.map((c) => [c.in, c.out])).toEqual([[0, 4], [4, 10]]);
    expect(totalDuration(doc)).toBe(5);
  });
  it('refuses to split at the very edge', () => {
    const doc = project(4, 4);
    expect(splitClip(doc, 4.02)).toBeNull();
    expect(doc.clips).toHaveLength(2);
  });
  it('keeps trims inside the source', () => {
    const doc = project(5);
    const c = doc.clips[0]!;
    trimClip(c, doc.media.m0, 'out', 99);
    expect(c.out).toBe(5);
    trimClip(c, doc.media.m0, 'in', 80);
    expect(clipLength(c)).toBeCloseTo(0.1);
  });
  it('lets photos grow from both sides', () => {
    const m: MediaRef = { ...video('p', 0), kind: 'image' };
    const c = makeClip(m);
    trimClip(c, m, 'in', -2);
    expect([c.in, c.out]).toEqual([0, 5]);
  });
  it('trims and splits music', () => {
    const doc = project(20);
    doc.media.s = { ...video('s', 30), kind: 'audio' };
    const a = { id: 'a', mediaId: 's', start: 2, in: 0, out: 10, volume: 1, fadeIn: 1, fadeOut: 1 };
    doc.audio.push(a);
    trimAudio(a, doc.media.s, 'in', 3);
    expect([a.start, a.in]).toEqual([3, 1]);
    trimAudio(a, doc.media.s, 'in', -5);
    expect([a.start, a.in]).toEqual([2, 0]);
    const right = splitAudio(doc, 'a', 6)!;
    expect([a.out, right.start, right.in, right.out, a.fadeOut, right.fadeIn]).toEqual([4, 6, 4, 10, 0, 0]);
  });
});

describe('timeline', () => {
  it('finds the clip and source time under the playhead', () => {
    const doc = project(3, 4);
    const placed = layout(doc.clips);
    expect(clipAt(placed, 3)!.index).toBe(1);
    expect(clipAt(placed, 7)!.index).toBe(1);
    expect(sourceTime(placed[1]!, 5)).toBe(2);
  });
  it('keeps text on the same moment when clips move or shrink', () => {
    const doc = project(3, 4);
    doc.texts.push(text(4));
    withTextsAttached(doc, () => moveClip(doc, doc.clips[1]!.id, 0));
    expect(doc.texts[0]!.start).toBe(1);
    withTextsAttached(doc, () => (doc.clips[0]!.speed = 2));
    expect(doc.texts[0]!.start).toBe(0.5);
  });
  it('snaps only when close', () => {
    expect(snap(4.95, [0, 5, 5.2], 0.1)).toBe(5);
    expect(snap(4.5, [0, 5], 0.1)).toBe(4.5);
  });
  it('limits transitions to half a clip', () => {
    const doc = project(3, 1);
    doc.clips[1]!.transition = { type: 'dissolve', duration: 2 };
    expect(transitionLength(layout(doc.clips), 1)).toBe(0.5);
  });
});

describe('frame', () => {
  it('uses even sizes', () => {
    const doc = project(1);
    expect(frameSize(doc, 1080)).toEqual({ width: 1080, height: 1920 });
    doc.ratio = '4:5';
    expect(frameSize(doc, 1080)).toEqual({ width: 1080, height: 1350 });
    doc.ratio = 'original';
    expect(frameSize(doc, 720)).toEqual({ width: 1280, height: 720 });
  });
  it('fits, fills and turns', () => {
    const c = makeClip(video('a', 1));
    expect(placeClip(c, 1920, 1080, 1080, 1920)).toEqual({ x: 0, y: 656.25, w: 1080, h: 607.5 });
    expect(placeClip({ ...c, fit: 'fill' }, 1920, 1080, 1080, 1920).h).toBe(1920);
    expect(placeClip({ ...c, rotate: 90 }, 1920, 1080, 1080, 1920)).toEqual({ x: 0, y: 0, w: 1080, h: 1920 });
  });
});

describe('sound', () => {
  const v: Voice = { key: 'k', mediaId: 'm', start: 1, end: 3, in: 0, speed: 1, volume: 0.5, fadeIn: 0.5, fadeOut: 0.5 };
  it('fades and stops at the edges', () => {
    expect([gainAt(v, 1), gainAt(v, 1.25), gainAt(v, 2), gainAt(v, 3)]).toEqual([0, 0.25, 0.5, 0]);
  });
  it('resamples 44.1 kHz to the right pitch', () => {
    const rate = 44100;
    const src = Float32Array.from({ length: rate * 2 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate));
    const out: [Float32Array, Float32Array] = [new Float32Array(RATE), new Float32Array(RATE)];
    addVoice(out, 0, { ...v, start: 0, end: 2, volume: 1, fadeIn: 1e-6, fadeOut: 1e-6 }, { start: 0, rate, data: [src, src] });
    let worst = 0;
    for (let i = 10; i < RATE - 10; i++) worst = Math.max(worst, Math.abs(out[0][i]! - Math.sin((2 * Math.PI * 440 * i) / RATE)));
    expect(worst).toBeLessThan(0.001);
  });
  it('never clips and leaves normal levels alone', () => {
    expect(softClip(0.5)).toBe(0.5);
    expect(Math.abs(softClip(-9))).toBeLessThanOrEqual(1);
  });
  it('stops music where the video ends', () => {
    const doc = project(4);
    doc.audio.push({ id: 'a', mediaId: 'm0', start: 1, in: 0, out: 60, volume: 1, fadeIn: 0, fadeOut: 1 });
    expect(voices(doc)[1]!.end).toBe(4);
  });
});

it('joins file pieces and lays header patches over them', async () => {
  const w = new BlobWriter();
  const s = w.stream.getWriter();
  const put = (position: number, ...b: number[]) => s.write({ type: 'write', position, data: new Uint8Array(b) });
  await put(0, 1, 2, 3, 4);
  await put(4, 5, 6);
  await put(3, 9, 9);
  expect([...new Uint8Array(await w.finish('video/mp4').arrayBuffer())]).toEqual([1, 2, 3, 9, 9, 6]);
});
