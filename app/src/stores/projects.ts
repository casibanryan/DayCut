import { defineStore } from 'pinia';
import { emptyDoc, structuredCloneSafe, totalDuration, uid, usedMedia } from '../engine/timeline';
import type { ProjectDoc } from '../engine/types';
import { api, ApiError } from '../services/api';
import { kv, mediaDb, projectsDb, type StoredProject } from '../services/db';
import { removeMedia } from '../services/media';
import { useConfig } from './config';

let timer: ReturnType<typeof setTimeout> | undefined;

export const useProjects = defineStore('projects', {
  state: () => ({
    items: [] as Omit<StoredProject, 'doc'>[],
    ready: false,
    sync: 'idle' as 'idle' | 'busy' | 'ok' | 'offline',
  }),
  actions: {
    async refresh() {
      const all = await projectsDb.all();
      this.items = all
        .filter((p) => !p.deleted)
        .map(({ doc: _doc, ...rest }) => rest)
        .sort((a, b) => b.updatedAt - a.updatedAt);
      this.ready = true;
    },
    async create(): Promise<string> {
      const now = Date.now();
      const name = new Date(now).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
      const p: StoredProject = { id: uid(), name, doc: emptyDoc(useConfig().settings.ratio), duration: 0, createdAt: now, updatedAt: now, poster: '', dirty: 1, deleted: 0 };
      await projectsDb.put(p);
      await this.refresh();
      return p.id;
    },
    /** Saves on the phone straight away; the server copy follows a few seconds later. */
    async save(id: string, change: { doc?: ProjectDoc; name?: string; poster?: string }) {
      const p = await projectsDb.get(id);
      if (!p || p.deleted) return;
      if (change.doc) {
        p.doc = structuredCloneSafe(change.doc);
        p.duration = totalDuration(p.doc);
      }
      if (change.name) p.name = change.name;
      if (change.poster !== undefined) p.poster = change.poster;
      p.updatedAt = Math.max(Date.now(), p.updatedAt + 1);
      p.dirty = 1;
      await projectsDb.put(p);
      await this.refresh();
      this.syncSoon();
    },
    async duplicate(id: string) {
      const p = await projectsDb.get(id);
      if (!p) return;
      const now = Date.now();
      await projectsDb.put({ ...p, id: uid(), name: `${p.name} copy`.slice(0, 120), createdAt: now, updatedAt: now, dirty: 1 });
      await this.refresh();
      this.syncSoon();
    },
    async remove(id: string) {
      const p = await projectsDb.get(id);
      if (!p) return;
      await projectsDb.put({ ...p, deleted: 1, dirty: 1 });
      await this.refresh();
      await this.cleanMedia();
      this.syncSoon();
    },
    /** Free the space of clips no project uses. Only call while the editor is closed: undo may still need them. */
    async cleanMedia() {
      const used = new Set<string>();
      for (const p of await projectsDb.all()) if (!p.deleted) for (const m of usedMedia(p.doc)) used.add(m);
      for (const key of await mediaDb.keys()) if (!used.has(key)) await removeMedia(key);
    },
    syncSoon() {
      clearTimeout(timer);
      timer = setTimeout(() => void this.syncNow(), 3000);
    },
    async syncNow(retry = true): Promise<void> {
      if (this.sync === 'busy') return this.syncSoon();
      this.sync = 'busy';
      try {
        await useConfig().refresh();
        for (const p of await projectsDb.all()) {
          if (!p.dirty) continue;
          if (p.deleted) {
            await api.deleteProject(p.id);
            await projectsDb.remove(p.id);
            continue;
          }
          await api.saveProject({ id: p.id, name: p.name, doc: p.doc, duration: p.duration, created_at: p.createdAt, updated_at: p.updatedAt });
          const now = await projectsDb.get(p.id);
          if (now && now.updatedAt === p.updatedAt && !now.deleted) await projectsDb.put({ ...now, dirty: 0 });
        }
        const local = new Set((await projectsDb.all()).map((p) => p.id));
        for (const r of await api.projects()) {
          if (local.has(r.id)) continue;
          const full = await api.project(r.id);
          await projectsDb.put({ id: r.id, name: r.name, doc: full.doc, duration: r.duration, createdAt: r.created_at, updatedAt: r.updated_at, poster: '', dirty: 0, deleted: 0 });
        }
        await this.refresh();
        this.sync = 'ok';
      } catch (e) {
        this.sync = 'offline';
        if (e instanceof ApiError && e.status === 401 && retry) {
          // The server no longer knows this phone (new or reset database): sign up again and send everything.
          await kv.set('token', '');
          for (const p of await projectsDb.all()) await projectsDb.put({ ...p, dirty: 1 });
          return this.syncNow(false);
        }
        if (!(e instanceof ApiError)) console.error('Sync failed', e);
      }
    },
  },
});
