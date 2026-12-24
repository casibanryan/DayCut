<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Player } from '../engine/player';
import { measureText } from '../engine/renderer';
import { clamp, frameSize } from '../engine/timeline';
import { loadMedia } from '../services/media';
import { useConfig } from '../stores/config';
import { useEditor } from '../stores/editor';

const ed = useEditor();
const config = useConfig();
const host = ref<HTMLDivElement>();
const canvas = ref<HTMLCanvasElement>();
const space = ref({ w: 1, h: 1 });
const size = computed(() => frameSize(ed.doc, 720));
const shown = computed(() => {
  const k = Math.min(space.value.w / size.value.width, space.value.h / size.value.height);
  return { w: Math.floor(size.value.width * k), h: Math.floor(size.value.height * k) };
});

let observer: ResizeObserver;
let player: Player;
const redraw = () => void player.draw();
onMounted(() => {
  observer = new ResizeObserver(([e]) => (space.value = { w: e!.contentRect.width, h: e!.contentRect.height }));
  observer.observe(host.value!);
  player = new Player(canvas.value!, () => ed.rawDoc(), loadMedia);
  player.filters = config.filters;
  ed.attach(player);
  void document.fonts.ready.then(redraw);
  redraw();
});
onUnmounted(() => {
  observer.disconnect();
  player.dispose();
  ed.player = null;
});
watch(() => config.filters, (f) => ((player.filters = f), redraw()));
watch(() => ed.doc, () => !ed.playing && redraw(), { deep: true, flush: 'post' });
watch(size, redraw, { flush: 'post' });

const frame = computed(() => {
  const x = ed.text;
  const ctx = canvas.value?.getContext('2d');
  if (!x || !ctx || ed.playing) return null;
  if (ed.time < x.start - 0.001 || ed.time > x.start + x.duration) return null;
  void size.value;
  ctx.save();
  const m = measureText(ctx, x);
  ctx.restore();
  const k = shown.value.w / size.value.width;
  return { left: `${x.x * 100}%`, top: `${x.y * 100}%`, width: `${m.w * k + 8}px`, height: `${m.h * k + 8}px` };
});

/* One finger moves the selected text or clip, two fingers resize it. */
const fingers = new Map<number, { x: number; y: number }>();
let last: { x: number; y: number; d: number } | null = null;
let moved = false;
let raw = { x: 0, y: 0 };

function gauge() {
  const p = [...fingers.values()];
  const x = p.reduce((n, f) => n + f.x, 0) / p.length;
  const y = p.reduce((n, f) => n + f.y, 0) / p.length;
  return { x, y, d: p.length > 1 ? Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y) : 0 };
}
function textAt(e: PointerEvent) {
  const ctx = canvas.value!.getContext('2d')!;
  const r = canvas.value!.getBoundingClientRect();
  const px = (e.clientX - r.left) / r.width;
  const py = (e.clientY - r.top) / r.height;
  return [...ed.doc.texts].reverse().find((x) => {
    if (ed.time < x.start || ed.time > x.start + x.duration) return false;
    ctx.save();
    const m = measureText(ctx, x);
    ctx.restore();
    return Math.abs(px - x.x) * size.value.width < m.w / 2 && Math.abs(py - x.y) * size.value.height < m.h / 2;
  });
}
function down(e: PointerEvent) {
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
  if (!fingers.size) {
    moved = false;
    const hit = textAt(e);
    if (hit && ed.text?.id !== hit.id) ed.select({ type: 'text', id: hit.id });
    const s = ed.text ?? ed.clip;
    if (s) raw = 'text' in s ? { x: s.x, y: s.y } : { x: s.offsetX, y: s.offsetY };
  }
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  last = gauge();
}
function move(e: PointerEvent) {
  if (!fingers.has(e.pointerId) || !last) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const now = gauge();
  if (!moved && Math.hypot(now.x - last.x, now.y - last.y) < 5 && Math.abs(now.d - last.d) < 5) return;
  const target = ed.text ?? ed.clip;
  if (!target) return;
  if (!moved) ed.begin();
  moved = true;
  raw.x += (now.x - last.x) / shown.value.w;
  raw.y += (now.y - last.y) / shown.value.h;
  const grow = last.d && now.d ? now.d / last.d : 1;
  const magnet = (v: number, to: number) => (Math.abs(v - to) < 0.018 ? to : v);
  if ('text' in target) {
    target.x = clamp(magnet(raw.x, 0.5), 0, 1);
    target.y = clamp(magnet(raw.y, 0.5), 0, 1);
    target.size = clamp(target.size * grow, 0.03, 0.4);
  } else {
    target.offsetX = clamp(magnet(raw.x, 0), -1, 1);
    target.offsetY = clamp(magnet(raw.y, 0), -1, 1);
    target.zoom = clamp(target.zoom * grow, 0.2, 6);
  }
  last = now;
}
function up(e: PointerEvent) {
  if (!fingers.delete(e.pointerId)) return;
  last = fingers.size ? gauge() : null;
  if (fingers.size) return;
  if (moved) ed.end();
  else if (!textAt(e)) ed.toggle();
}
</script>

<template>
  <div ref="host" class="tw:relative tw:flex tw:min-h-0 tw:flex-1 tw:items-center tw:justify-center tw:overflow-hidden">
    <div class="tw:absolute tw:touch-none" :style="{ width: `${shown.w}px`, height: `${shown.h}px` }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up">
      <canvas ref="canvas" :width="size.width" :height="size.height" class="tw:block tw:h-full tw:w-full" role="img" aria-label="Video preview" />
      <div v-if="frame" class="tw:pointer-events-none tw:absolute tw:-translate-x-1/2 tw:-translate-y-1/2 tw:rounded-sm tw:border-2 tw:border-sun" :style="frame" />
    </div>
  </div>
</template>
