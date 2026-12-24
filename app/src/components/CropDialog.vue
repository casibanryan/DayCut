<script setup lang="ts">
import { symRoundedCheck, symRoundedClose, symRoundedFlip, symRoundedRotate90DegreesCw } from '@quasar/extras/material-symbols-rounded';
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue';
import { FrameProvider, type Picture } from '../engine/frames';
import { drawCropped } from '../engine/renderer';
import { clamp, sourceTime, structuredCloneSafe } from '../engine/timeline';
import type { Rect } from '../engine/types';
import { loadMedia } from '../services/media';
import { useEditor } from '../stores/editor';

const emit = defineEmits<{ close: [] }>();
const ed = useEditor();
const clip = ed.clip!;
const media = ed.clipMedia!;
const draft = reactive(structuredCloneSafe({ crop: clip.crop, rotate: clip.rotate, flipH: clip.flipH, flipV: clip.flipV }));
const host = ref<HTMLDivElement>();
const canvas = ref<HTMLCanvasElement>();
const space = ref({ w: 1, h: 1 });
const frames = new FrameProvider(loadMedia, 1280);
let pic: Picture | null = null;
const src = ref({ w: media.width || 1, h: media.height || 1 });
const full = computed(() => (draft.rotate % 180 ? { w: src.value.h, h: src.value.w } : src.value));
const shown = computed(() => {
  const k = Math.min(space.value.w / full.value.w, space.value.h / full.value.h);
  return { w: full.value.w * k, h: full.value.h * k };
});

const SHAPES = [
  { label: 'Free', r: 0 },
  { label: '9:16', r: 9 / 16 },
  { label: '16:9', r: 16 / 9 },
  { label: '1:1', r: 1 },
  { label: '4:5', r: 4 / 5 },
  { label: '4:3', r: 4 / 3 },
];
const shape = ref(0);

let observer: ResizeObserver;
onMounted(async () => {
  observer = new ResizeObserver(([e]) => {
    space.value = { w: e!.contentRect.width, h: e!.contentRect.height };
    void nextTick(draw);
  });
  observer.observe(host.value!);
  const p = ed.placed.find((x) => x.clip.id === clip.id)!;
  pic = await frames.get(clip, media, sourceTime(p, clamp(ed.time, p.start, p.end)));
  if (pic) src.value = { w: pic.width, h: pic.height };
  await nextTick();
  draw();
});
onUnmounted(() => {
  observer.disconnect();
  frames.dispose();
});
function draw() {
  const c = canvas.value;
  if (!c || !pic) return;
  const k = Math.min(2, devicePixelRatio);
  c.width = Math.max(1, Math.round(shown.value.w * k));
  c.height = Math.max(1, Math.round(shown.value.h * k));
  drawCropped(c.getContext('2d')!, { ...draft, crop: { x: 0, y: 0, w: 1, h: 1 } }, pic.image, pic.width, pic.height, { x: 0, y: 0, w: c.width, h: c.height });
}

/** Width over height of the crop box in fractions, for a wanted real shape. */
const ratio = () => (shape.value * full.value.h) / full.value.w;
function setShape(r: number) {
  shape.value = r;
  if (!r) return;
  const k = ratio();
  const w = Math.min(1, k);
  const h = w / k;
  draft.crop = { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}
function changed() {
  draft.crop = { x: 0, y: 0, w: 1, h: 1 };
  if (shape.value) setShape(shape.value);
  void nextTick(draw);
}
function turn() {
  draft.rotate = ((draft.rotate + 90) % 360) as typeof draft.rotate;
  changed();
}
function flip() {
  draft.flipH = !draft.flipH;
  draft.crop.x = 1 - draft.crop.x - draft.crop.w;
  void nextTick(draw);
}

let drag: { id: number; x: number; y: number; part: string; from: Rect } | null = null;
function down(e: PointerEvent, part: string) {
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, part, from: { ...draft.crop } };
}
function move(e: PointerEvent) {
  if (drag?.id !== e.pointerId) return;
  const dx = (e.clientX - drag.x) / shown.value.w;
  const dy = (e.clientY - drag.y) / shown.value.h;
  const f = drag.from;
  if (drag.part === 'move') {
    draft.crop.x = clamp(f.x + dx, 0, 1 - f.w);
    draft.crop.y = clamp(f.y + dy, 0, 1 - f.h);
    return;
  }
  const west = drag.part.includes('w');
  const north = drag.part.includes('n');
  const MIN = 0.08;
  // The opposite corner stays still.
  const ax = west ? f.x + f.w : f.x;
  const ay = north ? f.y + f.h : f.y;
  const roomX = west ? ax : 1 - ax;
  const roomY = north ? ay : 1 - ay;
  let w = clamp(f.w + (west ? -dx : dx), MIN, roomX);
  let h = clamp(f.h + (north ? -dy : dy), MIN, roomY);
  if (shape.value) {
    const k = ratio();
    w = Math.min(w, roomY * k);
    h = w / k;
  }
  draft.crop = { x: west ? ax - w : ax, y: north ? ay - h : ay, w, h };
}
const up = () => (drag = null);
const pct = (n: number) => `${n * 100}%`;

