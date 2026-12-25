<script setup lang="ts">
import { symRoundedClose, symRoundedOpenInNew, symRoundedPause, symRoundedPlayArrow, symRoundedSearch, symRoundedFolderOpen } from '@quasar/extras/material-symbols-rounded';
import { useQuasar } from 'quasar';
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { MediaRef } from '../engine/types';
import { importTrack, loadTracks, MOODS, openSite, previewUrl, searchTracks, SITES, type Loaded, type Site, type Track } from '../services/music';
import { clock, message } from './format';

const emit = defineEmits<{ close: []; phone: []; site: [Site]; use: [MediaRef] }>();
const $q = useQuasar();
const PAGE = 40;

const tab = ref<'online' | 'free'>('online');
const tracks = shallowRef<Loaded<Track> | null>(null);
const error = ref('');
const query = ref('');
const mood = ref<string | null>(null);
const shown = ref(PAGE);
const found = computed(() => searchTracks(tracks.value?.items ?? [], query.value, mood.value));
watch([query, mood], () => (shown.value = PAGE));

async function load() {
  error.value = '';
  try {
    tracks.value ??= await loadTracks();
  } catch (e) {
    error.value = message(e);
  }
}
watch(tab, () => {
  stop();
  if (tab.value === 'free') void load();
});

/** The site the user went to last, so its next step stands out when they come back. */
const visited = ref('');
function visit(s: Site) {
  if (!navigator.onLine) {
    $q.notify({ type: 'negative', message: `You are offline. ${s.name} needs a connection.` });
    return;
  }
  visited.value = s.name;
  openSite(s);
}

const playing = ref('');
const audio = new Audio();
audio.onended = () => stop();
audio.onerror = () => {
  if (!playing.value) return; // clearing the source also ends up here
  stop();
  $q.notify({ type: 'negative', message: 'This preview cannot be played. Check your connection.' });
};
function stop() {
  playing.value = '';
  audio.pause();
  audio.removeAttribute('src');
}
function preview(t: Track) {
  if (playing.value === t.file) return stop();
  playing.value = t.file;
  audio.src = previewUrl(t);
  audio.play().catch(() => {}); // a real failure reaches onerror
}

const fetching = ref<{ file: string; progress: number } | null>(null);
let job: AbortController | null = null;
async function use(t: Track) {
  stop();
  const mine = (job = new AbortController());
  fetching.value = { file: t.file, progress: 0 };
  try {
    const m = await importTrack(t, mine.signal, (p) => fetching.value && (fetching.value.progress = p));
    emit('use', m);
  } catch (e) {
    if (!mine.signal.aborted) $q.notify({ type: 'negative', message: message(e), timeout: 6000 });
  }
  if (job === mine) fetching.value = null;
}
function cancel() {
  job?.abort();
  fetching.value = null;
}

const mobileData = (navigator as { connection?: { type?: string } }).connection?.type === 'cellular';
onUnmounted(() => {
  job?.abort();
  stop();
});
</script>

