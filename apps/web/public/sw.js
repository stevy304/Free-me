/* Getplay service worker: lets the app be installed, opens it instantly (like a chat app: the last copy of a page at
   once, then the fresh one), shows a friendly page offline, keeps the app's own files (scripts, styles, fonts, icons)
   and shows push notifications. Videos and the API are not cached here, except the videos a paid member saved for
   offline (kept by the page in OFFLINE_MEDIA, src/lib/offline.ts): those are answered from there. */
const VERSION = 'fm-v3';
const OFFLINE = '/offline';
const STATIC = `${VERSION}-static`;
const PAGES = `${VERSION}-pages`;
/* Pages opened from the cache: the main ones people come back to. Sign-in, settings (forms must show what was just
   saved), admin and moderation are always fresh. */
const INSTANT = /^\/(|moments|following|explore|trail|you|collections|hub|messages|premium)$/;
/* A cached page older than this is not shown (it would look out of date): the network answers instead. */
const MAX_AGE_MS = 7 * 86400 * 1000;
/* Saved videos and the offline library page: kept across versions (never deleted on activate). */
const OFFLINE_MEDIA = 'gp-offline-v1';
const MEDIA = /\.(m3u8|m4s|mp4|ts|aac|m4a)$/;

/** A saved video's playlist: the network when there is one (every quality), the saved copy otherwise. A segment: the saved copy first. */
async function offlineMedia(req, playlist) {
  const c = await caches.open(OFFLINE_MEDIA);
  if (!playlist) { const hit = await c.match(req.url, { ignoreSearch: true }); if (hit) return hit; }
  try {
    const res = await fetch(req);
    if (res.ok || !playlist) return res;
    throw new Error(String(res.status));
  } catch (e) {
    const hit = await c.match(req.url, { ignoreSearch: true });
    if (hit) return hit;
    throw e;
  }
}
/** The offline page: the copy kept with the saved videos (newest), else the one from install. */
const offlinePage = async () => (await (await caches.open(OFFLINE_MEDIA)).match(new URL(OFFLINE, self.location.origin).href)) || caches.match(OFFLINE);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll([OFFLINE, '/free-me.svg', '/icons/icon-192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION) && k !== OFFLINE_MEDIA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/** Fetches a page and keeps a copy (with when it was fetched) for next time. */
async function fetchAndKeep(req) {
  const res = await fetch(req);
  if (res.ok && res.type === 'basic' && (res.headers.get('content-type') || '').includes('text/html')) {
    const headers = new Headers(res.headers);
    headers.set('x-fm-cached-at', String(Date.now()));
    const copy = new Response(await res.clone().blob(), { status: res.status, statusText: res.statusText, headers });
    const c = await caches.open(PAGES);
    await c.put(req.url, copy);
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Signing out or in: the kept pages were someone's own; they are dropped.
  if (req.method === 'POST' && url.origin === self.location.origin && /^\/api\/auth\/(logout|email\/verify)/.test(url.pathname)) {
    event.waitUntil(caches.delete(PAGES));
    return;
  }
  if (req.method !== 'GET') return;
  // Video files: only a saved video is ever answered from the cache; the rest goes straight through.
  if (MEDIA.test(url.pathname) && !req.headers.has('range')) {
    event.respondWith(offlineMedia(req, url.pathname.endsWith('.m3u8')));
    return;
  }
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return; // API, media and other sites: straight to the network
  if (req.mode === 'navigate') {
    // The main pages: the kept copy at once, refreshed in the background (the app then updates what is on screen).
    if (INSTANT.test(url.pathname) && !url.search) {
      event.respondWith(caches.open(PAGES).then(async (c) => {
        const hit = await c.match(req.url);
        const fresh = fetchAndKeep(req);
        if (hit && Date.now() - Number(hit.headers.get('x-fm-cached-at') || 0) < MAX_AGE_MS) {
          event.waitUntil(fresh.catch(() => undefined));
          return hit;
        }
        return fresh.catch(async () => (await c.match(req.url)) || offlinePage());
      }));
      return;
    }
    // Other pages: fresh from the network; the offline page when there is none.
    event.respondWith(fetch(req).catch(() => (url.pathname === OFFLINE ? offlinePage() : caches.match(OFFLINE).then(async (page) => (await offlinePage()) || page))));
    return;
  }
  // Build files never change under the same name: cache first.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname === '/free-me.svg') {
    event.respondWith(caches.open(STATIC).then(async (c) => {
      const hit = (await c.match(req)) || (await caches.match(req));
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
  }
});

/* Push notifications: { title, body, url, tag, icon } sent by the Getplay server. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'Getplay';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '', tag: data.tag, renotify: !!data.tag, icon: data.icon || '/icons/icon-192.png', badge: '/icons/maskable-192.png',
    data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    for (const w of wins) if (w.url === target && 'focus' in w) return w.focus();
    const any = wins.find((w) => 'navigate' in w);
    if (any) return any.navigate(target).then((w) => w && w.focus());
    return self.clients.openWindow(target);
  }));
});