function apply() {
  ed.edit(() => Object.assign(clip, structuredCloneSafe(draft)));
  emit('close');
}
</script>

<template>
  <div class="editor tw:flex tw:h-dvh tw:flex-col tw:bg-slate tw:text-white" style="padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom)">
    <div class="tw:flex tw:items-center tw:justify-between tw:px-2 tw:py-2">
      <q-btn flat round :icon="symRoundedClose" aria-label="Cancel crop" @click="emit('close')" />
      <h2 class="tw:m-0 tw:text-base tw:font-semibold">Crop</h2>
      <q-btn flat round color="primary" :icon="symRoundedCheck" aria-label="Apply crop" @click="apply" />
    </div>
    <div ref="host" class="tw:relative tw:m-5 tw:min-h-0 tw:flex-1">
      <div class="tw:absolute tw:top-1/2 tw:left-1/2 tw:-translate-x-1/2 tw:-translate-y-1/2" :style="{ width: `${shown.w}px`, height: `${shown.h}px` }">
        <canvas ref="canvas" class="tw:block tw:h-full tw:w-full" />
        <div class="tw:pointer-events-none tw:absolute tw:inset-0 tw:overflow-hidden">
          <div class="tw:absolute" style="box-shadow: 0 0 0 2000px rgba(31, 38, 48, 0.72)" :style="{ left: pct(draft.crop.x), top: pct(draft.crop.y), width: pct(draft.crop.w), height: pct(draft.crop.h) }" />
        </div>
        <div class="tw:absolute tw:cursor-move tw:touch-none tw:outline-2 tw:outline-white" :style="{ left: pct(draft.crop.x), top: pct(draft.crop.y), width: pct(draft.crop.w), height: pct(draft.crop.h) }" @pointerdown="down($event, 'move')" @pointermove="move" @pointerup="up" @pointercancel="up">
          <i v-for="n in [1, 2]" :key="`v${n}`" class="tw:pointer-events-none tw:absolute tw:inset-y-0 tw:w-px tw:bg-white/50" :style="{ left: pct(n / 3) }" />
          <i v-for="n in [1, 2]" :key="`h${n}`" class="tw:pointer-events-none tw:absolute tw:inset-x-0 tw:h-px tw:bg-white/50" :style="{ top: pct(n / 3) }" />
          <i v-for="c in ['nw', 'ne', 'sw', 'se']" :key="c" class="corner" :class="c" :data-corner="c" @pointerdown.stop="down($event, c)" @pointermove.stop="move" @pointerup.stop="up" @pointercancel.stop="up" />
        </div>
      </div>
    </div>
    <div class="no-bar tw:flex tw:gap-1 tw:overflow-x-auto tw:px-3 tw:pb-2">
      <q-btn v-for="s in SHAPES" :key="s.label" flat no-wrap padding="8px 14px" :color="shape === s.r ? 'primary' : 'white'" :label="s.label" :aria-pressed="shape === s.r" @click="setShape(s.r)" />
    </div>
    <div class="tw:flex tw:justify-center tw:gap-2 tw:pb-3">
      <q-btn flat stack no-wrap class="tool" :icon="symRoundedRotate90DegreesCw" label="Rotate" @click="turn" />
      <q-btn flat stack no-wrap class="tool" :icon="symRoundedFlip" label="Mirror" @click="flip" />
      <q-btn flat padding="8px 14px" label="Reset" @click="(draft.rotate = 0), (draft.flipH = false), (draft.flipV = false), (shape = 0), changed()" />
    </div>
  </div>
</template>

<style scoped>
.corner {
  position: absolute;
  width: 44px;
  height: 44px;
  touch-action: none;
}
.corner::after {
  content: '';
  position: absolute;
  inset: 20px;
  width: 20px;
  height: 20px;
  border: 4px solid #ffb627;
}
.nw { left: -22px; top: -22px; cursor: nwse-resize; }
.ne { right: -22px; top: -22px; cursor: nesw-resize; }
.sw { left: -22px; bottom: -22px; cursor: nesw-resize; }
.se { right: -22px; bottom: -22px; cursor: nwse-resize; }
.nw::after { border-right: 0; border-bottom: 0; }
.ne::after { left: auto; right: 20px; border-left: 0; border-bottom: 0; }
.sw::after { top: auto; bottom: 20px; border-right: 0; border-top: 0; }
.se::after { left: auto; top: auto; right: 20px; bottom: 20px; border-left: 0; border-top: 0; }
.ne::after, .sw::after, .se::after { inset: auto; }
.ne::after { right: 20px; top: 20px; }
.sw::after { left: 20px; bottom: 20px; }
.se::after { right: 20px; bottom: 20px; }
.nw::after { inset: 20px auto auto 20px; }
</style>
