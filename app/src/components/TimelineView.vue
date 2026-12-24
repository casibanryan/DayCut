<script setup lang="ts">
import { symRoundedAdd, symRoundedChevronLeft, symRoundedChevronRight, symRoundedFlare, symRoundedMusicNote, symRoundedVolumeOff } from '@quasar/extras/material-symbols-rounded';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { clamp, clipLength, snap, snapPoints, trimAudio, trimClip, trimText, withTextsAttached, type Placed } from '../engine/timeline';
import type { AudioItem, TextItem } from '../engine/types';
import { thumbnails, waveform } from '../services/media';
import { useEditor } from '../stores/editor';
import { clock } from './format';

const emit = defineEmits<{ add: [] }>();
const ed = useEditor();
const scroller = ref<HTMLDivElement>();
const half = ref(180);
const pps = ref(56); // pixels per second
const left = ref(0);
const down = ref(0);
const TILE = 42;

/* The playhead stays in the middle and the timeline slides under it. */
let expected = -1;
let holding = false; // a trim is steering the scroll position itself
function follow() {
  const el = scroller.value;
  if (!el || holding) return;
  el.scrollLeft = ed.time * pps.value;
  expected = el.scrollLeft;
  left.value = el.scrollLeft;
}
function scrolled() {
  const el = scroller.value!;
  left.value = el.scrollLeft;
  down.value = el.scrollTop;
  if (holding || Math.abs(el.scrollLeft - expected) < 1.5) return;
  expected = el.scrollLeft;
  ed.seek(el.scrollLeft / pps.value);
}
watch([() => ed.time, pps, () => ed.duration], () => void nextTick(follow), { flush: 'post' });

let observer: ResizeObserver;
const stopScroll = (e: TouchEvent) => {
  if (lifted.value) e.preventDefault();
};
onMounted(() => {
  observer = new ResizeObserver(([e]) => {
    half.value = e!.contentRect.width / 2;
    void nextTick(follow);
  });
  observer.observe(scroller.value!);
  scroller.value!.addEventListener('touchmove', stopScroll, { passive: false });
});
onUnmounted(() => observer.disconnect());

const width = computed(() => Math.max(ed.duration * pps.value, 1));
const ticks = computed(() => {
  const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * pps.value >= 64) ?? 300;
  const from = Math.max(0, Math.floor((left.value - half.value) / pps.value / step));
  const to = Math.min(Math.floor(ed.duration / step), Math.ceil((left.value + half.value) / pps.value / step));
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => (from + i) * step);
});

function tiles(p: Placed) {
  const m = ed.doc.media[p.clip.mediaId];
  if (!m) return [];
  const strip = thumbnails(m);
  if (!strip?.images.length) return [];
  const x0 = p.start * pps.value;
  const w = (p.end - p.start) * pps.value;
  // Only what is on screen, however long the clip is.
  const a = Math.max(0, Math.floor((left.value - half.value - x0) / TILE) - 2);
  const b = Math.min(Math.ceil(w / TILE), Math.ceil((left.value + half.value - x0) / TILE) + 2);
  const out: { x: number; src: string }[] = [];
  for (let i = a; i < b; i++) {
    const t = p.clip.in + (((i + 0.5) * TILE) / pps.value) * p.clip.speed;
    out.push({ x: i * TILE, src: strip.images[clamp(Math.floor(t / strip.step), 0, strip.images.length - 1)]! });
  }
  return out;
}

function lanes<T>(items: T[], span: (x: T) => [number, number]): { item: T; lane: number }[] {
  const ends: number[] = [];
  return [...items]
    .sort((a, b) => span(a)[0] - span(b)[0])
    .map((item) => {
      const [s, e] = span(item);
      let lane = ends.findIndex((x) => x <= s + 1e-3);
      if (lane < 0) lane = ends.length;
      ends[lane] = e;
      return { item, lane };
    });
}
const textLanes = computed(() => lanes(ed.doc.texts, (x) => [x.start, x.start + x.duration]));
const audioLanes = computed(() => lanes(ed.doc.audio, (x) => [x.start, x.start + x.out - x.in]));
const rows = (l: { lane: number }[]) => l.reduce((n, x) => Math.max(n, x.lane + 1), 0);

/** The add button sits on the clip track, wherever that has scrolled to. */
const addTop = computed(() => Math.max(4, 30 + (textLanes.value.length ? rows(textLanes.value) * 30 + 2 : 0) - down.value));

