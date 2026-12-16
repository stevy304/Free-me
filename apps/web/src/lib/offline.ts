'use client';

/**
 * Offline videos (Plus, Family and Premium): a video from the Trail is downloaded in one quality into the browser's
 * Cache Storage, at the same addresses the player uses, so the service worker (public/sw.js) can answer them with no
 * connection. The list (title, picture, size) is kept on this device. A saved video plays for 30 days after the plan
 * was last checked online; connecting again renews that.
 */
export const OFFLINE_CACHE = 'gp-offline-v1';
const LIST_KEY = 'gp:offline:list';
const CHECK_KEY = 'gp:offline:checked';
export const OFFLINE_DAYS = 30;

export interface SavedVideo {
  id: string; title: string; durationSeconds: number; thumbnail: string | null;
  channel: { handle: string; name: string };
  /** The master playlist address the player loads (it holds only the saved quality). */
  master: string; height: number; bytes: number; savedAt: number;
}
export interface OfflineQuality { height: number; bandwidth: number; estimateBytes: number }

const abs = (u: string, base?: string) => new URL(u, base ?? window.location.origin).href;
const read = <T,>(key: string, fallback: T): T => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } };

export const offlineSupported = () => typeof window !== 'undefined' && 'caches' in window && 'serviceWorker' in navigator;
export const savedVideos = (): SavedVideo[] => read<SavedVideo[]>(LIST_KEY, []);
export const isSaved = (id: string) => savedVideos().some((v) => v.id === id);
/** When the paid plan was last confirmed online (ms), or 0. */
export const lastChecked = () => read<number>(CHECK_KEY, 0);
export const markChecked = (now = Date.now()) => write(CHECK_KEY, now);
/** Saved videos play while the plan was confirmed in the last 30 days. */
export const offlineUnlocked = (now = Date.now()) => now - lastChecked() < OFFLINE_DAYS * 86_400_000;

interface Variant { height: number; bandwidth: number; average: number; audio: string | null; inf: string; uri: string }
function parseMaster(text: string) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const variants: Variant[] = [];
  const media = new Map<string, string>();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('#EXT-X-MEDIA:') && /TYPE=AUDIO/.test(l)) { const g = /GROUP-ID="([^"]+)"/.exec(l)?.[1]; if (g && !media.has(g)) media.set(g, l); }
    if (l.startsWith('#EXT-X-STREAM-INF:') && lines[i + 1] && !lines[i + 1].startsWith('#')) {
      const res = /RESOLUTION=(\d+)x(\d+)/.exec(l);
      const bandwidth = Number(/[:,]BANDWIDTH=(\d+)/.exec(l)?.[1] ?? 0);
      variants.push({ height: res ? Math.min(Number(res[1]), Number(res[2])) : 0, bandwidth, average: Number(/AVERAGE-BANDWIDTH=(\d+)/.exec(l)?.[1] ?? bandwidth * 0.75), audio: /AUDIO="([^"]+)"/.exec(l)?.[1] ?? null, inf: l, uri: lines[i + 1] });
    }
  }
  return { variants, media };
}

/** The qualities a video can be saved in (up to 1080p), with about how much room each needs. */
export async function offlineQualities(playbackUrl: string, durationSeconds: number): Promise<OfflineQuality[]> {
  const res = await fetch(abs(playbackUrl), { credentials: 'include' });
  if (!res.ok) throw new Error('This video cannot be saved right now.');
  const { variants } = parseMaster(await res.text());
  const seen = new Set<number>();
  return variants.filter((v) => v.height && v.height <= 1080).sort((a, b) => a.height - b.height)
    .filter((v) => (seen.has(v.height) ? false : (seen.add(v.height), true)))
    .map((v) => ({ height: v.height, bandwidth: v.bandwidth, estimateBytes: Math.round(v.average * durationSeconds / 8) }));
}

/** Every file a media playlist needs: its init segment and its segments, as absolute addresses. */
function playlistFiles(text: string, base: string) {
  const files: string[] = [];
  for (const l of text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
    const map = /#EXT-X-MAP:URI="([^"]+)"/.exec(l);
    if (map) files.push(abs(map[1], base));
    else if (!l.startsWith('#')) files.push(abs(l, base));
  }
  return [...new Set(files)];
}

/**
 * Downloads a video in one quality. `onProgress` gets 0–1. Throws when the device has no room or the download stops;
 * what was downloaded so far is removed.
 */
