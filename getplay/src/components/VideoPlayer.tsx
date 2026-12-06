import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, type MotionValue } from 'framer-motion';
import { Heart, Pause, Play, RotateCw } from 'lucide-react';
import type Hls from 'hls.js';
import type { Clip } from '../data';
import { hlsSettings, networkRecoveries, weakConnection } from '../network';
import { PlaybackCounts, type From } from '../playback-counts';
import { useSubtitles } from '../subtitles';
import { GlassCard } from './GlassCard';
import { VideoScene } from './VideoScene';

/** Safari (and iOS) play HLS natively; elsewhere hls.js does it. */
const nativeHls = () => typeof document !== 'undefined' && !!document.createElement('video').canPlayType('application/vnd.apple.mpegurl') && !/Chrome|Firefox|Edg/.test(navigator.userAgent);

/**
 * One clip's picture. It loads when it is on screen or next to it (so a swipe starts at once), plays only while it is
 * the clip on screen, unloads when it is far away, and counts views and watch time like the web app.
 * Tap pauses or plays; a double tap likes.
 */
export function VideoPlayer({ clip, active, near, muted, onMutedChange, progress, onLike, from }: {
  /** Where the viewer found it (sent with the view). */
  from?: From;
  clip: Clip; active: boolean; near: boolean; muted: boolean; onMutedChange: (m: boolean) => void;
  /** 0 to 1, set while this clip is the one on screen (the lime line above the nav). */
  progress: MotionValue<number>;
  /** A double tap: likes (never unlikes). `at` is the second it happened. */
  onLike: (at: number) => void;
}) {
  const el = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const counts = useRef<PlaybackCounts | null>(null);
  const recoveries = useRef(0);
  const [failed, setFailed] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [paused, setPaused] = useState(false);
  const [flash, setFlash] = useState<'play' | 'pause' | null>(null);
  const [hearts, setHearts] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const [attempt, setAttempt] = useState(0);
  const src = clip.playbackUrl;
  const preload = near && !weakConnection();
  const load = !!src && (active || preload);
  const subtitle = useSubtitles(el, clip.id, active && !!src && !clip.demo);

  // Views and watch time: sent when the page is hidden or closed, and when the clip is left.
  useEffect(() => {
    if (!src || clip.demo) return;
    const tracker = new PlaybackCounts(clip.id, from); counts.current = tracker;
    const leave = () => { void tracker.flush(); };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', leave);
    return () => { leave(); window.removeEventListener('pagehide', leave); document.removeEventListener('visibilitychange', leave); };
  }, [clip.id, src, clip.demo]);

  // Attach the stream while on screen or next to it; let it go when far away (phones have little memory).
  useEffect(() => {
    const video = el.current;
    if (!video || !src || !load) return;
    let cancelled = false;
    setFailed(false); recoveries.current = 0;
    if (nativeHls()) { video.src = src; video.preload = active ? 'auto' : 'metadata'; }
    else {
      void import('hls.js/light').then(({ default: H }) => {
        if (cancelled) return;
        if (!H.isSupported()) { video.src = src; return; }
        const h = new H({ capLevelToPlayerSize: true, maxBufferLength: 15, ...hlsSettings('short') });
        h.on(H.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (data.type === H.ErrorTypes.NETWORK_ERROR && recoveries.current < networkRecoveries()) { recoveries.current++; h.startLoad(); }
          else if (data.type === H.ErrorTypes.MEDIA_ERROR && recoveries.current < 2) { recoveries.current++; h.recoverMediaError(); }
          else setFailed(true);
        });
        h.loadSource(src); h.attachMedia(video); hls.current = h;
      });
    }
    return () => {
      cancelled = true;
      hls.current?.destroy(); hls.current = null;
      video.removeAttribute('src'); video.load();
    };
  }, [src, load, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Play only the clip on screen. Browsers allow sound only after a tap, so it starts muted when they refuse.
  useEffect(() => {
    const video = el.current;
    if (!video || !src) return;
    if (!active) { video.pause(); return; }
    video.muted = muted;
    const go = () => video.play().then(() => setPaused(false)).catch(() => {
      if (!video.muted) { video.muted = true; onMutedChange(true); void video.play().then(() => setPaused(false)).catch(() => setPaused(true)); }
      else setPaused(true);
    });
    if (video.readyState >= 2) void go(); else video.addEventListener('loadeddata', go, { once: true });
    return () => video.removeEventListener('loadeddata', go);
  }, [active, src, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (el.current) el.current.muted = muted; }, [muted]);
  useEffect(() => { if (active) progress.set(0); }, [active, progress]);

  // Space plays or pauses, M mutes: only for the clip on screen, never while typing.
  useEffect(() => {
    if (!active || !src) return;
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return;
      if (e.key === ' ') { e.preventDefault(); toggle(); }
      else if (e.key === 'm' || e.key === 'M') onMutedChange(!muted);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    const v = el.current; if (!v) return;
    if (v.paused) { if (v.muted && muted === false) v.muted = false; void v.play().catch(() => undefined); setFlash('play'); }
    else { v.pause(); setFlash('pause'); }
    window.setTimeout(() => setFlash(null), 500);
  };

  // A single tap waits a moment to see whether a second one follows (a double tap likes).
  const tapTimer = useRef(0);
  const onTap = (e: React.MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left; const y = e.clientY - box.top;
    if (tapTimer.current) {
      window.clearTimeout(tapTimer.current); tapTimer.current = 0;
      const id = Date.now();
      setHearts((h) => [...h, { id, x, y }]);
      window.setTimeout(() => setHearts((h) => h.filter((p) => p.id !== id)), 900);
      onLike(el.current?.currentTime ?? 0);
      return;
    }
    tapTimer.current = window.setTimeout(() => { tapTimer.current = 0; if (src) toggle(); }, 260);
  };

  const onTime = () => {
    const v = el.current!; const d = v.duration || clip.durationSeconds || 0;
    if (active && d) progress.set(v.currentTime / d);
    counts.current?.sample(v.currentTime, d, active && !v.paused && !v.seeking && document.visibilityState === 'visible', v.playbackRate);
  };

  return (
    <div className="absolute inset-0 overflow-hidden bg-base" onClick={onTap}>
      {/* The generated scene: the whole picture in demo mode, else what shows before the first frame. */}
      {(!src || !clip.thumbnailUrl) && <VideoScene clip={clip} active={active && !src} />}
      {src && (
        <video ref={el} loop playsInline muted={muted} poster={clip.thumbnailUrl ?? undefined} preload="none" aria-label={clip.title}
          className="absolute inset-0 h-full w-full object-cover"
          onTimeUpdate={onTime} onPlay={() => setPaused(false)} onPause={() => { setPaused(true); void counts.current?.flush(); }}
          onWaiting={() => setBuffering(true)} onPlaying={() => setBuffering(false)} onCanPlay={() => setBuffering(false)}
          onError={() => { if (!hls.current) setFailed(true); }} />
      )}

      {/* Subtitles, above the caption. */}
      {active && subtitle.text && (
        <p className="pointer-events-none absolute inset-x-8 bottom-[200px] z-[5] text-center sm:bottom-[212px] lg:bottom-[120px]" aria-live="off">
          <span className="whitespace-pre-line px-2 text-[16px] font-bold [text-shadow:0_0_2px_#000,0_0_4px_#000,0_1px_3px_rgb(0_0_0/0.9),0_0_10px_rgb(0_0_0/0.55)] leading-relaxed [box-decoration-break:clone]">{subtitle.text}</span>
        </p>
      )}

      {/* Buffering: a quiet lime ring, only once it lasts. */}
      <AnimatePresence>
        {active && buffering && !failed && (
          <motion.div key="buffer" className="pointer-events-none absolute inset-0 grid place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.35 } }} exit={{ opacity: 0 }}>
            <span className="gp-spinner h-12 w-12 rounded-full border-[3px] border-white/25 border-t-lime" role="status" aria-label="Loading video" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Paused: a glass play button in the middle. A quick flash confirms each tap. */}
      <AnimatePresence>
        {active && src && (paused || flash) && !failed && (
          <motion.div key={paused ? 'paused' : flash} className="pointer-events-none absolute inset-0 grid place-items-center"
            initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.15 }} transition={{ type: 'spring', stiffness: 420, damping: 26 }}>
            <GlassCard className="grid h-20 w-20 place-items-center rounded-full">
              {paused ? <Play size={34} fill="currentColor" aria-hidden /> : flash === 'pause' ? <Pause size={34} fill="currentColor" aria-hidden /> : <Play size={34} fill="currentColor" aria-hidden />}
            </GlassCard>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Double-tap hearts, where the finger landed. */}
      <AnimatePresence>
        {hearts.map((h) => (
          <motion.span key={h.id} aria-hidden className="pointer-events-none absolute text-pink drop-shadow-[0_0_18px_rgba(255,61,129,0.7)]" style={{ left: h.x - 44, top: h.y - 44 }}
            initial={{ scale: 0.3, opacity: 0, rotate: -12 }} animate={{ scale: [0.3, 1.25, 1], opacity: [0, 1, 1], rotate: [-12, 6, 0] }} exit={{ y: -90, opacity: 0, scale: 1.4 }} transition={{ duration: 0.45 }}>
            <Heart size={88} fill="currentColor" strokeWidth={1.5} />
          </motion.span>
        ))}
      </AnimatePresence>

      {failed && active && (
        <div className="absolute inset-0 grid place-items-center p-8" onClick={(e) => e.stopPropagation()}>
          <GlassCard className="max-w-xs p-6 text-center">
            <p className="font-semibold">This video did not load.</p>
            <p className="mt-1 text-[14px] text-white/80">Your connection may have dropped.</p>
            <button type="button" onClick={() => setAttempt((a) => a + 1)} className="glass glass-interactive mx-auto mt-4 flex min-h-11 items-center gap-2 rounded-full px-5 font-semibold">
              <RotateCw size={18} aria-hidden /> Try again
            </button>
          </GlassCard>
        </div>
      )}
    </div>
  );
}
