<script setup lang="ts">
import { symRoundedQrCodeScanner } from '@quasar/extras/material-symbols-rounded';
import { onMounted, onUnmounted, ref } from 'vue';
import { buildDate, compareBuilds, errorCode, fetchBuild, parseCode, updateError, Updater, type Build } from '../services/updates';
import { size } from './format';

const installed = ref<{ version: string; build: number } | null>(null);
const offer = ref<(Build & { url: string }) | null>(null);
const text = ref('');
const checking = ref(false);
const percent = ref<number | null>(null);
/** Something the user must allow in the phone's settings first. */
const needs = ref<'camera' | 'install' | null>(null);

const label = (b: { version: string; build: number }) => [b.version, buildDate(b.build)].filter(Boolean).join(', built ');
const refresh = async () => (installed.value = await Updater.info());
let listener: { remove(): Promise<void> } | undefined;
onMounted(async () => {
  await refresh();
  listener = await Updater.addListener('progress', (e) => {
    if (percent.value !== null) percent.value = e.percent;
  });
});
onUnmounted(() => {
  void listener?.remove();
  if (percent.value !== null) void Updater.cancel();
});

async function scan() {
  text.value = '';
  offer.value = null;
  needs.value = null;
  let code: string;
  try {
    code = (await Updater.scan()).text;
  } catch (e) {
    if (errorCode(e) === 'CAMERA') {
      needs.value = 'camera';
      text.value = 'DayCut needs the camera to scan the code. Open the phone settings, choose Permissions and allow the camera.';
    }
    return;
  }
  const url = parseCode(code);
  if (!url) {
    text.value = 'This is not a DayCut update code. Run npm run qr on your computer and scan the code it shows.';
    return;
  }
  checking.value = true;
  try {
    const [found, mine] = [await fetchBuild(url), await refresh()];
    const order = compareBuilds(found.build, mine.build);
    if (order === 'newer') offer.value = { ...found, url };
    else text.value = order === 'same' ? 'You have the latest version.' : `That build is older than yours: ${label(found)}.`;
  } catch {
    text.value = 'The computer did not answer. Check that the phone is on the same Wi-Fi and npm run qr is still running.';
  }
  checking.value = false;
}

async function update() {
  text.value = '';
  needs.value = null;
  if (!(await Updater.info()).allowed) {
    needs.value = 'install';
    text.value = 'Android asks you to allow DayCut to install apps. Turn it on, come back here and tap Update. If DayCut restarts, scan the code again.';
    return;
  }
  percent.value = 0;
  try {
    await Updater.install({ url: offer.value!.url });
    text.value = 'Tap Update on the Android screen to finish. Your projects are kept.';
  } catch (e) {
    text.value = errorCode(e) === 'CANCELLED' ? 'Cancelled. Nothing has changed on this phone.' : updateError(e);
  }
  percent.value = null;
}
</script>

<template>
  <h2 class="tw:mt-9 tw:mb-1 tw:text-lg tw:leading-tight tw:font-bold">App update</h2>
  <p v-if="installed" class="tw:mt-0 tw:mb-3 tw:leading-normal">You have version {{ label(installed) }}.</p>

  <template v-if="offer">
    <p class="tw:mt-0 tw:mb-3 tw:leading-normal"><strong>New version available:</strong> {{ label(offer) }}, {{ size(offer.size) }}</p>
    <div v-if="percent !== null" class="tw:flex tw:items-center tw:gap-3">
      <q-linear-progress rounded size="10px" color="dark" :value="percent / 100" aria-label="Downloading the update" />
      <q-btn flat no-caps label="Cancel" @click="Updater.cancel()" />
    </div>
  </template>
  <div v-if="percent === null" class="tw:flex tw:flex-wrap tw:gap-3">
    <q-btn v-if="offer" unelevated color="dark" padding="10px 20px" label="Update" @click="update" />
    <q-btn :outline="!!offer" unelevated color="dark" padding="10px 20px" :icon="symRoundedQrCodeScanner" label="Scan update code" :loading="checking" @click="scan" />
  </div>
  <p class="tw:mt-3 tw:mb-0 tw:leading-normal" role="status">{{ text }}</p>
  <q-btn v-if="needs === 'camera'" class="tw:mt-2" outline color="dark" label="Open phone settings" @click="Updater.openAppSettings()" />
  <q-btn v-if="needs === 'install'" class="tw:mt-2" outline color="dark" label="Open Android setting" @click="Updater.allow()" />
</template>
