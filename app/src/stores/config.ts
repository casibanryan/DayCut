import { defineStore } from 'pinia';
import seed from '../../../backend/app/catalog.json';
import type { ExportPreset, FilterPreset, Ratio } from '../engine/types';
import { api } from '../services/api';
import { kv } from '../services/db';

export interface Settings {
  ratio: Ratio;
  exportId: string;
  fps: number;
}

/** Presets and settings. The server's SQLite is the source; the last copy works offline. */
export const useConfig = defineStore('config', {
  state: () => ({
    filters: seed.filters as FilterPreset[],
    exports: seed.exports as ExportPreset[],
    settings: { ratio: '9:16', exportId: '1080', fps: 30 } as Settings,
  }),
  actions: {
    async loadLocal() {
      const c = await kv.get<{ filters?: FilterPreset[]; exports?: ExportPreset[] }>('catalog');
      if (c?.filters?.length) this.filters = c.filters;
      if (c?.exports?.length) this.exports = c.exports;
      Object.assign(this.settings, await kv.get<Settings>('settings'));
    },
    async refresh() {
      const c = await api.catalog();
      await kv.set('catalog', c);
      if (await kv.get('settingsDirty')) await this.push();
      else {
        const { data } = await api.settings();
        if (Object.keys(data).length) await kv.set('settings', { ...this.settings, ...data });
      }
      await this.loadLocal();
    },
    async update(change: Partial<Settings>) {
      Object.assign(this.settings, change);
      await kv.set('settings', { ...this.settings });
      await kv.set('settingsDirty', true);
      void this.push().catch(() => {});
    },
    async push() {
      await api.saveSettings({ ...this.settings });
      await kv.set('settingsDirty', false);
    },
  },
});
