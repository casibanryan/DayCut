/**
 * Pure timeline maths. Clips sit back to back on one main track; music and text float over it.
 * Snap resolution follows OpenCut classic (MIT), see THIRD_PARTY.md.
 */
import type { Adjust, AudioItem, Clip, FilterPreset, MediaRef, ProjectDoc, Ratio, TextItem } from './types';

export const MIN_CLIP = 0.1; // seconds on the timeline
export const PHOTO_SECONDS = 3;
export const MAX_PHOTO = 60;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const ms = (t: number) => Math.round(t * 1000) / 1000;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const neutral = (): Adjust => ({ brightness: 0, contrast: 0, saturation: 0, warmth: 0, fade: 0 });

export function emptyDoc(ratio: Ratio = '9:16'): ProjectDoc {
  return { v: 1, ratio, background: { type: 'blur' }, media: {}, clips: [], audio: [], texts: [] };
}

export function makeClip(media: MediaRef): Clip {
  return {
    id: uid(),
    mediaId: media.id,
    in: 0,
    out: media.kind === 'image' ? PHOTO_SECONDS : ms(media.duration),
    speed: 1,
    volume: 1,
    crop: { x: 0, y: 0, w: 1, h: 1 },
    rotate: 0,
    flipH: false,
    flipV: false,
    fit: 'fit',
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    filter: null,
    filterAmount: 1,
    adjust: neutral(),
    transition: null,
  };
}

export const clipLength = (c: Clip) => (c.out - c.in) / c.speed;
export const totalDuration = (doc: ProjectDoc) => doc.clips.reduce((n, c) => n + clipLength(c), 0);

export interface Placed {
  clip: Clip;
  index: number;
  start: number;
  end: number;
}

export function layout(clips: Clip[]): Placed[] {
  let t = 0;
  return clips.map((clip, index) => {
    const start = t;
    t += clipLength(clip);
    return { clip, index, start, end: t };
  });
}

/** The clip at time t. The very end of the video belongs to the last clip. */
export function clipAt(placed: Placed[], t: number): Placed | null {
  return placed.find((p) => t < p.end - 1e-6) ?? placed[placed.length - 1] ?? null;
}

export const sourceTime = (p: Placed, t: number) => clamp(p.clip.in + (t - p.start) * p.clip.speed, p.clip.in, p.clip.out);

/**
 * Text belongs to the moment it was placed on. After clips move or change length,
 * put each text back over the same moment of the same clip.
 */
export function withTextsAttached(doc: ProjectDoc, change: () => void): void {
  const before = layout(doc.clips);
  const anchors = doc.texts.map((text) => {
    const p = before.length && text.start < before[before.length - 1]!.end ? clipAt(before, text.start) : null;
    return { text, id: p?.clip.id, src: p ? sourceTime(p, text.start) : 0 };
  });
  change();
  const after = layout(doc.clips);
  const end = after[after.length - 1]?.end ?? 0;
  for (const { text, id, src } of anchors) {
    const p = after.find((x) => x.clip.id === id);
    if (p) text.start = ms(p.start + (clamp(src, p.clip.in, p.clip.out) - p.clip.in) / p.clip.speed);
    else if (id) text.start = ms(Math.min(text.start, Math.max(0, end - 0.5)));
  }
}

/** Cut the clip under t in two. Returns the right half, or null when t is too close to an edge. */
export function splitClip(doc: ProjectDoc, t: number): Clip | null {
  const p = clipAt(layout(doc.clips), t);
  if (!p || t - p.start < MIN_CLIP || p.end - t < MIN_CLIP) return null;
  const at = ms(sourceTime(p, t));
  const right: Clip = { ...structuredCloneSafe(p.clip), id: uid(), in: at, transition: null };
  p.clip.out = at;
  doc.clips.splice(p.index + 1, 0, right);
  return right;
}

export function splitAudio(doc: ProjectDoc, id: string, t: number): AudioItem | null {
  const i = doc.audio.findIndex((a) => a.id === id);
  const a = doc.audio[i];
  if (!a) return null;
  const local = t - a.start;
  if (local < MIN_CLIP || a.out - a.in - local < MIN_CLIP) return null;
  const right: AudioItem = { ...a, id: uid(), start: ms(t), in: ms(a.in + local), fadeIn: 0 };
  a.out = right.in;
  a.fadeOut = 0;
  doc.audio.splice(i + 1, 0, right);
  return right;
}

export function trimClip(clip: Clip, media: MediaRef | undefined, edge: 'in' | 'out', source: number): void {
  const min = MIN_CLIP * clip.speed;
  if (!media || media.kind === 'image') {
    // A photo has no real start or end, so both handles only change how long it stays.
    const length = edge === 'out' ? source - clip.in : clip.out - source;
    clip.in = 0;
    clip.out = ms(clamp(length, min, MAX_PHOTO));
  } else if (edge === 'in') clip.in = ms(clamp(source, 0, clip.out - min));
  else clip.out = ms(clamp(source, clip.in + min, media.duration));
}