function wavePath(a: AudioItem): string {
  const m = ed.doc.media[a.mediaId];
  const w = m && waveform(m);
  if (!w) return '';
  const len = a.out - a.in;
  const n = Math.min(600, Math.max(8, Math.round((len * pps.value) / 4)));
  let d = '';
  for (let i = 0; i < n; i++) {
    const from = Math.floor((a.in + (i / n) * len) * w.perSecond);
    const to = Math.max(from + 1, Math.floor((a.in + ((i + 1) / n) * len) * w.perSecond));
    let v = 0;
    for (let k = from; k < to; k++) v = Math.max(v, w.peaks[k] ?? 0);
    const h = Math.max(0.04, Math.min(1, v * a.volume)) * 46;
    d += `M${(i / n) * 1000} ${50 - h}V${50 + h}`;
  }
  return d;
}

/* Dragging edges and overlay items */
type Edge = 'in' | 'out' | 'body';
let drag: { id: number; edge: Edge; x: number; points: number[]; apply: (dx: number) => void; done: () => void } | null = null;

function grab(e: PointerEvent, edge: Edge, apply: (dx: number) => void, done: () => void = () => {}) {
  e.stopPropagation();
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
  const at = ed.time;
  ed.begin();
  drag = { id: e.pointerId, edge, x: e.clientX, points: snapPoints(ed.doc, at, ed.selection?.id), apply, done };
}
function dragMove(e: PointerEvent) {
  if (drag?.id === e.pointerId) drag.apply((e.clientX - drag.x) / pps.value);
}
function dragEnd(e: PointerEvent) {
  if (drag?.id !== e.pointerId) return;
  const d = drag;
  drag = null;
  d.done();
  ed.end();
}
const near = (t: number) => snap(t, drag!.points, 9 / pps.value);

function trimClipEdge(e: PointerEvent, p: Placed, edge: 'in' | 'out') {
  const { clip } = p;
  const media = ed.doc.media[clip.mediaId];
  const from = clip[edge];
  const length = clipLength(clip);
  const { start } = p;
  const scroll = scroller.value!.scrollLeft;
  let target = ed.time;
  grab(
    e,
    edge,
    (dx) => {
      const change = () => {
        // Overlays keep their place on screen while the edge moves, so snapping works against them.
        const t = edge === 'out' ? near(start + length + dx) - start - length : dx;
        trimClip(clip, media, edge, from + t * clip.speed);
      };
      withTextsAttached(ed.doc, change);
      if (edge === 'in') {
        // Slide the timeline so the right edge stays put and the handle stays under the finger.
        holding = true;
        const el = scroller.value!;
        void nextTick(() => {
          el.scrollLeft = scroll + (clipLength(clip) - length) * pps.value;
          left.value = el.scrollLeft;
        });
      }
      target = edge === 'in' ? start : Math.max(start, start + clipLength(clip) - 0.04);
      ed.time = target;
      if (ed.player) {
        ed.player.time = target; // show the frame at the cut
        void ed.player.draw();
      }
      if (edge === 'out') holding = true;
    },
    () => {
      holding = false;
      ed.seek(target);
    },
  );
}
function dragAudio(e: PointerEvent, a: AudioItem, edge: Edge) {
  const media = ed.doc.media[a.mediaId];
  const s = a.start;
  const len = a.out - a.in;
  grab(e, edge, (dx) => {
    if (edge === 'in') trimAudio(a, media, 'in', near(s + dx));
    else if (edge === 'out') trimAudio(a, media, 'out', near(s + len + dx));
    else a.start = moved(s + dx, len);
  });
}
function dragText(e: PointerEvent, x: TextItem, edge: Edge) {
  const s = x.start;
  const len = x.duration;
  grab(e, edge, (dx) => {
    if (edge === 'in') trimText(x, 'in', near(s + dx));
    else if (edge === 'out') trimText(x, 'out', near(s + len + dx));
    else x.start = moved(s + dx, len);
  });
}
/** Moving snaps by whichever end is closest to something. */
function moved(t: number, len: number) {
  const a = near(t);
  const b = near(t + len) - len;
  const best = a !== t ? a : b;
  return Math.round(clamp(best, 0, Math.max(0, ed.duration - 0.2)) * 1000) / 1000;
}

