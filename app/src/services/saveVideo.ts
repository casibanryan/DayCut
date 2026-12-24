import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Media } from '@capacitor-community/media';

/** Our own Android plugin, see GallerySaverPlugin.java. */
const GallerySaver = registerPlugin<{ saveVideo(o: { path: string; name: string }): Promise<void> }>('GallerySaver');
const PIECE = 3 * 2 ** 20; // divisible by 3, so the base64 pieces join cleanly

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve((r.result as string).split(',')[1] ?? '');
    r.onerror = () => reject(r.error ?? new Error('Read failed'));
    r.readAsDataURL(blob);
  });

/** Hands the video to the phone in pieces so long videos do not run out of memory. */
async function toCache(blob: Blob, name: string): Promise<string> {
  const target = { path: `exports/${name}`, directory: Directory.Cache };
  await Filesystem.rmdir({ path: 'exports', directory: Directory.Cache, recursive: true }).catch(() => {});
  for (let at = 0; at < blob.size; at += PIECE) {
    const data = await base64(blob.slice(at, at + PIECE));
    if (at === 0) await Filesystem.writeFile({ ...target, data, recursive: true });
    else await Filesystem.appendFile({ ...target, data });
  }
  return (await Filesystem.getUri(target)).uri;
}

const cached = new WeakMap<Blob, Promise<string>>();
function fileUri(blob: Blob, name: string) {
  let p = cached.get(blob);
  if (!p) {
    p = toCache(blob, name);
    cached.set(blob, p);
    p.catch(() => cached.delete(blob));
  }
  return p;
}

export const isNative = Capacitor.isNativePlatform();

export async function saveToGallery(blob: Blob, name: string): Promise<void> {
  if (!isNative) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const path = await fileUri(blob, name);
  if (Capacitor.getPlatform() === 'android') await GallerySaver.saveVideo({ path, name });
  // Without an album, iPhone asks only for permission to add.
  else await Media.saveVideo({ path });
}

export async function shareVideo(blob: Blob, name: string): Promise<void> {
  if (isNative) await Share.share({ files: [await fileUri(blob, name)] });
  else await navigator.share({ files: [new File([blob], name, { type: blob.type })] });
}

export const canShare = (blob: Blob, name: string) =>
  isNative || !!navigator.canShare?.({ files: [new File([blob], name, { type: blob.type })] });
