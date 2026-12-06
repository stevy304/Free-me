/**
 * The Getplay API (apps/api), reached at /api on this origin: the dev server and the production edge forward /api to
 * it, so the session cookie stays first-party. Every call is typed with the shapes the API returns.
 */

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
  /** No connection, or nothing is listening behind /api. */
  get offline() { return this.status === 0 || this.status === 502 || this.status === 503 || this.status === 504; }
  get signedOut() { return this.status === 401; }
}

async function request<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let r: Response;
  try {
    r = await fetch(`/api${path}`, {
      credentials: 'same-origin', ...rest,
      headers: { accept: 'application/json', ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, 'You seem to be offline. Check your connection and try again.');
  }
  const type = r.headers.get('content-type') ?? '';
  const body = type.includes('application/json') ? await r.json().catch(() => null) : null;
  // A proxy with nothing behind it (dev server, edge) fails with its own page, not the API's JSON.
  if (!r.ok && !body && r.status >= 500) throw new ApiError(502, 'The Getplay API is not reachable.');
  if (!r.ok) {
    // Nest sends { message } (a string, or a list of field problems).
    const m = (body as { message?: string | string[] } | null)?.message;
    throw new ApiError(r.status, (Array.isArray(m) ? m[0] : m) || (r.status >= 500 ? 'Something went wrong on our side. Try again in a moment.' : 'That did not work.'));
  }
  // A dev server with no API behind it answers /api with its own HTML page.
  if (!type.includes('application/json')) throw new ApiError(502, 'The Getplay API is not reachable.');
  return body as T;
}

// ---- Shapes -------------------------------------------------------------------------------------------------------

export type Badge = 'verified' | 'premium' | null;
export interface ChannelRef { handle: string; name: string; avatarUrl: string | null; isVerified: boolean; badge: Badge }
export type Sound = { kind: 'original' } | { kind: 'named'; title: string } | { kind: 'licensed'; title: string; owner: string };

export interface VideoCard {
  id: string; title: string; thumbnailUrl: string | null; thumbnailSmallUrl: string | null; durationSeconds: number | null;
  isShort: boolean; viewCount: string; publishedAt: string | null; playbackUrl: string | null; width: number | null; height: number | null;
  channel: ChannelRef;
  moment?: { description: string | null; tags: string[]; sound: Sound; series: { id: string; title: string; episode: number; count: number; nextId: string | null } | null } | null;
}
export interface VideoPage { videos: VideoCard[]; nextCursor: string | null }

export type Reaction = 'like' | 'dislike' | 'none';
export interface VideoDetail {
  video: VideoCard & { description: string | null; likeCount: number; dislikeCount?: number; commentCount: number; commentsOpen: boolean; channel: ChannelRef & { followerCount: number } };
  viewer: { signedIn: boolean; isOwner: boolean; following: boolean; saved: boolean; reaction: Reaction; resumeAt: number };
}

export interface CommentAuthor { name: string; handle: string | null; avatarUrl: string | null; isCreator: boolean; isVerified: boolean; badge: Badge }
export interface CommentItem {
  id: string; parentId: string | null; content: string; deleted: boolean; isPinned: boolean; replyCount: number; createdAt: string; editedAt: string | null;
  author: CommentAuthor | null; can: { edit: boolean; delete: boolean; pin: boolean };
}
export interface CommentPage { open: boolean; closedReason?: string; count: number; comments: CommentItem[]; nextCursor: string | null }

export interface Account {
  user: { id: string; email: string; roles: string[] };
  profile: { displayName: string | null; avatarUrl: string | null; bio?: string | null } | null;
  channel: { handle: string; name: string; avatarUrl: string | null; subscriberCount?: number; followerCount?: number } | null;
}

/** A paid ad shown between Moments (none for Plus members, or when no campaign can show). */
export interface MomentAd { campaignId: string; headline: string; businessName: string; destinationUrl: string; playbackUrl: string | null; thumbnailUrl: string | null; durationSeconds: number; skipAfterSeconds?: number }
export type AdEnd = 'COMPLETE' | 'SKIP' | 'CLICK';

/** Home: shelves of videos like a video site (from GET /feed/home). */
export interface HomeFeed {
  spotlight: (VideoCard & { category: { slug: string; name: string } | null; channelFollowers: number }) | null;
  interests: Array<{ slug: string; name: string; picked: boolean }>;
  shelves: Array<{ category: { slug: string; name: string }; reason: 'picked' | 'popular'; videos: VideoCard[] }>;
  continueWatching?: Array<{ video: VideoCard; progressSeconds: number }>;
  fromCreators: VideoCard[];
  trending?: { country: string | null; videos: VideoCard[] };
  moments: VideoCard[];
  latest: VideoCard[];
}

export interface SearchResult { query: string; channels: Array<ChannelRef & { followerCount?: number }>; videos: VideoCard[]; nextCursor: string | null }

// ---- Calls --------------------------------------------------------------------------------------------------------

const q = (params: Record<string, string | number | undefined | null>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const out = s.toString();
  return out ? `?${out}` : '';
};

export const api = {
  /** The signed-in account, or null when nobody is signed in. */
  me: () => request<Account>('/me').catch((e: unknown) => { if (e instanceof ApiError && e.signedOut) return null; throw e; }),
  requestCode: (email: string) => request<{ sent: true; email: string }>('/auth/email/request', { method: 'POST', json: { email } }),
  verifyCode: (email: string, code: string) => request<{ signedIn: true; newAccount: boolean }>('/auth/email/verify', { method: 'POST', json: { email, code } }),
  logout: () => request<{ signedOut: true }>('/auth/logout', { method: 'POST' }),

  /** Short vertical videos, newest ranked first, a page at a time. */
  moments: (cursor?: string | null, first?: string) => request<VideoPage>(`/videos${q({ moments: 'true', limit: 8, cursor, first })}`),
  /** Videos from the Spaces this account follows (signed in only). */
  following: (cursor?: string | null) => request<VideoPage & { channels: ChannelRef[] }>(`/feed/following${q({ cursor })}`),
  video: (id: string) => request<VideoDetail>(`/videos/${id}`),
  search: (term: string) => request<SearchResult>(`/search${q({ q: term })}`),

  react: (id: string, value: Reaction, at?: number) =>
    request<{ likeCount: number; dislikeCount?: number }>(`/videos/${id}/reaction`, { method: 'PUT', json: { value, ...(value === 'like' && at !== undefined ? { at: Math.floor(at) } : {}) } }),
  follow: (handle: string, on: boolean) => request<{ following: boolean; followerCount: number }>(`/channels/${encodeURIComponent(handle)}/follow`, { method: on ? 'POST' : 'DELETE' }),
  /** Keeps a video in the account's private "Kept" collection (or takes it out). */
  save: (id: string, on: boolean) => request<unknown>(`/me/collections/saved/videos/${id}`, { method: on ? 'PUT' : 'DELETE' }),

  comments: (id: string, cursor?: string | null) => request<CommentPage>(`/videos/${id}/comments${q({ cursor })}`),
  postComment: (id: string, content: string) => request<{ comment: CommentItem }>(`/videos/${id}/comments`, { method: 'POST', json: { content } }),
  home: () => request<HomeFeed>('/feed/home'),
  /** A Space (channel) of one's own: needed before posting. */
  createSpace: (name: string, handle: string) => request<{ channel: { handle: string; name: string } }>('/channels', { method: 'POST', json: { name, handle } }),
  /** Publishes an uploaded video with its caption (a Moment once processed, if vertical and up to 3 minutes). */
  publish: (id: string, title: string, description: string) => request<unknown>(`/hub/videos/${id}`, { method: 'PATCH', json: { title, description, visibility: 'PUBLIC' } }),

  /** Ads: one to show between Moments; that it started playing (after the Moment `after`); how it ended. */
  momentAd: () => request<{ ad: MomentAd | null }>('/moments/ads'),
  adShown: (campaignId: string, after: string) => request<{ impressionId: string | null }>('/ads/impressions', { method: 'POST', json: { campaignId, videoId: after, placement: 'MOMENTS' } }),
  /** The ad to play before a video (a business campaign; none for Plus members or when nothing can show). */
  preRoll: (videoId: string) => request<{ slots: Array<{ at: number; ad?: MomentAd }> }>(`/videos/${videoId}/ads`).then((r) => r.slots.find((x) => x.at === 0 && x.ad?.playbackUrl)?.ad ?? null),
  preRollShown: (campaignId: string, videoId: string) => request<{ impressionId: string | null }>('/ads/impressions', { method: 'POST', json: { campaignId, videoId } }),
  adEnded: (impressionId: string, type: AdEnd, ms: number) => request<{ ok: true }>(`/ads/impressions/${impressionId}/events`, { method: 'POST', json: { type, ms: Math.round(ms) } }),

  deleteComment: (id: string) => request<{ removed: true }>(`/comments/${id}`, { method: 'DELETE' }),
};
