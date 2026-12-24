import { ColorPass } from './color';
import type { FrameProvider, Picture } from './frames';
import { clamp, clipAt, layout, resolveAdjust, sourceTime, transitionLength, type Placed } from './timeline';
import type { Clip, FilterPreset, ProjectDoc, TextItem } from './types';

type Ctx = CanvasRenderingContext2D;

export const FONTS: Record<string, { label: string; css: string }> = {
  clean: { label: 'Clean', css: '600 1px "Figtree Variable", sans-serif' },
  bold: { label: 'Bold', css: '800 1px "Bricolage Grotesque Variable", sans-serif' },
  serif: { label: 'Serif', css: '700 1px Georgia, "Noto Serif", serif' },
  mono: { label: 'Typed', css: '600 1px ui-monospace, "Roboto Mono", monospace' },
};

const ease = (p: number) => 1 - (1 - clamp(p, 0, 1)) ** 3;

/** Draws one moment of the project. Preview and export share this, so they always match. */
export class Renderer {
  private color = new ColorPass();
  private small = document.createElement('canvas');

  constructor(private frames: FrameProvider) {}

  /** Fetches the frames first, then paints in one go, so a slow decode never shows a half-drawn picture. */
  async render(ctx: Ctx, doc: ProjectDoc, t: number, filters: FilterPreset[]): Promise<void> {
    const { width: W, height: H } = ctx.canvas;
    const placed = layout(doc.clips);
    const p = clipAt(placed, t);
    let pic: Picture | null = null;
    let before: { p: Placed; pic: Picture | null } | null = null;
    let progress = 1;

    if (p) {
      const length = transitionLength(placed, p.index);
      if (length > 0 && t < p.start + length) {
        progress = (t - p.start) / length;
        const prev = placed[p.index - 1]!;
        // The previous clip holds its last frame while the new one comes in.
        before = { p: prev, pic: await this.picture(doc, prev, prev.end) };
      }
      pic = await this.picture(doc, p, t);
      const next = placed[p.index + 1];
      this.frames.keepOnly([placed[p.index - 1], p, next].filter((x) => !!x).map((x) => x.clip));
      if (next && next.start - t < 0.8) void this.picture(doc, next, next.start); // warm up the next decoder
    }

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (p) {
      const type = p.clip.transition?.type;
      if (before && type === 'black') this.dip(ctx, doc, before, { p, pic }, progress, '#000', filters);
      else if (before && type === 'white') this.dip(ctx, doc, before, { p, pic }, progress, '#fff', filters);
      else if (before) {
        this.clip(ctx, doc, before.p.clip, before.pic, filters);
        const k = ease(progress);
        ctx.save();
        if (type === 'slide') ctx.translate((1 - k) * W, 0);
        else ctx.globalAlpha = clamp(progress, 0, 1);
        if (type === 'zoom') {
          const s = 1.35 - 0.35 * k;
          ctx.translate(W / 2, H / 2);
          ctx.scale(s, s);
          ctx.translate(-W / 2, -H / 2);
        }
        this.clip(ctx, doc, p.clip, pic, filters);
        ctx.restore();
      } else this.clip(ctx, doc, p.clip, pic, filters);
    }
    for (const x of doc.texts) if (t >= x.start && t < x.start + x.duration) drawText(ctx, x, t);
    ctx.restore();
  }

  private picture(doc: ProjectDoc, p: Placed, t: number) {
    const media = doc.media[p.clip.mediaId];
    return media ? this.frames.get(p.clip, media, sourceTime(p, t)) : Promise.resolve(null);
  }

  private dip(ctx: Ctx, doc: ProjectDoc, a: { p: Placed; pic: Picture | null }, b: { p: Placed; pic: Picture | null }, k: number, color: string, filters: FilterPreset[]) {
    const shown = k < 0.5 ? a : b;
    this.clip(ctx, doc, shown.p.clip, shown.pic, filters);
    ctx.save();
    ctx.globalAlpha = clamp(1 - Math.abs(k * 2 - 1), 0, 1);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }

