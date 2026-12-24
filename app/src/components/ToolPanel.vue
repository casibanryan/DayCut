<script setup lang="ts">
import { symRoundedCheck, symRoundedMic, symRoundedStop } from '@quasar/extras/material-symbols-rounded';
import { useQuasar } from 'quasar';
import { computed, onUnmounted, ref } from 'vue';
import { FONTS } from '../engine/renderer';
import { clipLength, neutral, transitionLength } from '../engine/timeline';
import type { Adjust, TransitionType } from '../engine/types';
import { importFile, thumbnails } from '../services/media';
import { useConfig } from '../stores/config';
import { useEditor } from '../stores/editor';
import { clock, message } from './format';
import { ANIMS, COLORS, RATIOS, TEXT_STYLES, TRANSITIONS } from './options';

const $q = useQuasar();
const ed = useEditor();
const config = useConfig();
const TITLES: Record<string, string> = { speed: 'Speed', volume: 'Volume', look: 'Filter', adjust: 'Adjust', text: 'Text', canvas: 'Shape and background', transition: 'Transition', audio: 'Sound', voice: 'Voice-over' };
const ADJUST: { key: keyof Adjust; label: string }[] = [
  { key: 'brightness', label: 'Brightness' },
  { key: 'contrast', label: 'Contrast' },
  { key: 'saturation', label: 'Colour' },
  { key: 'warmth', label: 'Warmth' },
  { key: 'fade', label: 'Fade' },
];
const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 3, 4];
const pct = (v: number) => `${Math.round(v * 100)}%`;

const poster = computed(() => (ed.clipMedia ? thumbnails(ed.clipMedia)?.images[0] : undefined));
const look = (a?: Adjust) => (a ? { filter: `brightness(${1 + a.brightness * 0.7}) contrast(${1 + a.contrast}) saturate(${1 + a.saturation}) sepia(${Math.max(0, a.warmth) * 0.6}) hue-rotate(${a.warmth < 0 ? 12 : 0}deg)` } : {});

function setSpeed(v: number) {
  const c = ed.clip;
  if (c) ed.editClips(() => (c.speed = Math.min(v, (c.out - c.in) / 0.1)));
}
const transition = computed(() => ed.clip?.transition?.type ?? 'none');
function setTransition(v: TransitionType | 'none') {
  const c = ed.clip;
  if (!c) return;
  ed.edit(() => (c.transition = v === 'none' ? null : { type: v, duration: c.transition?.duration ?? 0.5 }));
  const p = ed.placed.find((x) => x.clip.id === c.id);
  if (p && c.transition) ed.seek(p.start + transitionLength(ed.placed, p.index) * 0.4);
}

/* Voice-over */
const recorder = ref<MediaRecorder | null>(null);
const recorded = ref(0);
let clockTimer: ReturnType<typeof setInterval> | undefined;
async function record() {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    $q.notify({ type: 'negative', message: 'DayCut needs the microphone. Allow it in your phone settings.' });
    return;
  }
  const start = ed.time >= ed.duration - 0.05 ? 0 : ed.time;
  const parts: Blob[] = [];
  const r = new MediaRecorder(stream);
  r.ondataavailable = (e) => e.data.size && parts.push(e.data);
  r.onstop = async () => {
    clearInterval(clockTimer);
    stream.getTracks().forEach((t) => t.stop());
    recorder.value = null;
    if (ed.playing) ed.toggle();
    if (ed.player) ed.player.muted = false;
    if (closed) return;
    try {
      const file = new File(parts, 'Voice-over', { type: r.mimeType });
      ed.addAudio(await importFile(file, 'audio'), start);
    } catch (e) {
      $q.notify({ type: 'negative', message: message(e) });
    }
  };
  const began = Date.now();
  recorded.value = 0;
  clockTimer = setInterval(() => {
    recorded.value = (Date.now() - began) / 1000;
    if (start + recorded.value >= ed.duration) r.stop();
  }, 100);
  recorder.value = r;
  r.start(1000);
  // Play along silently, so the clip sound does not end up in the recording.
  if (ed.player) ed.player.muted = true;
  ed.seek(start);
  if (!ed.playing) ed.toggle();
}
let closed = false;
onUnmounted(() => {
  closed = true;
  if (recorder.value?.state === 'recording') recorder.value.stop();
});
</script>

