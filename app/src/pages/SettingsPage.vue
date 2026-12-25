<script setup lang="ts">
import { symRoundedArrowBack } from '@quasar/extras/material-symbols-rounded';
import { onMounted, ref } from 'vue';
import AppUpdate from '../components/AppUpdate.vue';
import { size } from '../components/format';
import { RATIOS } from '../components/options';
import { api, getServer, setServer } from '../services/api';
import { canUpdate } from '../services/updates';
import { useConfig } from '../stores/config';
import { useProjects } from '../stores/projects';

const config = useConfig();
const projects = useProjects();
const server = ref('');
const status = ref('');
const checking = ref(false);
const used = ref('');

onMounted(async () => {
  server.value = await getServer();
  const e = await navigator.storage?.estimate?.();
  if (e?.usage) used.value = size(e.usage);
});

async function connect() {
  if (!/^https?:\/\/\S+$/.test(server.value.trim())) {
    status.value = 'Enter the full address, for example http://192.168.1.20:8000';
    return;
  }
  checking.value = true;
  if (server.value.trim().replace(/\/+$/, '') !== (await getServer())) await setServer(server.value);
  try {
    await api.health();
    await projects.syncNow();
    status.value = projects.sync === 'ok' ? 'Connected. Your projects are backed up.' : 'Connected, but the backup did not finish. Try again.';
  } catch {
    status.value = 'No answer from this address. Check that the server is running and on the same network.';
  }
  checking.value = false;
}
</script>

<template>
  <main class="tw:mx-auto tw:min-h-dvh tw:max-w-xl tw:px-5 tw:pb-12" style="padding-top: calc(env(safe-area-inset-top) + 16px)">
    <q-btn flat round :icon="symRoundedArrowBack" aria-label="Back to projects" class="tw:-ml-3" to="/" />
    <h1 class="tw:mt-4 tw:mb-0 tw:font-title tw:text-4xl tw:leading-none tw:font-extrabold tw:tracking-tight">Settings</h1>

    <h2 class="tw:mt-9 tw:mb-3 tw:text-lg tw:leading-tight tw:font-bold">New projects</h2>
    <q-select outlined bg-color="white" label="Shape" :model-value="config.settings.ratio" :options="RATIOS" emit-value map-options @update:model-value="(v) => config.update({ ratio: v })" />

    <h2 class="tw:mt-9 tw:mb-1 tw:text-lg tw:leading-tight tw:font-bold">Backup server</h2>
    <p class="tw:mt-0 tw:mb-3 tw:leading-normal">Stores your edits and settings. Your videos and photos never leave this phone.</p>
    <q-input v-model="server" outlined bg-color="white" label="Server address" type="url" autocapitalize="off" autocorrect="off" @keyup.enter="connect" />
    <q-btn class="tw:mt-3" unelevated color="dark" padding="10px 20px" label="Connect" :loading="checking" @click="connect" />
    <p class="tw:mt-3 tw:mb-0 tw:leading-normal" role="status">{{ status }}</p>

    <template v-if="used">
      <h2 class="tw:mt-9 tw:mb-1 tw:text-lg tw:leading-tight tw:font-bold">Space used</h2>
      <p class="tw:m-0 tw:leading-normal">{{ used }} for copies of the clips in your projects. Delete a project to free its share.</p>
    </template>

    <AppUpdate v-if="canUpdate" />
  </main>
</template>
