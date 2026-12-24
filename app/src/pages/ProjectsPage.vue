<script setup lang="ts">
import { symRoundedAdd, symRoundedMoreVert, symRoundedMovie, symRoundedSettings } from '@quasar/extras/material-symbols-rounded';
import { useQuasar } from 'quasar';
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { clock, message } from '../components/format';
import { useProjects } from '../stores/projects';

const $q = useQuasar();
const router = useRouter();
const projects = useProjects();
onMounted(() => void projects.refresh());

/** Projects read like a diary: one heading per day. */
const days = computed(() => {
  const key = (t: number) => new Date(t).toDateString();
  const today = key(Date.now());
  const yesterday = key(Date.now() - 864e5);
  const out: { key: string; label: string; items: typeof projects.items }[] = [];
  for (const p of [...projects.items].sort((a, b) => b.createdAt - a.createdAt)) {
    const k = key(p.createdAt);
    let day = out.find((d) => d.key === k);
    if (!day) {
      const d = new Date(p.createdAt);
      const label = k === today ? 'Today' : k === yesterday ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
      out.push((day = { key: k, label, items: [] }));
    }
    day.items.push(p);
  }
  return out;
});

const supported = 'VideoDecoder' in window && 'VideoEncoder' in window;

async function start() {
  try {
    await router.push(`/edit/${await projects.create()}`);
  } catch (e) {
    $q.notify({ type: 'negative', message: message(e) });
  }
}
function rename(id: string, name: string) {
  $q.dialog({ title: 'Rename project', prompt: { model: name, type: 'text', isValid: (v) => !!v.trim() && v.length <= 120 }, ok: 'Rename', cancel: { label: 'Cancel', flat: true } }).onOk((v: string) => void projects.save(id, { name: v.trim() }));
}
function remove(id: string, name: string) {
  $q.dialog({ title: `Delete ${name}?`, message: 'The project and its copied clips are removed from this phone. Videos you exported stay in your gallery.', ok: { label: 'Delete', color: 'negative' }, cancel: { label: 'Cancel', flat: true } }).onOk(() => void projects.remove(id));
}
</script>

<template>
  <main class="tw:mx-auto tw:min-h-dvh tw:max-w-3xl tw:px-5" style="padding-top: calc(env(safe-area-inset-top) + 20px); padding-bottom: calc(env(safe-area-inset-bottom) + 110px)">
    <header class="tw:flex tw:items-center tw:justify-between">
      <h1 class="tw:m-0 tw:font-title tw:text-xl tw:leading-none tw:font-bold">DayCut</h1>
      <q-btn flat round :icon="symRoundedSettings" aria-label="Settings" to="/settings" />
    </header>

    <p v-if="!supported" class="tw:mt-6 tw:mb-0 tw:rounded-md tw:bg-white tw:p-4 tw:leading-normal" role="alert">This phone’s system is too old to edit video. Update Android System WebView in the Play Store, or update iOS to 16.4 or later.</p>

    <section v-if="projects.ready && !projects.items.length" class="tw:mt-24 tw:max-w-sm">
      <h2 class="tw:m-0 tw:font-title tw:text-5xl tw:leading-[1.02] tw:font-extrabold tw:tracking-tight">Start with today’s clips</h2>
      <p class="tw:mt-5 tw:mb-0 tw:text-lg tw:leading-normal">Pick videos and photos from your phone, cut them together and save the result to your gallery.</p>
    </section>

    <section v-for="day in days" :key="day.key" class="tw:mt-9">
      <h2 class="tw:m-0 tw:mb-4 tw:font-title tw:text-4xl tw:leading-none tw:font-extrabold tw:tracking-tight">{{ day.label }}</h2>
      <div class="tw:grid tw:grid-cols-2 tw:gap-x-4 tw:gap-y-6 tw:sm:grid-cols-3">
        <article v-for="p in day.items" :key="p.id">
          <router-link :to="`/edit/${p.id}`" class="tw:relative tw:flex tw:aspect-[4/5] tw:items-center tw:justify-center tw:overflow-hidden tw:rounded-md tw:bg-slate tw:text-mist" :aria-label="`Open ${p.name}`">
            <img v-if="p.poster" :src="p.poster" alt="" class="tw:h-full tw:w-full tw:object-cover" />
            <q-icon v-else :name="symRoundedMovie" size="40px" />
            <span class="tw:absolute tw:bottom-2 tw:left-2 tw:rounded-sm tw:bg-slate tw:px-1.5 tw:py-0.5 tw:text-xs tw:font-semibold tw:text-white tw:tabular-nums">{{ clock(p.duration) }}</span>
          </router-link>
          <div class="tw:mt-1 tw:flex tw:items-start tw:justify-between">
            <span class="tw:line-clamp-2 tw:pt-2 tw:text-[15px] tw:leading-tight tw:font-semibold">{{ p.name }}</span>
            <q-btn flat round dense :icon="symRoundedMoreVert" :aria-label="`More for ${p.name}`">
              <q-menu auto-close>
                <q-list style="min-width: 160px">
                  <q-item clickable @click="rename(p.id, p.name)"><q-item-section>Rename</q-item-section></q-item>
                  <q-item clickable @click="projects.duplicate(p.id)"><q-item-section>Duplicate</q-item-section></q-item>
                  <q-item clickable class="text-negative" @click="remove(p.id, p.name)"><q-item-section>Delete</q-item-section></q-item>
                </q-list>
              </q-menu>
            </q-btn>
          </div>
        </article>
      </div>
    </section>

    <div class="tw:pointer-events-none tw:fixed tw:inset-x-0 tw:bottom-0 tw:flex tw:justify-center tw:px-5" style="padding-bottom: calc(env(safe-area-inset-bottom) + 20px)">
      <q-btn unelevated no-caps class="tw:pointer-events-auto tw:w-full tw:max-w-sm" color="primary" text-color="dark" size="17px" padding="14px 24px" :icon="symRoundedAdd" label="New project" :disable="!supported" @click="start" />
    </div>
  </main>
</template>
