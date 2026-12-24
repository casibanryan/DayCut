import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { ExportPreset, FilterPreset, ProjectDoc } from '../engine/types';
import { kv } from './db';

/** Change this to your deployed server before you release the app. It can also be set in Settings. */
export const DEFAULT_SERVER = Capacitor.getPlatform() === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000';

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(status ? `The server answered ${status}` : 'The server cannot be reached');
  }
}

export const getServer = async () => (await kv.get<string>('server')) || DEFAULT_SERVER;

export async function setServer(url: string) {
  await kv.set('server', url.trim().replace(/\/+$/, ''));
  await kv.set('token', '');
}

async function call<T>(method: string, path: string, body?: unknown, token = ''): Promise<T> {
  const url = `${await getServer()}/api${path}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let status: number;
  let data: unknown;
  try {
    if (Capacitor.isNativePlatform()) {
      const r = await CapacitorHttp.request({ method, url, headers, ...(body ? { data: body } : {}), connectTimeout: 8000, readTimeout: 8000 });
      ({ status, data } = r);
    } else {
      const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : null, signal: AbortSignal.timeout(8000) });
      status = r.status;
      data = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
    }
  } catch {
    throw new ApiError(0);
  }
  if (status >= 400) throw new ApiError(status);
  return data as T;
}

/** Each install signs in with its own token, created the first time it reaches the server. */
async function authed<T>(method: string, path: string, body?: unknown): Promise<T> {
  let token = await kv.get<string>('token');
  if (!token) {
    token = (await call<{ token: string }>('POST', '/devices', {})).token;
    await kv.set('token', token);
  }
  return call<T>(method, path, body, token);
}

export interface RemoteSummary {
  id: string;
  name: string;
  duration: number;
  created_at: number;
  updated_at: number;
}

export const api = {
  health: () => call<{ status: string }>('GET', '/health'),
  catalog: () => call<{ filters?: FilterPreset[]; exports?: ExportPreset[] }>('GET', '/catalog'),
  projects: () => authed<RemoteSummary[]>('GET', '/projects'),
  project: (id: string) => authed<RemoteSummary & { doc: ProjectDoc }>('GET', `/projects/${id}`),
  saveProject: (p: RemoteSummary & { doc: ProjectDoc }) => authed<{ saved: boolean }>('PUT', `/projects/${p.id}`, p),
  deleteProject: (id: string) => authed<null>('DELETE', `/projects/${id}`),
  settings: () => authed<{ data: Record<string, unknown> }>('GET', '/settings'),
  saveSettings: (data: Record<string, unknown>) => authed('PUT', '/settings', { data }),
};
