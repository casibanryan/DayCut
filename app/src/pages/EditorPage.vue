<script setup lang="ts">
import {
  symRoundedArrowBack, symRoundedAspectRatio, symRoundedChevronLeft, symRoundedChevronRight, symRoundedContentCopy, symRoundedContentCut, symRoundedCrop, symRoundedDelete, symRoundedEdit,
  symRoundedFitScreen, symRoundedFlare, symRoundedMic, symRoundedMusicNote, symRoundedPause, symRoundedPalette, symRoundedPlayArrow, symRoundedRedo, symRoundedSpeed, symRoundedSwapHoriz,
  symRoundedTitle, symRoundedTune, symRoundedUndo, symRoundedVolumeUp,
} from '@quasar/extras/material-symbols-rounded';
import { useQuasar } from 'quasar';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import CropDialog from '../components/CropDialog.vue';
import ExportDialog from '../components/ExportDialog.vue';
import { clock, message } from '../components/format';
import MusicDialog from '../components/MusicDialog.vue';
import PreviewStage from '../components/PreviewStage.vue';
import TimelineView from '../components/TimelineView.vue';
import ToolPanel from '../components/ToolPanel.vue';
import type { MediaRef } from '../engine/types';
import { projectsDb } from '../services/db';
import { hasAudioPicker, importFile, pickAudio, thumbnails } from '../services/media';
import { ncsCredit, type Site } from '../services/music';
import { useEditor, type Panel } from '../stores/editor';
import { useProjects } from '../stores/projects';

const $q = useQuasar();
const route = useRoute();
const router = useRouter();
const ed = useEditor();
const projects = useProjects();
const id = String(route.params.id);
const name = ref('');
const ready = ref(false);
const busy = ref('');
const cropping = ref(false);
const exporting = ref(false);
const choosingMusic = ref(false);

onMounted(async () => {
  const p = await projectsDb.get(id);
  if (!p || p.deleted) return void router.replace('/');
  name.value = p.name;
  ed.open(id, p.doc);
  ready.value = true;
  document.addEventListener('visibilitychange', leave);
  window.addEventListener('keydown', keys);
});
onBeforeUnmount(async () => {
  document.removeEventListener('visibilitychange', leave);
  window.removeEventListener('keydown', keys);
  if (!ready.value) return;
  if (ed.playing) ed.toggle();
  ed.end();
  await save();
  // Undo is gone once the editor closes, so clips nobody uses can go too.
  await projects.cleanMedia();
});

let timer: ReturnType<typeof setTimeout> | undefined;
let unsaved = false;
watch(
  () => ed.doc,
  () => {
    if (!ready.value) return;
    unsaved = true;
    clearTimeout(timer);
    timer = setTimeout(() => void save(), 600);
  },
  { deep: true },
);
async function save() {
  clearTimeout(timer);
  if (!unsaved) return;
  unsaved = false;
  const first = ed.doc.clips[0];
  const m = first && ed.doc.media[first.mediaId];
  try {
    await projects.save(id, { doc: ed.rawDoc(), poster: (m && thumbnails(m)?.images[0]) ?? '' });
  } catch (e) {
    unsaved = true;
    $q.notify({ type: 'negative', message: `Your last change is not saved. ${message(e)}` });
  }
}
function leave() {
  if (!document.hidden) return;
  if (ed.playing) ed.toggle();
  void save();
}
function keys(e: KeyboardEvent) {
  if ((e.target as HTMLElement).closest('input, textarea') || cropping.value || exporting.value || choosingMusic.value) return;
  const mod = e.metaKey || e.ctrlKey;
  if (e.code === 'Space' && !(e.target as HTMLElement).closest('button, [role=button]')) ed.toggle();
  else if (mod && e.key.toLowerCase() === 'z') e.shiftKey ? ed.redo() : ed.undo();
  else if (e.key === 'Delete' || e.key === 'Backspace') ed.remove();
  else if (!mod && e.key.toLowerCase() === 's') split();
  else return;
  e.preventDefault();
}