/* Hold a clip, then drag, to change the order */
const lifted = ref<{ id: string; to: number } | null>(null);
let hold: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null;
function press(e: PointerEvent, p: Placed) {
  const el = e.currentTarget as Element;
  hold = {
    x: e.clientX,
    y: e.clientY,
    timer: setTimeout(() => {
      hold = null;
      if (ed.doc.clips.length < 2) return;
      if (ed.playing) ed.toggle();
      el.setPointerCapture(e.pointerId);
      ed.select({ type: 'clip', id: p.clip.id });
      lifted.value = { id: p.clip.id, to: p.index };
      navigator.vibrate?.(12);
    }, 350),
  };
}
function pressMove(e: PointerEvent) {
  if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) cancelHold();
  if (!lifted.value) return;
  const r = scroller.value!.getBoundingClientRect();
  const t = (e.clientX - r.left - half.value + scroller.value!.scrollLeft) / pps.value;
  const rest = ed.placed.filter((p) => p.clip.id !== lifted.value!.id);
  lifted.value.to = rest.filter((p) => t > (p.start + p.end) / 2).length;
}
function cancelHold() {
  if (hold) clearTimeout(hold.timer);
  hold = null;
}
function release() {
  cancelHold();
  const l = lifted.value;
  if (!l) return;
  if (ed.placed.find((p) => p.clip.id === l.id)?.index !== l.to) ed.move(l.id, l.to);
  setTimeout(() => (lifted.value = null)); // after the click that follows, so it does not deselect
}
const dropAt = computed(() => {
  const l = lifted.value;
  if (!l) return null;
  const rest = ed.placed.filter((p) => p.clip.id !== l.id);
  return rest[l.to]?.start ?? rest[rest.length - 1]?.end ?? 0;
});
function tapClip(id: string) {
  if (!lifted.value) ed.select(ed.clip?.id === id ? null : { type: 'clip', id });
}

/* Pinch to zoom */
let pinch = 0;
const spread = (e: TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY);
const zoom = (k: number) => (pps.value = clamp(pps.value * k, 6, 320));
function touchStart(e: TouchEvent) {
  if (e.touches.length === 2) {
    cancelHold();
    pinch = spread(e);
  }
}
function touchMove(e: TouchEvent) {
  if (e.touches.length !== 2 || !pinch) return;
  e.preventDefault();
  const d = spread(e);
  zoom(d / pinch);
  pinch = d;
}
function wheel(e: WheelEvent) {
  if (!e.ctrlKey) return;
  e.preventDefault();
  zoom(Math.exp(-e.deltaY / 200));
}
</script>