  private clip(ctx: Ctx, doc: ProjectDoc, clip: Clip, pic: Picture | null, filters: FilterPreset[]) {
    const { width: W, height: H } = ctx.canvas;
    const bg = doc.background;
    if (!pic) {
      ctx.fillStyle = '#39424e';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#c9d2dc';
      ctx.font = `600 ${Math.round(Math.min(W, H) * 0.045)}px "Figtree Variable", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('This file is not on this phone', W / 2, H / 2);
      return;
    }
    const image = this.color.apply(pic.image, pic.width, pic.height, resolveAdjust(clip, filters));
    const box = placeClip(clip, pic.width, pic.height, W, H);
    const covers = box.x <= 0.5 && box.y <= 0.5 && box.x + box.w >= W - 0.5 && box.y + box.h >= H - 0.5;
    if (!covers) {
      if (bg.type === 'color') {
        ctx.fillStyle = bg.color;
        ctx.fillRect(0, 0, W, H);
      } else this.blur(ctx, clip, image, pic);
    }
    drawCropped(ctx, clip, image, pic.width, pic.height, box);
  }

  /** Shrinking to a few pixels and stretching back is a cheap blur that works on every phone. */
  private blur(ctx: Ctx, clip: Clip, image: CanvasImageSource, pic: Picture) {
    const { width: W, height: H } = ctx.canvas;
    const s = this.small;
    const w = 18;
    const h = Math.max(4, Math.round((w * H) / W));
    if (s.width !== w || s.height !== h) [s.width, s.height] = [w, h];
    const sc = s.getContext('2d')!;
    sc.imageSmoothingQuality = 'high';
    const cover = placeClip({ ...clip, fit: 'fill', zoom: 1.1, offsetX: 0, offsetY: 0 }, pic.width, pic.height, w, h);
    drawCropped(sc, clip, image, pic.width, pic.height, cover);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(s, 0.5, 0.5, w - 1, h - 1, 0, 0, W, H);
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  dispose() {
    this.color.dispose();
    this.frames.dispose();
  }
}

/** Where the cropped picture lands in the frame. */
export function placeClip(clip: Pick<Clip, 'crop' | 'rotate' | 'fit' | 'zoom' | 'offsetX' | 'offsetY'>, srcW: number, srcH: number, W: number, H: number) {
  const turned = clip.rotate % 180 !== 0;
  const cw = (turned ? srcH : srcW) * clip.crop.w;
  const ch = (turned ? srcW : srcH) * clip.crop.h;
  const scale = (clip.fit === 'fill' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch)) * clip.zoom;
  const w = cw * scale;
  const h = ch * scale;
  return { x: (W - w) / 2 + clip.offsetX * W, y: (H - h) / 2 + clip.offsetY * H, w, h };
}

/** Draws the source rotated and flipped, showing only its crop area inside `box`. */
export function drawCropped(ctx: Ctx, clip: Pick<Clip, 'crop' | 'rotate' | 'flipH' | 'flipV'>, image: CanvasImageSource, srcW: number, srcH: number, box: { x: number; y: number; w: number; h: number }) {
  const turned = clip.rotate % 180 !== 0;
  const fullW = box.w / clip.crop.w;
  const fullH = box.h / clip.crop.h;
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.translate(box.x - clip.crop.x * fullW + fullW / 2, box.y - clip.crop.y * fullH + fullH / 2);
  ctx.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);
  ctx.rotate((clip.rotate * Math.PI) / 180);
  const [w, h] = turned ? [fullH, fullW] : [fullW, fullH];
  ctx.drawImage(image, 0, 0, srcW, srcH, -w / 2, -h / 2, w, h);
  ctx.restore();
}

export function wrapText(ctx: Ctx, text: string, max: number): string[] {
  const lines: string[] = [];
  for (const raw of text.split('\n')) {
    let line = '';
    for (const word of raw.split(' ')) {
      const joined = line ? `${line} ${word}` : word;
      if (ctx.measureText(joined).width <= max) line = joined;
      else {
        if (line) lines.push(line);
        line = '';
        // Words wider than the frame, and scripts without spaces, break between characters.
        for (const ch of word) {
          if (line && ctx.measureText(line + ch).width > max) {
            lines.push(line);
            line = '';
          }
          line += ch;
        }
      }
    }
    lines.push(line);
  }
  return lines;
}

export interface TextBox {
  lines: string[];
  px: number;
  w: number;
  h: number;
}

export function measureText(ctx: Ctx, x: TextItem): TextBox {
  const px = x.size * Math.min(ctx.canvas.width, ctx.canvas.height);
  ctx.font = (FONTS[x.font] ?? FONTS.clean!).css.replace('1px', `${px}px`);
  const lines = wrapText(ctx, x.text, ctx.canvas.width * 0.88);
  return { lines, px, w: Math.max(...lines.map((l) => ctx.measureText(l).width)) + px * 0.7, h: lines.length * px * 1.2 + px * 0.35 };
}

const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

export function drawText(ctx: Ctx, x: TextItem, t: number) {
  const { width: W, height: H } = ctx.canvas;
  ctx.save();
  const { lines, px, w, h } = measureText(ctx, x);
  const IN = Math.min(0.35, x.duration / 3);
  const inP = x.anim === 'none' ? 1 : ease((t - x.start) / IN);
  const outP = x.anim === 'none' ? 1 : ease((x.start + x.duration - t) / IN);
  ctx.globalAlpha *= Math.min(inP, outP);
  ctx.translate(x.x * W, x.y * H + (x.anim === 'rise' ? (1 - inP) * px : 0));
  if (x.anim === 'pop') ctx.scale(0.6 + 0.4 * inP, 0.6 + 0.4 * inP);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const contrast = luminance(x.color) > 0.5 ? '#15191f' : '#ffffff';
  if (x.style === 'box') {
    ctx.fillStyle = x.color;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, px * 0.22);
    ctx.fill();
  }
  lines.forEach((line, i) => {
    const y = (i - (lines.length - 1) / 2) * px * 1.2;
    if (x.style === 'outline') {
      ctx.strokeStyle = contrast;
      ctx.lineWidth = px * 0.16;
      ctx.strokeText(line, 0, y);
    } else if (x.style === 'plain') {
      ctx.shadowColor = 'rgba(0,0,0,.45)';
      ctx.shadowBlur = px * 0.18;
    }
    ctx.fillStyle = x.style === 'box' ? contrast : x.color;
    ctx.fillText(line, 0, y);
  });
  ctx.restore();
}