<template>
  <div class="editor tw:flex tw:h-dvh tw:flex-col tw:bg-slate tw:text-white" style="padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom)">
    <header class="tw:flex tw:items-center tw:justify-between tw:px-2 tw:py-2">
      <q-btn flat round :icon="symRoundedClose" aria-label="Close music" @click="emit('close')" />
      <h2 class="tw:m-0 tw:text-base tw:leading-tight tw:font-semibold">Add music</h2>
      <q-btn flat no-wrap padding="8px 10px" :icon="symRoundedFolderOpen" label="From this phone" @click="emit('phone')" />
    </header>
    <div class="tw:flex tw:gap-1 tw:px-3">
      <q-btn flat padding="8px 12px" :color="tab === 'online' ? 'primary' : 'white'" label="Find music online" :aria-pressed="tab === 'online'" @click="tab = 'online'" />
      <q-btn flat padding="8px 12px" :color="tab === 'free' ? 'primary' : 'white'" label="Free library" :aria-pressed="tab === 'free'" @click="tab = 'free'" />
    </div>

    <div v-if="tab === 'online'" class="tw:min-h-0 tw:flex-1 tw:overflow-y-auto tw:px-4 tw:pb-4">
      <p class="tw:mt-3 tw:mb-2 tw:leading-normal">Open a site, download the song you like, then come back here to add it.</p>
      <ul class="tw:m-0 tw:list-none tw:p-0">
        <li v-for="s in SITES" :key="s.name" class="tw:border-0 tw:border-b tw:border-solid tw:border-line tw:py-4">
          <h3 class="tw:m-0 tw:text-base tw:leading-tight tw:font-semibold">{{ s.name }}</h3>
          <p class="tw:mt-1 tw:mb-3 tw:text-sm tw:leading-normal tw:text-mist">{{ s.about }} {{ s.licence }}</p>
          <div class="tw:flex tw:flex-wrap tw:gap-2">
            <q-btn :unelevated="visited !== s.name" :outline="visited === s.name" padding="8px 16px" :color="visited === s.name ? 'white' : 'primary'" :text-color="visited === s.name ? undefined : 'dark'" :icon-right="symRoundedOpenInNew" :label="`Open ${s.name}`" @click="visit(s)" />
            <q-btn v-if="visited === s.name" unelevated padding="8px 16px" color="primary" text-color="dark" label="Add downloaded song" @click="emit('site', s)" />
          </div>
        </li>
      </ul>
      <p class="tw:mt-4 tw:mb-0 tw:text-sm tw:leading-normal tw:text-mist">For a famous song, export your video and add the song in TikTok or Reels when you post. Those apps have the rights to it.</p>
    </div>
    <div v-else-if="error" class="tw:px-5 tw:pt-8">
      <p class="tw:mb-4 tw:leading-normal" role="alert">{{ error }}</p>
      <q-btn outline padding="10px 20px" label="Try again" @click="load" />
    </div>
    <div v-else-if="!tracks" class="tw:flex tw:flex-1 tw:items-center tw:justify-center"><q-spinner color="primary" size="36px" aria-label="Loading" /></div>

    <template v-else>
      <div class="tw:px-4 tw:pt-2">
        <q-input v-model="query" dark outlined dense clearable color="primary" type="search" placeholder="Title, mood or instrument" aria-label="Search music" input-style="font-size: 16px; user-select: text; -webkit-user-select: text">
          <template #prepend><q-icon :name="symRoundedSearch" /></template>
        </q-input>
      </div>
      <div class="no-bar tw:flex tw:shrink-0 tw:overflow-x-auto tw:px-3 tw:py-1" aria-label="Mood">
        <q-btn v-for="m in MOODS" :key="m" class="tw:shrink-0" flat dense no-wrap padding="8px 10px" :color="mood === m ? 'primary' : 'white'" :label="m" :aria-pressed="mood === m" @click="mood = mood === m ? null : m" />
      </div>
      <p v-if="tracks.offline" class="tw:mx-4 tw:my-1 tw:text-sm tw:leading-normal tw:text-sun" role="status">You are offline. Previews and new tracks need a connection.</p>
      <p v-else-if="mobileData" class="tw:mx-4 tw:my-1 tw:text-sm tw:leading-normal tw:text-sun">You are on mobile data. A track is about 5 to 12 MB.</p>
      <ul class="tw:m-0 tw:min-h-0 tw:flex-1 tw:list-none tw:overflow-y-auto tw:px-4 tw:pt-0 tw:pb-4">
        <li v-for="t in found.slice(0, shown)" :key="t.file" class="tw:flex tw:items-center tw:gap-2 tw:border-0 tw:border-b tw:border-solid tw:border-line tw:py-2">
          <q-btn flat round :icon="playing === t.file ? symRoundedPause : symRoundedPlayArrow" :color="playing === t.file ? 'primary' : 'white'" :aria-label="`${playing === t.file ? 'Stop' : 'Preview'} ${t.title}`" @click="preview(t)" />
          <div class="tw:min-w-0 tw:flex-1">
            <div class="tw:truncate tw:leading-tight tw:font-semibold">{{ t.title }}</div>
            <div class="tw:truncate tw:pt-0.5 tw:text-sm tw:text-mist">{{ [clock(t.seconds), ...t.moods].join(', ') }}</div>
          </div>
          <template v-if="fetching?.file === t.file">
            <span class="tw:text-sm tw:tabular-nums" role="status">{{ Math.floor(fetching.progress * 100) }}%</span>
            <q-btn flat dense padding="8px 10px" label="Cancel" @click="cancel" />
          </template>
          <q-btn v-else unelevated dense padding="6px 16px" color="primary" text-color="dark" label="Use" :aria-label="`Use ${t.title}`" :disable="!!fetching" @click="use(t)" />
        </li>
        <li v-if="!found.length" class="tw:py-8 tw:leading-normal">No music matches. Try another word or mood.</li>
        <li v-if="found.length > shown" class="tw:pt-3 tw:text-center"><q-btn flat color="primary" label="Show more" @click="shown += PAGE" /></li>
        <li class="tw:pt-4 tw:text-sm tw:leading-normal tw:text-mist">Music by Kevin MacLeod, incompetech.com. Free to use when you credit it. You can copy the credit after you export.</li>
      </ul>
    </template>
  </div>
</template>
