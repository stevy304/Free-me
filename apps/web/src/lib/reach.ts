/**
 * Reach, like YouTube Studio (API: media/sources.ts):
 * - impressions: a video card at least half on screen for at least one second, sent in small batches;
 * - traffic source: which list a viewer opened the video from (For you, search, related…), remembered for the tab and
 *   sent with the view, so creators see where views come from and the platform sees which recommendations work.
 *
 * Cards mark themselves with `data-vid` (and `data-reason` in "For you"); a list can name its source with `data-src`,
 * otherwise the page decides (the watch page's cards are "related", search results are "search"…).
 */

export type Source = 'for-you' | 'home' | 'subscriptions' | 'explore' | 'search' | 'related' | 'channel' | 'playlist' | 'history' | 'moments' | 'notifications' | 'external' | 'direct';
export interface Attribution { source: Source; reason?: string; position?: number }

const FROM_KEY = 'fm:from';
/** A click remembered longer than this no longer explains a view. */
const FROM_MAX_AGE_MS = 60 * 60_000;
const VISIBLE_MS = 1000;
const SEND_EVERY_MS = 5000;

/** The page's own lists, when a list does not say. Null: not a list we count (Creator Hub, admin…). */
export function sourceFromPath(path: string): Source | null {
  if (path === '/') return 'home';
  if (path.startsWith('/following')) return 'subscriptions';
  if (path.startsWith('/explore')) return 'explore';
  if (path.startsWith('/results')) return 'search';
  if (path.startsWith('/watch')) return 'related';
  if (path.startsWith('/@') || (path.startsWith('/channel/') && !path.startsWith('/channel/create'))) return 'channel';
  if (path.startsWith('/collection')) return 'playlist';
  if (path.startsWith('/trail')) return 'history';
  if (path.startsWith('/moments')) return 'moments';
  return null;
}

function describe(card: HTMLElement): (Attribution & { videoId: string }) | null {
  const videoId = card.dataset.vid;
  if (!videoId) return null;
  const list = card.parentElement?.closest<HTMLElement>('[data-src]') ?? null;
  const source = (list?.dataset.src as Source | undefined) ?? sourceFromPath(location.pathname);
  if (!source) return null;
  // Place in its list: in the named list, else in the nearest section, else on the page.
  const scope: ParentNode = list ?? card.parentElement?.closest('section') ?? document;
  const position = Array.prototype.indexOf.call(scope.querySelectorAll('[data-vid]'), card) + 1;
  return { videoId, source, reason: card.dataset.reason, position: position > 0 ? position : undefined };
}

/** Remember where the viewer opened a video from (for links that are not cards, such as notifications). */
export function rememberSource(videoId: string, a: Attribution) {
  try { sessionStorage.setItem(FROM_KEY, JSON.stringify({ v: videoId, ...a, at: Date.now() })); } catch { /* private mode */ }
}

/** Where this playback came from: the card clicked in this tab, another site, or typed/bookmarked ("direct"). */
export function sourceFor(videoId: string): Attribution {
  try {
    const d = JSON.parse(sessionStorage.getItem(FROM_KEY) ?? 'null') as (Attribution & { v: string; at: number }) | null;
    if (d && d.v === videoId && Date.now() - d.at < FROM_MAX_AGE_MS) return { source: d.source, reason: d.reason, position: d.position };
  } catch { /* nothing remembered */ }
  try { if (document.referrer && new URL(document.referrer).origin !== location.origin) return { source: 'external' }; } catch { /* bad referrer */ }
  return { source: 'direct' };
}

let started = false;

/** Starts counting impressions and remembering clicks for the whole app. Returns a function that stops it. */
export function startReach(): () => void {
  if (started || typeof IntersectionObserver === 'undefined') return () => undefined;
  started = true;
  const queue: Array<Attribution & { videoId: string }> = [];
  const timers = new Map<Element, ReturnType<typeof setTimeout>>();
  // Counted once per page: the server also counts a card once per viewer and place each hour.
  let counted = new Set<string>();
  let page = location.pathname + location.search;

  const send = () => {
    if (!queue.length) return;
    const items = queue.splice(0, 50);
    void fetch('/api/videos/impressions', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) }).catch(() => undefined);
    if (queue.length) send();
  };

  const seen = new IntersectionObserver((entries) => {
    const now = location.pathname + location.search;
    if (now !== page) { page = now; counted = new Set(); }
    for (const e of entries) {
      const el = e.target as HTMLElement;
      if (e.isIntersecting && e.intersectionRatio >= 0.5) {
        if (timers.has(el)) continue;
        timers.set(el, setTimeout(() => {
          timers.delete(el);
          if (document.visibilityState !== 'visible') return;
          const d = describe(el);
          if (!d || counted.has(`${d.videoId}|${d.source}`)) return;
          counted.add(`${d.videoId}|${d.source}`);
          queue.push(d);
        }, VISIBLE_MS));
      } else {
        const t = timers.get(el);
        if (t) { clearTimeout(t); timers.delete(el); }
      }
    }
  }, { threshold: [0, 0.5] });

  const watchCards = (root: ParentNode) => root.querySelectorAll?.('[data-vid]').forEach((el) => seen.observe(el));
  watchCards(document);
  const added = new MutationObserver((records) => {
    for (const r of records) r.addedNodes.forEach((n) => {
      if (!(n instanceof HTMLElement)) return;
      if (n.dataset.vid) seen.observe(n);
      watchCards(n);
    });
  });
  added.observe(document.body, { childList: true, subtree: true });

  // A click on a card: remember its source for the player (before the page changes).
  const click = (e: MouseEvent) => {
    const link = (e.target as Element | null)?.closest?.('a[href*="/watch?v="], a[href*="/moments"]');
    const card = link?.closest<HTMLElement>('[data-vid]');
    if (!card) return;
    const d = describe(card);
    if (d) rememberSource(d.videoId, { source: d.source, reason: d.reason, position: d.position });
  };
  document.addEventListener('click', click, true);
  const timer = setInterval(send, SEND_EVERY_MS);
  const hide = () => { if (document.visibilityState === 'hidden') send(); };
  document.addEventListener('visibilitychange', hide);
  window.addEventListener('pagehide', send);

  return () => {
    started = false;
    send();
    seen.disconnect(); added.disconnect(); clearInterval(timer);
    timers.forEach((t) => clearTimeout(t));
    document.removeEventListener('click', click, true);
    document.removeEventListener('visibilitychange', hide);
    window.removeEventListener('pagehide', send);
  };
}
