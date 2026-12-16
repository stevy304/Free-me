# Getplay

The vertical short-video app in the Getplay glass design: React, Tailwind CSS and Framer Motion, on the Getplay API
(`apps/api`). It lives here, apart from the workspaces (it is not in `apps/` or `packages/`), so their install,
lockfile and CI do not touch it.

## Run it

```bash
npm run dev            # at the repository root: the API on :4000 (and the web app)
cd getplay
npm install
npm run dev            # http://localhost:5173, /api is forwarded to the API
npm run build          # type check and production build
```

The API only accepts changes (likes, comments, sign-in) from origins it knows. Add this app's address to the API's
`.env` and restart it:

```bash
EXTRA_ORIGINS=http://localhost:5173
```

In a Codespace, use the forwarded address of port 5173 instead (for example
`https://<name>-5173.app.github.dev`). Another API address: `GETPLAY_API=http://host:4000 npm run dev`.

With no API behind `/api`, the app runs as a demo with generated scenes and says so on screen.

## What it does

- **Feed**: For You from `GET /api/videos?moments=true` (Moments, a page at a time, the next page fetched while three
  videos are left) and Following from `GET /api/feed/following` (Moments only). A shared link `?v=<id>` opens on that
  video.
- **Player**: HLS through hls.js (light build, loaded only when a video plays; Safari plays HLS natively), the same
  weak-connection settings as the web app (`src/network.ts`), recovery from network and media errors, a retry button,
  a buffering ring. The clip next to the one on screen is loaded ahead, except on weak connections or Save Data.
  Starts muted where the browser requires it, with a sound button. Tap pauses, double tap likes, Space and M work
  on a keyboard.
- **Views and watch time**: counted exactly like the web app (`src/playback-counts.ts`: a play ticket, a view after
  real watching, watch time in beats).
- **Sign-in**: a six-digit code by email (`/api/auth/email/*`), which also creates the account. Whatever the viewer
  tried before signing in (like, save, follow) is finished for them right after, from the account's real state.
- **Actions**: like (`PUT /api/videos/:id/reaction`), save to Kept (`/api/me/collections/saved/videos/:id`), follow
  (`/api/channels/:handle/follow`), share (the system share sheet, or the link copied). Each shows at once and is put
  back if the API refuses; one of each runs at a time, so counts stay exact.
- **Comments**: read, paged, posted and deleted through `/api/videos/:id/comments`; pinned and creator comments are
  marked; videos with comments turned off say so. A sheet on phones (swipe down or Escape closes it), a side panel
  on wide screens.
- **Explore**: search for videos and creators (`/api/search`), and what is new.
- **Profile**: the signed-in account (`/api/me`) and sign out.

Not built yet: posting from the app (Create says to use Creator Hub on the web), Inbox, replies, and Live.

## Design rules

See `BRAND.md` at the repository root. Every surface is a `GlassCard` (or the `.glass` class); sheets with text over
video use `.glass-reading`, a darker glass that keeps white text at 4.5:1 contrast on bright pictures. Touch targets
are at least 44px, every icon button has an accessible name, and motion follows the system's reduced-motion setting.