function pick(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple });
    input.style.display = 'none';
    const done = (files: File[]) => {
      input.remove();
      resolve(files);
    };
    input.onchange = () => done([...(input.files ?? [])]);
    input.oncancel = () => done([]);
    document.body.append(input); // iPhone drops the result of an input that is not in the page
    input.click();
  });
}
async function bring(accept: string, multiple: boolean, want: 'visual' | 'audio') {
  if (ed.playing) ed.toggle();
  let files: File[] = [];
  try {
    if (want === 'audio' && hasAudioPicker) files = [await pickAudio()].filter((f) => f !== null);
    else files = await pick(accept, multiple);
  } catch (e) {
    $q.notify({ type: 'negative', message: message(e), timeout: 6000 });
  }
  const refs = [];
  for (const [i, f] of files.entries()) {
    busy.value = files.length > 1 ? `Adding ${i + 1} of ${files.length}` : 'Adding';
    try {
      refs.push(await importFile(f, want));
    } catch (e) {
      $q.notify({ type: 'negative', message: message(e), timeout: 6000 });
    }
  }
  busy.value = '';
  return refs;
}
const addClips = async () => ed.addMedia(await bring('video/*,image/*', true, 'visual'));
function openMusic() {
  if (ed.playing) ed.toggle();
  choosingMusic.value = true;
}
async function musicFromPhone() {
  choosingMusic.value = false;
  (await bring('audio/*', false, 'audio')).forEach((m) => ed.addAudio(m));
}
/** Adds a song the user downloaded from a site. The music screen stays open until a song is chosen. */
async function musicFromSite(site: Site) {
  const [m] = await bring('audio/*', false, 'audio');
  if (!m) return;
  if (!site.credit) return useTrack(m);
  $q.dialog({
    title: `Credit for ${site.name}`,
    message: `${site.name} is free when you credit the song. Tap Copy credit on the song's page and paste it here. DayCut gives you the text again after you export.`,
    prompt: { model: site.credit(m.name), type: 'textarea', isValid: (v) => !!v.trim() },
    ok: 'Add song',
    cancel: { label: 'Cancel', flat: true },
  }).onOk((text: string) => useTrack({ ...m, credit: { title: '', source: ncsCredit(text) } }));
}
function useTrack(m: MediaRef) {
  choosingMusic.value = false;
  ed.addAudio(m);
}
const replace = async () => {
  const [m] = await bring('video/*,image/*', false, 'visual');
  if (m) ed.replaceMedia(m);
};
function split() {
  if (!ed.split()) $q.notify({ message: 'Move the playhead away from the edge of the clip to split it.' });
}
function rename() {
  $q.dialog({ title: 'Rename project', prompt: { model: name.value, type: 'text', isValid: (v) => !!v.trim() && v.length <= 120 }, ok: 'Rename', cancel: { label: 'Cancel', flat: true } }).onOk((v: string) => {
    name.value = v.trim();
    void projects.save(id, { name: name.value });
  });
}

interface Tool {
  label: string;
  icon: string;
  run: () => unknown;
  off?: boolean;
}
const open = (p: Panel) => () => (ed.panel = p);
const tools = computed<Tool[]>(() => {
  const cut: Tool = { label: 'Split', icon: symRoundedContentCut, run: split };
  const copy: Tool = { label: 'Duplicate', icon: symRoundedContentCopy, run: ed.duplicate };
  const del: Tool = { label: 'Delete', icon: symRoundedDelete, run: ed.remove };
  if (ed.clip) {
    const c = ed.clip;
    const i = ed.doc.clips.indexOf(c);
    const all: Tool[] = [
      cut,
      del,
      { label: 'Crop', icon: symRoundedCrop, run: () => (cropping.value = true) },
      { label: 'Speed', icon: symRoundedSpeed, run: open('speed') },
      { label: 'Volume', icon: symRoundedVolumeUp, run: open('volume'), off: !ed.clipMedia?.hasAudio },
      { label: 'Filter', icon: symRoundedPalette, run: open('look') },
      { label: 'Adjust', icon: symRoundedTune, run: open('adjust') },
      { label: c.fit === 'fit' ? 'Fill' : 'Fit', icon: symRoundedFitScreen, run: () => ed.edit(() => Object.assign(c, { fit: c.fit === 'fit' ? 'fill' : 'fit', zoom: 1, offsetX: 0, offsetY: 0 })) },
      { label: 'Transition', icon: symRoundedFlare, run: open('transition'), off: i === 0 },
      { label: 'Replace', icon: symRoundedSwapHoriz, run: replace },
      copy,
      { label: 'Move left', icon: symRoundedChevronLeft, run: () => ed.move(c.id, i - 1), off: i === 0 },
      { label: 'Move right', icon: symRoundedChevronRight, run: () => ed.move(c.id, i + 1), off: i === ed.doc.clips.length - 1 },
    ];
    return all;
  }
  if (ed.audio) return [cut, del, { label: 'Volume', icon: symRoundedVolumeUp, run: open('audio') }, copy];
  if (ed.text) return [{ label: 'Edit', icon: symRoundedEdit, run: open('text') }, del, copy];
  const empty = !ed.doc.clips.length;
  return [
    { ...cut, off: empty },
    { label: 'Text', icon: symRoundedTitle, run: ed.addText, off: empty },
    { label: 'Music', icon: symRoundedMusicNote, run: openMusic, off: empty },
    { label: 'Voice', icon: symRoundedMic, run: open('voice'), off: empty },
    { label: 'Shape', icon: symRoundedAspectRatio, run: open('canvas') },
  ];
});
</script>