<template>
  <section class="tw:px-4 tw:pb-3" :aria-label="TITLES[ed.panel!]">
    <div class="tw:mb-1 tw:flex tw:items-center tw:justify-between">
      <h2 class="tw:m-0 tw:text-sm tw:leading-tight tw:font-semibold">{{ TITLES[ed.panel!] }}</h2>
      <q-btn flat round dense color="primary" :icon="symRoundedCheck" aria-label="Done" @click="ed.panel = null" />
    </div>

    <template v-if="ed.panel === 'speed' && ed.clip">
      <div class="tw:flex tw:justify-between">
        <q-btn v-for="s in SPEEDS" :key="s" flat dense padding="10px 8px" :color="ed.clip.speed === s ? 'primary' : 'white'" :label="`${s}x`" :aria-pressed="ed.clip.speed === s" @click="setSpeed(s)" />
      </div>
      <p class="tw:mt-1 tw:mb-0 tw:text-sm tw:text-mist">This clip now lasts {{ clock(clipLength(ed.clip), true) }}. Its sound gets higher when faster and lower when slower.</p>
    </template>

    <template v-else-if="ed.panel === 'volume' && ed.clip">
      <q-slider :model-value="ed.clip.volume" :min="0" :max="2" :step="0.05" color="primary" label :label-value="pct(ed.clip.volume)" aria-label="Volume" @pan="(p) => p === 'start' && ed.begin()" @update:model-value="(v) => (ed.begin(), (ed.clip!.volume = v!))" @change="ed.end()" />
      <q-btn flat dense padding="6px 0" color="primary" label="Use for all clips" @click="ed.edit(() => ed.doc.clips.forEach((c) => (c.volume = ed.clip!.volume)))" />
    </template>

    <template v-else-if="ed.panel === 'audio' && ed.audio">
      <div v-for="f in [{ k: 'volume' as const, label: 'Volume', max: 2 }, { k: 'fadeIn' as const, label: 'Fade in', max: 5 }, { k: 'fadeOut' as const, label: 'Fade out', max: 5 }]" :key="f.k" class="tw:flex tw:items-center tw:gap-4">
        <span class="tw:w-20 tw:text-sm">{{ f.label }}</span>
        <q-slider class="tw:flex-1" :model-value="ed.audio[f.k]" :min="0" :max="f.max" :step="0.05" color="primary" :aria-label="f.label" @update:model-value="(v) => (ed.begin(), (ed.audio![f.k] = v!))" @change="ed.end()" />
        <span class="tw:w-12 tw:text-right tw:text-sm tw:tabular-nums">{{ f.k === 'volume' ? pct(ed.audio.volume) : `${ed.audio[f.k].toFixed(1)}s` }}</span>
      </div>
    </template>

    <template v-else-if="ed.panel === 'look' && ed.clip">
      <div class="no-bar tw:-mx-4 tw:flex tw:gap-2.5 tw:overflow-x-auto tw:px-4 tw:py-1">
        <button v-for="f in [{ id: null, label: 'None', adjust: neutral() }, ...config.filters]" :key="f.id ?? 'none'" class="tw:w-16 tw:shrink-0 tw:cursor-pointer tw:border-0 tw:bg-transparent tw:p-0 tw:text-xs tw:text-white" :aria-pressed="ed.clip.filter === f.id" @click="ed.edit(() => (ed.clip!.filter = f.id))">
          <span class="tw:mb-1 tw:block tw:h-16 tw:overflow-hidden tw:rounded-md tw:bg-line" :class="ed.clip.filter === f.id && 'tw:outline-3 tw:outline-sun'"><img v-if="poster" :src="poster" alt="" class="tw:h-full tw:w-full tw:object-cover" :style="look(f.adjust)" /></span>
          {{ f.label }}
        </button>
      </div>
      <div v-if="ed.clip.filter" class="tw:flex tw:items-center tw:gap-4">
        <span class="tw:text-sm">Strength</span>
        <q-slider class="tw:flex-1" :model-value="ed.clip.filterAmount" :min="0" :max="1" :step="0.05" color="primary" aria-label="Strength" @update:model-value="(v) => (ed.begin(), (ed.clip!.filterAmount = v!))" @change="ed.end()" />
      </div>
      <q-btn flat dense padding="6px 0" color="primary" label="Use for all clips" @click="ed.edit(() => ed.doc.clips.forEach((c) => Object.assign(c, { filter: ed.clip!.filter, filterAmount: ed.clip!.filterAmount })))" />
    </template>

    <template v-else-if="ed.panel === 'adjust' && ed.clip">
      <div v-for="a in ADJUST" :key="a.key" class="tw:flex tw:items-center tw:gap-4">
        <span class="tw:w-20 tw:text-sm">{{ a.label }}</span>
        <q-slider class="tw:flex-1" :model-value="ed.clip.adjust[a.key]" :min="a.key === 'fade' ? 0 : -1" :max="1" :step="0.02" :inner-min="undefined" color="primary" :aria-label="a.label" @update:model-value="(v) => (ed.begin(), (ed.clip!.adjust[a.key] = Math.abs(v!) < 0.04 ? 0 : v!))" @change="ed.end()" />
        <span class="tw:w-8 tw:text-right tw:text-sm tw:tabular-nums">{{ Math.round(ed.clip.adjust[a.key] * 100) }}</span>
      </div>
      <q-btn flat dense padding="4px 0" color="primary" label="Reset" @click="ed.edit(() => (ed.clip!.adjust = neutral()))" />
    </template>

    <template v-else-if="ed.panel === 'transition' && ed.clip">
      <div class="no-bar tw:-mx-4 tw:flex tw:overflow-x-auto tw:px-2">
        <q-btn v-for="x in TRANSITIONS" :key="x.value" flat no-wrap padding="10px 12px" :color="transition === x.value ? 'primary' : 'white'" :label="x.label" :aria-pressed="transition === x.value" @click="setTransition(x.value)" />
      </div>
      <div v-if="ed.clip.transition" class="tw:flex tw:items-center tw:gap-4">
        <span class="tw:text-sm">Length</span>
        <q-slider class="tw:flex-1" :model-value="ed.clip.transition.duration" :min="0.2" :max="2" :step="0.1" color="primary" aria-label="Length" @update:model-value="(v) => (ed.begin(), (ed.clip!.transition!.duration = v!))" @change="ed.end()" />
        <span class="tw:w-10 tw:text-right tw:text-sm tw:tabular-nums">{{ ed.clip.transition.duration.toFixed(1) }}s</span>
      </div>
    </template>

    <template v-else-if="ed.panel === 'canvas'">
      <div class="no-bar tw:-mx-4 tw:flex tw:gap-1 tw:overflow-x-auto tw:px-3">
        <button v-for="r in RATIOS" :key="r.value" class="tw:flex tw:w-[74px] tw:shrink-0 tw:cursor-pointer tw:flex-col tw:items-center tw:justify-end tw:gap-1.5 tw:border-0 tw:bg-transparent tw:p-1 tw:text-xs" :class="ed.doc.ratio === r.value ? 'tw:text-sun' : 'tw:text-white'" :aria-label="r.label" :aria-pressed="ed.doc.ratio === r.value" @click="ed.edit(() => (ed.doc.ratio = r.value))">
          <span class="tw:rounded-xs tw:border-2 tw:border-solid tw:border-current" :class="r.value === 'original' && 'tw:border-dashed'" :style="{ width: `${r.w * 2}px`, height: `${r.h * 2}px` }" />
          {{ r.value === 'original' ? 'First clip' : r.value }}
        </button>
      </div>
      <div class="tw:mt-3 tw:flex tw:items-center tw:gap-2">
        <q-btn flat dense no-wrap padding="6px 10px" :color="ed.doc.background.type === 'blur' ? 'primary' : 'white'" label="Blur" :aria-pressed="ed.doc.background.type === 'blur'" @click="ed.edit(() => (ed.doc.background = { type: 'blur' }))" />
        <div class="swatches">
          <button v-for="c in COLORS" :key="c" :style="{ background: c }" :aria-label="`Background ${c}`" :aria-pressed="ed.doc.background.type === 'color' && ed.doc.background.color === c" @click="ed.edit(() => (ed.doc.background = { type: 'color', color: c }))" />
        </div>
      </div>
    </template>

    <template v-else-if="ed.panel === 'text' && ed.text">
      <q-input dark outlined dense autogrow color="primary" :model-value="ed.text.text" maxlength="300" input-style="max-height: 72px; font-size: 16px; user-select: text; -webkit-user-select: text" aria-label="Text" @update:model-value="(v) => (ed.begin(), (ed.text!.text = String(v ?? '')))" @blur="ed.end()" @focus="(e) => ed.text?.text === 'Your text' && (e.target as HTMLTextAreaElement).select()" />
      <div class="swatches tw:my-2.5">
        <button v-for="c in COLORS" :key="c" :style="{ background: c }" :aria-label="`Colour ${c}`" :aria-pressed="ed.text.color === c" @click="ed.edit(() => (ed.text!.color = c))" />
      </div>
      <div class="no-bar tw:-mx-4 tw:flex tw:items-center tw:overflow-x-auto tw:px-2">
        <q-btn v-for="(f, k) in FONTS" :key="k" flat dense no-wrap padding="6px 10px" :color="ed.text.font === k ? 'primary' : 'white'" :aria-pressed="ed.text.font === k" @click="ed.edit(() => (ed.text!.font = String(k)))"><span :style="{ font: f.css.replace('1px', '15px') }">{{ f.label }}</span></q-btn>
        <span class="tw:mx-1 tw:h-5 tw:w-px tw:shrink-0 tw:bg-line" />
        <q-btn v-for="s in TEXT_STYLES" :key="s.value" flat dense no-wrap padding="6px 10px" :color="ed.text.style === s.value ? 'primary' : 'white'" :label="s.label" :aria-pressed="ed.text.style === s.value" @click="ed.edit(() => (ed.text!.style = s.value))" />
      </div>
      <div class="tw:flex tw:items-center tw:gap-1">
        <span class="tw:mr-1 tw:text-sm tw:text-mist">Animation</span>
        <q-btn v-for="a in ANIMS" :key="a.value" flat dense no-wrap padding="6px 9px" :color="ed.text.anim === a.value ? 'primary' : 'white'" :label="a.label" :aria-pressed="ed.text.anim === a.value" @click="ed.edit(() => (ed.text!.anim = a.value))" />
      </div>
      <div class="tw:flex tw:items-center tw:gap-4">
        <span class="tw:text-sm tw:text-mist">Size</span>
        <q-slider class="tw:flex-1" :model-value="ed.text.size" :min="0.03" :max="0.4" :step="0.005" color="primary" aria-label="Text size" @update:model-value="(v) => (ed.begin(), (ed.text!.size = v!))" @change="ed.end()" />
      </div>
    </template>

    <template v-else-if="ed.panel === 'voice'">
      <div class="tw:flex tw:items-center tw:gap-4 tw:py-2">
        <q-btn round unelevated size="18px" :color="recorder ? 'white' : 'negative'" :text-color="recorder ? 'negative' : 'white'" :icon="recorder ? symRoundedStop : symRoundedMic" :aria-label="recorder ? 'Stop recording' : 'Start recording'" @click="recorder ? recorder.stop() : record()" />
        <p class="tw:m-0 tw:leading-snug">{{ recorder ? `Recording ${clock(recorded, true)}` : 'Tap to record from the playhead. The video plays silently while you talk.' }}</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.swatches {
  display: flex;
  flex: 1;
  justify-content: space-between;
  gap: 6px;
}
.swatches button {
  width: 30px;
  height: 30px;
  border-radius: 6px;
  border: 1px solid #414d5d;
  padding: 0;
  cursor: pointer;
}
.swatches button[aria-pressed='true'] {
  outline: 3px solid #ffb627;
  outline-offset: 2px;
}
</style>