export function trimAudio(a: AudioItem, media: MediaRef | undefined, edge: 'in' | 'out', t: number): void {
  if (edge === 'in') {
    const shift = clamp(t - a.start, Math.max(-a.in, -a.start), a.out - a.in - MIN_CLIP);
    a.start = ms(a.start + shift);
    a.in = ms(a.in + shift);
  } else a.out = ms(clamp(a.in + t - a.start, a.in + MIN_CLIP, media?.duration ?? a.out));
}

export function trimText(x: TextItem, edge: 'in' | 'out', t: number): void {
  if (edge === 'in') {
    const end = x.start + x.duration;
    x.start = ms(clamp(t, 0, end - 0.2));
    x.duration = ms(end - x.start);
  } else x.duration = ms(Math.max(0.2, t - x.start));
}

export function moveClip(doc: ProjectDoc, id: string, to: number): void {
  const from = doc.clips.findIndex((c) => c.id === id);
  if (from < 0) return;
  const [clip] = doc.clips.splice(from, 1);
  doc.clips.splice(clamp(to, 0, doc.clips.length), 0, clip!);
  if (doc.clips[0]) doc.clips[0].transition = null;
}

export function snapPoints(doc: ProjectDoc, playhead: number, skipId?: string): number[] {
  const points = [0, playhead];
  for (const p of layout(doc.clips)) points.push(p.end);
  for (const a of doc.audio) if (a.id !== skipId) points.push(a.start, a.start + a.out - a.in);
  for (const x of doc.texts) if (x.id !== skipId) points.push(x.start, x.start + x.duration);
  return points;
}

export function snap(t: number, points: number[], within: number): number {
  let best = t;
  let distance = within;
  for (const p of points) {
    const d = Math.abs(p - t);
    if (d <= distance) {
      best = p;
      distance = d;
    }
  }
  return best;
}

/** Transitions are never longer than half of either clip. */
export function transitionLength(placed: Placed[], index: number): number {
  const p = placed[index];
  const prev = placed[index - 1];
  if (!p?.clip.transition || !prev) return 0;
  return Math.min(p.clip.transition.duration, (p.end - p.start) / 2, (prev.end - prev.start) / 2);
}

export function resolveAdjust(clip: Clip, filters: FilterPreset[]): Adjust {
  const base = filters.find((f) => f.id === clip.filter)?.adjust;
  const out = { ...clip.adjust };
  if (base) for (const k of Object.keys(out) as (keyof Adjust)[]) out[k] = clamp(out[k] + base[k] * clip.filterAmount, -1, 1);
  return out;
}

export function ratioValue(doc: ProjectDoc): number {
  if (doc.ratio !== 'original') {
    const [w, h] = doc.ratio.split(':').map(Number);
    return w! / h!;
  }
  const clip = doc.clips[0];
  const m = clip && doc.media[clip.mediaId];
  if (!clip || !m || !m.width || !m.height) return 9 / 16;
  const turned = clip.rotate % 180 !== 0;
  const w = (turned ? m.height : m.width) * clip.crop.w;
  const h = (turned ? m.width : m.height) * clip.crop.h;
  return clamp(w / h, 0.4, 2.5);
}

/** Frame size for a given short side. Encoders need even numbers. */
export function frameSize(doc: ProjectDoc, shortSide: number): { width: number; height: number } {
  const r = ratioValue(doc);
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return r >= 1 ? { width: even(shortSide * r), height: even(shortSide) } : { width: even(shortSide), height: even(shortSide / r) };
}

/** Drop media records nothing uses any more. Returns the ids still in use. */
export function usedMedia(doc: ProjectDoc): Set<string> {
  return new Set([...doc.clips.map((c) => c.mediaId), ...doc.audio.map((a) => a.mediaId)]);
}

/** Text to publish with the video for the free music in it, or '' when there is none. */
export function musicCredit(doc: ProjectDoc): string {
  const titles = new Map<string, Set<string>>();
  const used = usedMedia(doc);
  for (const m of Object.values(doc.media)) {
    if (!m.credit || !used.has(m.id)) continue;
    titles.set(m.credit.source, (titles.get(m.credit.source) ?? new Set()).add(m.credit.title));
  }
  return [...titles]
    .map(([source, t]) => {
      const named = [...t].filter(Boolean).map((x) => `"${x}"`);
      return named.length ? `Music: ${named.join(', ')}\n${source}` : source;
    })
    .join('\n\n');
}

/** structuredClone throws on Vue proxies; edit plans are plain JSON anyway. */
export function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