<template>
  <main v-if="ready" class="editor tw:flex tw:h-dvh tw:flex-col tw:overflow-hidden tw:bg-slate tw:text-white" style="padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom)">
    <header class="tw:flex tw:items-center tw:gap-1 tw:px-2 tw:py-2">
      <q-btn flat round :icon="symRoundedArrowBack" aria-label="Back to projects" to="/" />
      <button class="tw:min-w-0 tw:flex-1 tw:cursor-pointer tw:truncate tw:border-0 tw:bg-transparent tw:text-left tw:text-base tw:font-semibold tw:text-white" @click="rename">{{ name }}</button>
      <q-btn unelevated color="primary" text-color="dark" padding="7px 18px" label="Export" :disable="!ed.doc.clips.length" @click="ed.playing && ed.toggle(), (exporting = true)" />
    </header>

    <PreviewStage v-show="ed.doc.clips.length" />
    <div v-if="!ed.doc.clips.length" class="tw:flex tw:flex-1 tw:flex-col tw:items-start tw:justify-center tw:px-7">
      <h1 class="tw:m-0 tw:font-title tw:text-4xl tw:leading-[1.05] tw:font-extrabold tw:tracking-tight">Add your first clips</h1>
      <p class="tw:mt-3 tw:mb-6 tw:leading-normal tw:text-mist">Pick several at once. They line up in the order you choose them.</p>
      <q-btn unelevated color="primary" text-color="dark" size="16px" padding="12px 24px" label="Choose videos and photos" @click="addClips" />
    </div>

    <template v-if="ed.doc.clips.length">
      <div class="tw:flex tw:items-center tw:px-3 tw:py-1">
        <span class="tw:flex-1 tw:text-sm tw:tabular-nums">{{ clock(ed.time, true) }} <span class="tw:text-mist">/ {{ clock(ed.duration, true) }}</span></span>
        <q-btn flat round :icon="ed.playing ? symRoundedPause : symRoundedPlayArrow" size="15px" :aria-label="ed.playing ? 'Pause' : 'Play'" @click="ed.toggle()" />
        <span class="tw:flex tw:flex-1 tw:justify-end">
          <q-btn flat round :icon="symRoundedUndo" aria-label="Undo" :disable="!ed.undoStack.length" @click="ed.undo()" />
          <q-btn flat round :icon="symRoundedRedo" aria-label="Redo" :disable="!ed.redoStack.length" @click="ed.redo()" />
        </span>
      </div>
      <TimelineView @add="addClips" />
    </template>

    <div class="tw:border-0 tw:border-t tw:border-solid tw:border-line tw:bg-panel tw:pt-2">
      <ToolPanel v-if="ed.panel" />
      <nav v-else class="no-bar tw:flex tw:overflow-x-auto tw:px-1 tw:pb-1" aria-label="Tools">
        <q-btn v-for="t in tools" :key="t.label" flat stack no-wrap class="tool" :icon="t.icon" :label="t.label" :disable="!!t.off" @click="t.run()" />
      </nav>
    </div>

    <q-dialog v-model="cropping" maximized transition-show="fade" transition-hide="fade"><CropDialog @close="cropping = false" /></q-dialog>
    <q-dialog v-model="choosingMusic" maximized transition-show="fade" transition-hide="fade"><MusicDialog @close="choosingMusic = false" @phone="musicFromPhone" @site="musicFromSite" @use="useTrack" /></q-dialog>
    <q-dialog v-model="exporting" position="bottom" full-width persistent><ExportDialog :name="name" @close="exporting = false" /></q-dialog>
    <q-inner-loading :showing="!!busy" dark :label="busy" color="primary" />
  </main>
</template>
