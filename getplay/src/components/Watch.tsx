import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, Check, Heart, Plus, Share2 } from 'lucide-react';
import type Hls from 'hls.js';
import { api, type MomentAd, type VideoCard } from '../api';
import { toClip, type Clip } from '../data';
import type { Live } from '../hooks';
import { count } from '../lib';
import { hlsSettings } from '../network';
import { PlaybackCounts, type From } from '../playback-counts';
import { useSubtitles, useSubtitlesOn } from '../subtitles';
import { Avatar, Verified } from './ActionRail';
import { CommentsPanel } from './CommentsPanel';
import { GlassCard } from './GlassCard';
import { PreRoll } from './PreRoll';
import { meta, VideoRow } from './Home';

const nativeHls = () => !!document.createElement('video').canPlayType('application/vnd.apple.mpegurl') && !/Chrome|Firefox|Edg/.test(navigator.userAgent);

/**
 * Watching a longer video, like a video site: the 16:9 player at the top (the browser's own controls, full screen
 * included), then the title, the creator with Tune in, Like, Save and Share, the description, comments and Up next.
 */
export function Watch({ video, upNext, live, signedIn, onBack, onOpen, onLike, onSave, onFollow, onShare, onNeedSignIn, onCommented, from }: {
  /** Where the viewer found this video (sent with the view). */
  from?: From;
  video: VideoCard; upNext: VideoCard[]; live: Live; signedIn: boolean;
  onBack: () => void; onOpen: (v: VideoCard) => void; onLike: (c: Clip) => void; onSave: (c: Clip) => void; onFollow: (c: Clip) => void; onShare: (c: Clip) => void;
  onNeedSignIn: (why: string) => void; onCommented: (c: Clip, delta: number) => void;
}) {
  const clip = toClip(video);
  const el = useRef<HTMLVideoElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [description, setDescription] = useState<string | null>(null);
  // The ad before the video: undefined while asking (the video waits, at most 2 seconds), null once there is none or it is over.
  const [ad, setAd] = useState<MomentAd | null | undefined>(undefined);
  const adRef = useRef(ad); adRef.current = ad;
  useEffect(() => {
    let on = true; setAd(undefined);
    const give = setTimeout(() => { if (on) setAd((a) => (a === undefined ? null : a)); }, 2000);
    api.preRoll(video.id).then((a) => { if (on) setAd((cur) => (cur === undefined ? a : cur)); }).catch(() => { if (on) setAd(null); });
    return () => { on = false; clearTimeout(give); };
  }, [video.id]);
  useEffect(() => { if (ad === null) { const v = el.current; if (v && (v.src || v.currentSrc || v.readyState)) void v.play().catch(() => { v.muted = true; void v.play().catch(() => undefined); }); } }, [ad]);
  useEffect(() => { let on = true; setDescription(null); api.video(video.id).then((d) => { if (on) setDescription(d.video.description); }).catch(() => undefined); return () => { on = false; }; }, [video.id]);

  // The stream, and views and watch time counted like everywhere else.
  useEffect(() => {
    const v = el.current; if (!v || !video.playbackUrl) return;
    top.current?.scrollTo({ top: 0 });
    setMore(false);
    const counts = new PlaybackCounts(video.id, from);
    const sample = () => counts.sample(v.currentTime, v.duration || video.durationSeconds || 0, !v.paused && !v.seeking && document.visibilityState === 'visible', v.playbackRate);
    const leave = () => { void counts.flush(); };
    v.addEventListener('timeupdate', sample); v.addEventListener('pause', leave);
    window.addEventListener('pagehide', leave); document.addEventListener('visibilitychange', leave);
    let hls: Hls | null = null; let cancelled = false;
    // Plays at once unless the ad before it is still to come (the effect on `ad` starts it then).
    const play = () => { if (adRef.current !== null) return; void v.play().catch(() => { v.muted = true; void v.play().catch(() => undefined); }); };
    if (nativeHls()) { v.src = video.playbackUrl; play(); }
    else void import('hls.js/light').then(({ default: H }) => {
      if (cancelled) return;
      if (!H.isSupported()) { v.src = video.playbackUrl!; play(); return; }
      hls = new H({ capLevelToPlayerSize: true, ...hlsSettings('vod') }); hls.loadSource(video.playbackUrl!); hls.attachMedia(v); play();
    });
    return () => {
      cancelled = true; leave();
      v.removeEventListener('timeupdate', sample); v.removeEventListener('pause', leave);
      window.removeEventListener('pagehide', leave); document.removeEventListener('visibilitychange', leave);
      hls?.destroy(); v.removeAttribute('src'); v.load();
    };
  }, [video.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const subtitle = useSubtitles(el, video.id, !!video.playbackUrl);
  const [subtitlesOn, toggleSubtitles] = useSubtitlesOn();
  const liked = live.reaction === 'like';
  const pill = (on?: boolean) => `flex min-h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[14px] font-semibold ${on ? 'bg-kaolin text-ink' : 'glass glass-interactive'}`;

  return (
    <div ref={top} className="scrollbar-none h-full overflow-y-auto pb-28 lg:pb-6">
      <div className="sticky top-0 z-10 bg-black pt-[env(safe-area-inset-top)]">
        <div className="relative aspect-video w-full">
          {ad && <PreRoll key={`${video.id}-${ad.campaignId}`} ad={ad} videoId={video.id} onDone={() => setAd(null)} />}
          <video ref={el} controls={!ad} playsInline poster={video.thumbnailUrl ?? undefined} aria-label={video.title} className="absolute inset-0 h-full w-full bg-black object-contain" />
          {subtitle.text && !ad && (
            <p className="pointer-events-none absolute inset-x-6 bottom-12 z-[5] text-center">
              <span className="whitespace-pre-line px-2 text-[15px] font-bold [text-shadow:0_0_2px_#000,0_0_4px_#000,0_1px_3px_rgb(0_0_0/0.9),0_0_10px_rgb(0_0_0/0.55)] leading-relaxed [box-decoration-break:clone] sm:text-[17px]">{subtitle.text}</span>
            </p>
          )}
          {subtitle.has && !ad && (
            <button type="button" aria-label="Subtitles" aria-pressed={subtitlesOn} onClick={toggleSubtitles}
              className={`absolute right-2 top-2 z-10 grid h-8 place-items-center rounded-md px-1.5 text-[12px] font-extrabold tracking-wide ${subtitlesOn ? 'bg-white text-ink' : 'border border-white/70 text-white'}`}>CC</button>
          )}
          <button type="button" onClick={onBack} aria-label="Back to Home" className="icon-shadow absolute left-2 top-2 z-10 grid h-11 w-11 place-items-center rounded-full text-white hover:bg-white/15"><ArrowLeft size={22} /></button>
        </div>
      </div>

      <div className="px-4 pt-3">
        <h1 className="font-display text-[18px] font-bold leading-snug">{video.title}</h1>
        <p className="mt-1 text-[13px] text-white/70">{meta(video)}</p>

        <div className="mt-4 flex items-center gap-3">
          <Avatar name={video.channel.name} url={video.channel.avatarUrl} size={40} palette={clip.palette} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 font-semibold"><span className="truncate">{video.channel.name}</span><Verified badge={video.channel.badge} /></p>
            <p className="text-[13px] text-white/70">@{video.channel.handle}</p>
          </div>
          <button type="button" onClick={() => onFollow(clip)} aria-pressed={live.following}
            className={`flex min-h-10 items-center gap-1.5 rounded-full px-4 text-[14px] font-bold ${live.following ? 'glass' : 'bg-clay text-kaolin'}`}>
            {live.following ? <><Check size={16} aria-hidden />Tuned in</> : <><Plus size={16} aria-hidden />Tune in</>}
          </button>
        </div>

        <div className="scrollbar-none -mx-4 mt-4 flex gap-2 overflow-x-auto px-4">
          <button type="button" onClick={() => onLike(clip)} aria-pressed={liked} aria-label={`${liked ? 'Unlike' : 'Like'}${live.loaded ? `, ${count(live.likes)} likes` : ''}`} className={pill(liked)}>
            <Heart size={18} fill={liked ? 'currentColor' : 'none'} aria-hidden />{live.loaded ? count(live.likes) : 'Like'}
          </button>
          <button type="button" onClick={() => onSave(clip)} aria-pressed={live.saved} className={pill(live.saved)}><Bookmark size={18} fill={live.saved ? 'currentColor' : 'none'} aria-hidden />{live.saved ? 'Saved' : 'Save'}</button>
          <button type="button" onClick={() => onShare(clip)} className={pill()}><Share2 size={18} aria-hidden />Share</button>
        </div>

        {description ? (
          <GlassCard className="mt-4 rounded-2xl p-3.5">
            <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="block w-full text-left">
              <span className="text-[13px] font-semibold">{meta(video)}</span>
              <span className={`mt-1 block whitespace-pre-line text-[14px] text-white/90 ${more ? '' : 'line-clamp-2'}`}>{description}</span>
              <span className="mt-1 block text-[13px] font-semibold text-white/80">{more ? 'Show less' : 'more'}</span>
            </button>
          </GlassCard>
        ) : null}

        <GlassCard className="mt-4 h-[420px] overflow-hidden rounded-2xl">
          {live.commentsOpen
            ? <CommentsPanel clip={clip} total={live.comments} signedIn={signedIn} onNeedSignIn={onNeedSignIn} onCount={(d) => onCommented(clip, d)} />
            : <p className="grid h-full place-items-center p-6 text-center text-[14px] text-white/80">Comments are turned off for this video.</p>}
        </GlassCard>

        {upNext.length > 0 && (
          <section aria-labelledby="up-next" className="mt-7">
            <h2 id="up-next" className="font-display text-[18px] font-bold">Up next</h2>
            <div aria-hidden className="zigzag mt-1.5 w-20" />
            <ul className="mt-4 space-y-7">{upNext.slice(0, 12).map((v) => <li key={v.id}><VideoRow v={v} onOpen={() => onOpen(v)} /></li>)}</ul>
          </section>
        )}
      </div>
    </div>
  );
}
