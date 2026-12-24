<script setup lang="ts">
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { onMounted, onUnmounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useConfig } from './stores/config';
import { useProjects } from './stores/projects';

const projects = useProjects();
const sync = () => void projects.syncNow();
onMounted(async () => {
  await useConfig().loadLocal();
  sync();
  window.addEventListener('online', sync);
});

// The editor is dark and the other screens are light, so the clock and battery icons switch too.
const route = useRoute();
if (Capacitor.isNativePlatform())
  watch(() => route.path.startsWith('/edit'), (dark) => void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {}), { immediate: true });
onUnmounted(() => window.removeEventListener('online', sync));
</script>

<template>
  <router-view />
</template>
