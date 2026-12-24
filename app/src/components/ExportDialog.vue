<script setup lang="ts">
import { symRoundedClose, symRoundedContentCopy, symRoundedDownload, symRoundedShare } from '@quasar/extras/material-symbols-rounded';
import { copyToClipboard, useQuasar } from 'quasar';
import { computed, onUnmounted, ref } from 'vue';
import { exportVideo, type ExportResult } from '../engine/exporter';
import { musicCredit } from '../engine/timeline';
import { loadMedia } from '../services/media';
import { canShare, isNative, saveToGallery, shareVideo } from '../services/saveVideo';
import { useConfig } from '../stores/config';
import { useEditor } from '../stores/editor';
import { clock, message, size } from './format';

const props = defineProps<{ name: string }>();
const emit = defineEmits<{ close: [] }>();
const $q = useQuasar();
const ed = useEditor();
const config = useConfig();
const progress = ref(0);
const running = ref(false);
const saving = ref(false);
const saved = ref(false);
const error = ref('');
const result = ref<ExportResult | null>(null);
const url = ref('');
const preset = computed(() => config.exports.find((x) => x.id === config.settings.exportId) ?? config.exports[0]!);
const fileName = computed(() => `${props.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'DayCut'}.${result.value?.extension ?? 'mp4'}`);
const credit = computed(() => musicCredit(ed.doc));
let job: AbortController | null = null;

async function start() {
  error.value = '';
  progress.value = 0;
  running.value = true;
  job = new AbortController();
  const awake = await navigator.wakeLock?.request('screen').catch(() => null);
  try {
    result.value = await exportVideo(ed.rawDoc(), loadMedia, {
      shortSide: preset.value.shortSide,
      fps: config.settings.fps,
      filters: config.filters,
      signal: job.signal,
      onProgress: (p) => (progress.value = p),
    });
    url.value = URL.createObjectURL(result.value.blob);
    if (isNative) await save();
  } catch (e) {
    if (!job.signal.aborted) {
      console.error(e);
      error.value = message(e);
    }
  } finally {
    running.value = false;
    void awake?.release();
  }
}
async function save() {
  saving.value = true;
  try {
    await saveToGallery(result.value!.blob, fileName.value);
    saved.value = true;
  } catch (e) {
    error.value = `The video is ready but could not be saved. ${message(e)}`;
  }
  saving.value = false;
}
async function share() {
  try {
    await shareVideo(result.value!.blob, fileName.value);
  } catch (e) {
    if (!/cancel|abort/i.test(String(e))) $q.notify({ type: 'negative', message: message(e) });
  }
}
async function copyCredit() {
  try {
    await copyToClipboard(credit.value);
    $q.notify({ message: 'Copied. Paste it into the description of your video.' });
  } catch {
    $q.notify({ type: 'negative', message: 'The credit could not be copied.' });
  }
}
function close() {
  job?.abort();
  emit('close');
}
onUnmounted(() => {
  job?.abort();
  URL.revokeObjectURL(url.value);
});
</script>

<template>
  <div class="tw:mx-auto tw:w-full tw:max-w-xl tw:rounded-t-xl tw:bg-panel tw:px-5 tw:pt-4 tw:text-white" style="padding-bottom: calc(env(safe-area-inset-bottom) + 20px)">
    <div class="tw:mb-3 tw:flex tw:items-center tw:justify-between">
      <h2 class="tw:m-0 tw:font-title tw:text-2xl tw:leading-none tw:font-bold">{{ result ? 'Your video is ready' : running ? 'Exporting' : 'Export video' }}</h2>
      <q-btn flat round :icon="symRoundedClose" :aria-label="running ? 'Cancel export' : 'Close'" @click="close" />
    </div>

    <template v-if="result">
      <video :src="url" controls playsinline class="tw:mx-auto tw:block tw:max-h-[42dvh] tw:max-w-full tw:rounded-md" />
      <p class="tw:mt-3 tw:mb-4 tw:text-mist" role="status">
        {{ saved && isNative ? 'Saved to your gallery.' : `${result.width} × ${result.height}, ${size(result.blob.size)}` }}
      </p>
      <p v-if="error" class="tw:mb-4 tw:text-alert" role="alert">{{ error }}</p>
      <div class="tw:flex tw:gap-3">
        <q-btn v-if="!saved || !isNative" class="tw:flex-1" unelevated color="primary" text-color="dark" padding="12px" :icon="symRoundedDownload" :label="isNative ? 'Save to gallery' : 'Download'" :loading="saving" @click="save" />
        <q-btn v-if="canShare(result.blob, fileName)" class="tw:flex-1" unelevated color="white" text-color="dark" padding="12px" :icon="symRoundedShare" label="Share" @click="share" />
      </div>
      <template v-if="credit">
        <p class="tw:mt-4 tw:mb-2 tw:text-sm tw:leading-normal tw:text-mist">The free music in this video must be credited. Paste this into the description when you post it.</p>
        <q-btn outline class="tw:w-full" padding="12px" :icon="symRoundedContentCopy" label="Copy music credit" @click="copyCredit" />
      </template>
    </template>

    <template v-else-if="running">
      <p class="tw:mt-6 tw:mb-3 tw:font-title tw:text-6xl tw:leading-none tw:font-extrabold tw:tabular-nums" role="status">{{ Math.floor(progress * 100) }}%</p>
      <q-linear-progress :value="progress" color="primary" size="8px" rounded instant-feedback />
      <p class="tw:mt-4 tw:mb-4 tw:text-mist">Keep DayCut open until it finishes.</p>
      <q-btn outline class="tw:w-full" padding="12px" label="Cancel export" @click="close" />
    </template>

    <template v-else>
      <div role="radiogroup" aria-label="Size">
        <button v-for="x in config.exports" :key="x.id" role="radio" :aria-checked="x.id === preset.id" class="tw:flex tw:w-full tw:cursor-pointer tw:items-baseline tw:gap-3 tw:border-0 tw:border-b tw:border-solid tw:border-line tw:bg-transparent tw:px-0 tw:py-3.5 tw:text-left tw:text-white" @click="config.update({ exportId: x.id })">
          <span class="tw:w-16 tw:text-lg tw:font-bold" :class="x.id === preset.id && 'tw:text-sun'">{{ x.label }}</span>
          <span class="tw:flex-1 tw:text-sm tw:text-mist">{{ x.note }}</span>
          <q-radio dense :model-value="preset.id" :val="x.id" color="primary" dark tabindex="-1" class="tw:pointer-events-none" aria-hidden="true" />
        </button>
      </div>
      <div class="tw:mt-4 tw:mb-5 tw:flex tw:items-center tw:justify-between">
        <span>Frames per second</span>
        <q-btn-toggle unelevated dense no-caps padding="6px 14px" color="dark" text-color="white" toggle-color="primary" toggle-text-color="dark" :model-value="config.settings.fps" :options="[24, 30, 60].map((v) => ({ label: String(v), value: v }))" @update:model-value="(v) => config.update({ fps: v })" />
      </div>
      <p v-if="error" class="tw:mb-4 tw:text-alert" role="alert">{{ error }}</p>
      <q-btn class="tw:w-full" unelevated color="primary" text-color="dark" padding="13px" size="16px" :label="`Export ${clock(ed.duration)} video`" @click="start" />
    </template>
  </div>
</template>
