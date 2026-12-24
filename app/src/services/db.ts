import { openDB, type DBSchema } from 'idb';
import type { ProjectDoc } from '../engine/types';

export interface StoredProject {
  id: string;
  name: string;
  doc: ProjectDoc;
  duration: number;
  createdAt: number;
  updatedAt: number;
  poster: string; // small JPEG data URL, kept on the phone only
  dirty: 0 | 1; // has changes the server has not seen
  deleted: 0 | 1;
}

interface Schema extends DBSchema {
  projects: { key: string; value: StoredProject };
  media: { key: string; value: Blob };
  kv: { key: string; value: unknown };
}

const db = openDB<Schema>('daycut', 1, {
  upgrade(d) {
    d.createObjectStore('projects', { keyPath: 'id' });
    d.createObjectStore('media');
    d.createObjectStore('kv');
  },
});

export const projectsDb = {
  all: async () => (await db).getAll('projects'),
  get: async (id: string) => (await db).get('projects', id),
  put: async (p: StoredProject) => void (await (await db).put('projects', p)),
  remove: async (id: string) => (await db).delete('projects', id),
};

export const kv = {
  get: async <T>(key: string) => (await (await db).get('kv', key)) as T | undefined,
  set: async (key: string, value: unknown) => void (await (await db).put('kv', value, key)),
};

export const mediaDb = {
  get: async (id: string) => (await (await db).get('media', id)) ?? null,
  put: async (id: string, blob: Blob) => void (await (await db).put('media', blob, id)),
  keys: async () => (await db).getAllKeys('media'),
  remove: async (id: string) => (await db).delete('media', id),
};