export async function saveOffline(v: { id: string; title: string; durationSeconds: number; thumbnailUrl: string | null; thumbnailSmallUrl?: string | null; playbackUrl: string; channel: { handle: string; name: string } }, height: number, onProgress: (p: number) => void, signal?: AbortSignal) {
  if (!offlineSupported()) throw new Error('This browser cannot keep videos offline.');
  const cache = await caches.open(OFFLINE_CACHE);
  const master = abs(v.playbackUrl);
  const get = async (url: string) => {
    const r = await fetch(url, { credentials: 'include', signal });
    if (!r.ok) throw new Error('The download stopped. Check your connection and try again.');
    return r;
  };
  const stored: string[] = [];
  const keep = async (url: string, res: Response) => { await cache.put(url, res); stored.push(url); };
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
    const { variants, media } = parseMaster(await (await get(master)).text());
    const pick = variants.filter((x) => x.height === height).sort((a, b) => b.bandwidth - a.bandwidth)[0] ?? variants[0];
    if (!pick) throw new Error('This video cannot be saved.');
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
    const need = pick.average * v.durationSeconds / 8;
    if (est?.quota && est.usage !== undefined && est.quota - est.usage < need * 1.1) throw new Error('Not enough room on this device. Free some space or choose a lower quality.');
    // The playlists: the chosen picture quality and its sound.
    const variantUrl = abs(pick.uri, master);
    const variantText = await (await get(variantUrl)).text();
    const audioLine = pick.audio ? media.get(pick.audio) ?? null : null;
    const audioUri = audioLine ? /URI="([^"]+)"/.exec(audioLine)?.[1] : null;
    const audioUrl = audioUri ? abs(audioUri, master) : null;
    const audioText = audioUrl ? await (await get(audioUrl)).text() : null;
    const files = [...playlistFiles(variantText, variantUrl), ...(audioUrl && audioText ? playlistFiles(audioText, audioUrl) : [])];
    let bytes = 0;
    for (let i = 0; i < files.length; i++) {
      const r = await get(files[i]);
      const blob = await r.blob();
      bytes += blob.size;
      await keep(files[i], new Response(blob, { headers: { 'content-type': r.headers.get('content-type') ?? 'video/mp4' } }));
      onProgress((i + 1) / files.length);
    }
    const playlist = (text: string) => new Response(text, { headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
    await keep(variantUrl, playlist(variantText));
    if (audioUrl && audioText) await keep(audioUrl, playlist(audioText));
    // The master as saved: only this quality, so the player never asks for one that is not here.
    const head = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-INDEPENDENT-SEGMENTS', ...(audioLine ? [audioLine] : []), pick.inf, pick.uri];
    await keep(master, playlist(`${head.join('\n')}\n`));
    // The thumbnail, and the offline page with its scripts, so the library opens with no connection.
    const thumb = v.thumbnailSmallUrl ?? v.thumbnailUrl;
    if (thumb) await fetch(abs(thumb), { signal }).then((r) => (r.ok ? keep(abs(thumb), r) : undefined)).catch(() => undefined);
    await keepOfflinePage();
    void import('hls.js').catch(() => undefined);
    const item: SavedVideo = { id: v.id, title: v.title, durationSeconds: v.durationSeconds, thumbnail: thumb ? abs(thumb) : null, channel: { handle: v.channel.handle, name: v.channel.name }, master, height: pick.height, bytes, savedAt: Date.now() };
    write(LIST_KEY, [item, ...savedVideos().filter((x) => x.id !== v.id)]);
    write(`gp:offline:files:${v.id}`, stored);
    markChecked();
    return item;
  } catch (e) {
    await Promise.all(stored.map((u) => cache.delete(u)));
    throw e;
  }
}

/** Keeps the offline library page and the files it loads. */
async function keepOfflinePage() {
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    const res = await fetch('/offline', { cache: 'no-store' });
    if (!res.ok) return;
    const html = await res.clone().text();
    await cache.put(abs('/offline'), res);
    const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]))];
    await Promise.all(assets.map((a) => fetch(a).then((r) => (r.ok ? cache.put(abs(a), r) : undefined)).catch(() => undefined)));
  } catch { /* the page still works online */ }
}

export async function removeOffline(id: string) {
  const files = read<string[]>(`gp:offline:files:${id}`, []);
  if (offlineSupported()) { const cache = await caches.open(OFFLINE_CACHE); await Promise.all(files.map((u) => cache.delete(u))); }
  try { localStorage.removeItem(`gp:offline:files:${id}`); } catch { /* blocked */ }
  write(LIST_KEY, savedVideos().filter((x) => x.id !== id));
}

export const mb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