<template>
  <div class="tw:relative">
    <div
      ref="scroller"
      class="no-bar tw:relative tw:max-h-[34dvh] tw:min-h-[132px] tw:overflow-auto tw:overscroll-contain"
      tabindex="0"
      aria-label="Timeline"
      @scroll.passive="scrolled"
      @click="ed.select(null)"
      @touchstart.passive="touchStart"
      @touchmove="touchMove"
      @touchend.passive="pinch = 0"
      @wheel="wheel"
      @keydown.left.prevent="ed.seek(ed.time - 1 / 30)"
      @keydown.right.prevent="ed.seek(ed.time + 1 / 30)"
      @contextmenu.prevent
    >
      <div class="tw:relative" :style="{ width: `${width + half * 2}px`, paddingLeft: `${half}px` }">
        <div class="tw:relative tw:h-6 tw:text-[11px] tw:text-mist tw:tabular-nums">
          <span v-for="t in ticks" :key="t" class="tw:absolute tw:top-1.5 tw:-translate-x-1/2" :style="{ left: `${t * pps}px` }">{{ clock(t, t % 1 !== 0) }}</span>
        </div>

        <!-- Text -->
        <div v-if="textLanes.length" class="tw:relative tw:mb-1.5" :style="{ height: `${rows(textLanes) * 30 - 4}px`, width: `${width}px` }">
          <div
            v-for="{ item: x, lane } in textLanes"
            :key="x.id"
            role="button"
            tabindex="0"
            :aria-label="`Text: ${x.text}`"
            class="tw:absolute tw:h-[26px] tw:cursor-pointer tw:truncate tw:rounded-sm tw:bg-lilac tw:px-2 tw:text-xs tw:leading-[26px] tw:font-semibold tw:text-ink"
            :class="ed.text?.id === x.id && 'tw:z-20 tw:touch-none tw:overflow-visible tw:outline-2 tw:outline-sun'"
            :style="{ left: `${x.start * pps}px`, width: `${Math.max(8, x.duration * pps - 2)}px`, top: `${lane * 30}px` }"
            @click.stop="ed.select({ type: 'text', id: x.id })"
            @keydown.enter="ed.select({ type: 'text', id: x.id })"
            @pointerdown="ed.text?.id === x.id && dragText($event, x, 'body')"
            @pointermove="dragMove"
            @pointerup="dragEnd"
            @pointercancel="dragEnd"
          >
            <div class="tw:truncate">{{ x.text }}</div>
            <template v-if="ed.text?.id === x.id">
              <i class="edge edge-in" @click.stop @pointerdown="dragText($event, x, 'in')" @pointermove.stop="dragMove" @pointerup.stop="dragEnd" @pointercancel.stop="dragEnd"><q-icon :name="symRoundedChevronLeft" /></i>
              <i class="edge edge-out" @click.stop @pointerdown="dragText($event, x, 'out')" @pointermove.stop="dragMove" @pointerup.stop="dragEnd" @pointercancel.stop="dragEnd"><q-icon :name="symRoundedChevronRight" /></i>
            </template>
          </div>
        </div>

        <!-- Clips -->
        <div class="tw:relative tw:h-14" :style="{ width: `${width}px` }">
          <div
            v-for="p in ed.placed"
            :key="p.clip.id"
            role="button"
            tabindex="0"
            :aria-label="`Clip ${p.index + 1}, ${clock(p.end - p.start, true)}`"
            class="tw:absolute tw:h-14 tw:cursor-pointer tw:bg-panel"
            :class="[ed.clip?.id === p.clip.id ? 'tw:z-20' : '', lifted?.id === p.clip.id && 'tw:opacity-50']"
            :style="{ left: `${p.start * pps}px`, width: `${Math.max(3, (p.end - p.start) * pps - 2)}px` }"
            @click.stop="tapClip(p.clip.id)"
            @keydown.enter="tapClip(p.clip.id)"
            @pointerdown="press($event, p)"
            @pointermove="pressMove"
            @pointerup="release"
            @pointercancel="release"
          >
            <div class="tw:absolute tw:inset-0 tw:overflow-hidden" :class="ed.clip?.id !== p.clip.id && 'tw:rounded-sm'">
              <img v-for="t in tiles(p)" :key="t.x" :src="t.src" alt="" draggable="false" class="tw:pointer-events-none tw:absolute tw:top-0 tw:h-14 tw:max-w-none tw:object-cover" :style="{ left: `${t.x}px`, width: `${TILE + 0.5}px` }" />
              <span v-if="p.clip.speed !== 1" class="tw:absolute tw:top-1 tw:left-1 tw:rounded-sm tw:bg-slate tw:px-1 tw:text-[11px] tw:font-semibold tw:text-white">{{ p.clip.speed }}x</span>
              <q-icon v-if="ed.doc.media[p.clip.mediaId]?.hasAudio && p.clip.volume === 0" :name="symRoundedVolumeOff" class="tw:absolute tw:bottom-1 tw:left-1 tw:rounded-sm tw:bg-slate tw:p-0.5 tw:text-white" />
            </div>
            <template v-if="ed.clip?.id === p.clip.id && !lifted">
              <div class="tw:pointer-events-none tw:absolute tw:inset-x-0 tw:inset-y-0 tw:border-y-[3px] tw:border-sun" />
              <i class="edge edge-in" @click.stop @pointerdown="trimClipEdge($event, p, 'in')" @pointermove.stop="dragMove" @pointerup.stop="dragEnd" @pointercancel.stop="dragEnd"><q-icon :name="symRoundedChevronLeft" /></i>
              <i class="edge edge-out" @click.stop @pointerdown="trimClipEdge($event, p, 'out')" @pointermove.stop="dragMove" @pointerup.stop="dragEnd" @pointercancel.stop="dragEnd"><q-icon :name="symRoundedChevronRight" /></i>
            </template>
          </div>
          <template v-if="!ed.clip && !lifted">
            <button
              v-for="p in ed.placed.slice(1)"
              :key="`t${p.clip.id}`"
              class="tw:absolute tw:top-3.5 tw:z-10 tw:flex tw:size-7 tw:-translate-x-1/2 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-sm tw:border-0 tw:p-0"
              :class="p.clip.transition ? 'tw:bg-sun tw:text-ink' : 'tw:bg-white tw:text-ink'"
              :style="{ left: `${p.start * pps - 1}px` }"
              :aria-label="`Transition before clip ${p.index + 1}`"
              @click.stop="ed.select({ type: 'clip', id: p.clip.id }), (ed.panel = 'transition')"
            >
              <q-icon v-if="p.clip.transition" :name="symRoundedFlare" size="18px" />
              <span v-else class="tw:h-3 tw:w-0.5 tw:bg-ink" />
            </button>
          </template>
          <div v-if="dropAt !== null" class="tw:absolute tw:-top-1 tw:z-30 tw:h-16 tw:w-1 tw:-translate-x-1/2 tw:bg-sun" :style="{ left: `${dropAt * pps}px` }" />
        </div>

        <!-- Music and voice -->
        <div v-if="audioLanes.length" class="tw:relative tw:mt-1.5 tw:mb-2" :style="{ height: `${rows(audioLanes) * 36}px`, width: `${width}px` }">
          <div
            v-for="{ item: a, lane } in audioLanes"
            :key="a.id"
            role="button"
            tabindex="0"
            :aria-label="`Sound: ${ed.doc.media[a.mediaId]?.name}`"
            class="tw:absolute tw:h-8 tw:cursor-pointer tw:rounded-sm tw:bg-sea tw:text-ink"
            :class="ed.audio?.id === a.id && 'tw:z-20 tw:touch-none tw:outline-2 tw:outline-sun'"
            :style="{ left: `${a.start * pps}px`, width: `${Math.max(8, (a.out - a.in) * pps - 2)}px`, top: `${lane * 36}px` }"
            @click.stop="ed.select({ type: 'audio', id: a.id })"
            @keydown.enter="ed.select({ type: 'audio', id: a.id })"
            @pointerdown="ed.audio?.id === a.id && dragAudio($event, a, 'body')"
            @pointermove="dragMove"
            @pointerup="dragEnd"
            @pointercancel="dragEnd"
          >
            <svg class="tw:absolute tw:inset-0 tw:h-full tw:w-full" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path :d="wavePath(a)" stroke="#1d2733" stroke-opacity=".45" stroke-width="2" vector-effect="non-scaling-stroke" /></svg>
            <div class="tw:relative tw:truncate tw:px-1.5 tw:text-[11px] tw:leading-4 tw:font-semibold"><q-icon :name="symRoundedMusicNote" /> {{ ed.doc.media[a.mediaId]?.name }}</div>
            <template v-if="ed.audio?.id === a.id">
              <i class="edge edge-in" @click.stop @pointerdown="dragAudio($event, a, 'in')" @pointermove.stop="dragMove" @pointerup.stop="dragEnd" @pointercancel.stop="dragEnd"><q-icon :name="symRoundedChevronLeft" /></i>
              <i class="edge edge-out" @click.stop @pointerdown="dragAudio($event, a, 'out')" @pointermove.stop="dragMove" @pointerup.stop="dragEnd" @pointercancel.stop="dragEnd"><q-icon :name="symRoundedChevronRight" /></i>
            </template>
          </div>
        </div>
      </div>
    </div>
    <div class="tw:pointer-events-none tw:absolute tw:top-5 tw:bottom-0 tw:left-1/2 tw:z-20 tw:w-0.5 tw:-translate-x-1/2 tw:rounded-full tw:bg-white" />
    <button class="tw:absolute tw:right-3 tw:z-20 tw:flex tw:size-11 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-md tw:border-0 tw:bg-white tw:text-ink" :style="{ top: `${addTop}px` }" aria-label="Add clips" @click="emit('add')"><q-icon :name="symRoundedAdd" size="26px" /></button>
  </div>
</template>

<style scoped>
.edge {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 18px;
  background: #ffb627;
  color: #1d2733;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  cursor: ew-resize;
  font-size: 18px;
}
/* A wider area than the visible handle, so a thumb can catch it. */
.edge::after {
  content: '';
  position: absolute;
  inset: -6px 0;
}
.edge-in {
  right: 100%;
  border-radius: 6px 0 0 6px;
}
.edge-in::after {
  left: -14px;
}
.edge-out {
  left: 100%;
  border-radius: 0 6px 6px 0;
}
.edge-out::after {
  right: -14px;
}
</style>
