export function clock(t: number, tenths = false): string {
  const v = tenths ? Math.floor(t * 10 + 1e-6) / 10 : Math.round(t);
  const m = Math.floor(v / 60);
  const s = v - m * 60;
  return `${m}:${tenths ? s.toFixed(1).padStart(4, '0') : String(s).padStart(2, '0')}`;
}

export const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);

export const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Try again.');
