import type { Metadata } from 'next';
import Link from 'next/link';
import * as Icon from '@/components/icons';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { apiGet, getLocale, getT, getViewer } from '@/lib/server-api';
import type { LiveInfo } from './types';

export async function generateMetadata(): Promise<Metadata> { return { title: (await getT())('live.title') }; }
export const dynamic = 'force-dynamic';

type Filter = 'all' | 'video' | 'podcast';
const minutesSince = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000)) : 0);
const since = (iso: string | null) => { const m = minutesSince(iso); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

/** The LIVE pill, red with a beating dot. */
function LiveBadge({ label, big = false }: { label: string; big?: boolean }) {
  return <span className={`flex items-center gap-1.5 rounded-md bg-[#e5484d] font-extrabold uppercase text-white ${big ? 'px-2.5 py-1 text-[13px]' : 'px-2 py-0.5 text-[11px]'}`}><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />{label}</span>;
}

/** A stream's picture before it plays: the Space's picture large and blurred, sharp in the middle (a podcast shows sound bars). */
function Poster({ s, size }: { s: LiveInfo; size: number }) {
  return (
    <div className="absolute inset-0 overflow-hidden bg-[radial-gradient(circle_at_30%_30%,#123b38,#0b0908)]">
      {s.channel.avatarUrl && <img src={s.channel.avatarUrl} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-125 object-cover opacity-40 blur-2xl" />}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/20" />
      <div className="absolute inset-0 grid place-items-center">
        <div className="flex flex-col items-center gap-3">
          <span className="rounded-full p-1 ring-2 ring-[#e5484d] ring-offset-2 ring-offset-transparent"><Avatar name={s.channel.name} src={s.channel.avatarUrl} size={size} /></span>
          {s.format === 'podcast' && (
            <span aria-hidden className="flex h-6 items-end gap-1">
              {[10, 18, 12, 22, 14, 20, 9].map((h, i) => <span key={i} className="w-1.5 animate-pulse rounded-full bg-white/85" style={{ height: h, animationDelay: `${i * 120}ms` }} />)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Spaces live right now (the most watched featured at the top), filtered by video or podcast, and what is planned this week. */
export default async function LiveNow({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const [r, locale, viewer, t, sp] = await Promise.all([apiGet<{ streams: LiveInfo[]; upcoming?: LiveInfo[] }>('/live'), getLocale(), getViewer(), getT(), searchParams]);
  const filter: Filter = sp.f === 'podcast' || sp.f === 'video' ? sp.f : 'all';
  const all = (r?.streams ?? []).slice().sort((a, b) => b.viewers - a.viewers);
  const streams = filter === 'all' ? all : all.filter((s) => (s.format ?? 'video') === filter);
  const upcoming = (r?.upcoming ?? []).filter((s) => filter === 'all' || (s.format ?? 'video') === filter);
  const [featured, ...rest] = streams;
  const watching = all.reduce((n, s) => n + s.viewers, 0);
  const goLive = viewer?.channel ? '/go-live' : viewer ? '/channel/create' : '/login?returnTo=/go-live';
  const chips: Array<[Filter, string, typeof Icon.Live]> = [['all', t('live.all'), Icon.Live], ['video', t('live.videoShows'), Icon.Camera], ['podcast', t('live.podcasts'), Icon.Mic]];

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-16 pt-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 font-display text-[28px] font-extrabold sm:text-[32px]"><Icon.Live size={30} className="text-[#e5484d]" />{t('live.title')}</h1>
          <p className="mt-1 max-w-[620px] text-[15px] text-muted">{t('live.subtitle')}</p>
        </div>
        {all.length > 0 && (
          <p className="flex items-center gap-3 text-[13px] font-semibold text-muted">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 animate-pulse rounded-full bg-[#e5484d]" />{t('live.channelsLive', { count: all.length.toLocaleString(locale) })}</span>
            <span className="flex items-center gap-1"><Icon.Eye size={15} />{t('live.watching', { count: watching.toLocaleString(locale) })}</span>
          </p>
        )}
      </header>

      <nav aria-label={t('live.title')} className="mt-5 flex gap-2 overflow-x-auto pb-1">
        {chips.map(([id, label, Glyph]) => (
          <Link key={id} href={id === 'all' ? '/live' : `/live?f=${id}`} aria-current={filter === id ? 'page' : undefined}
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold ${filter === id ? 'bg-ink text-bg' : 'bg-surface hover:bg-surface-hover'}`}><Glyph size={16} />{label}</Link>
        ))}
      </nav>

      {featured ? (
        <>
          <Link href={`/live/${featured.id}`} className="group mt-5 grid overflow-hidden rounded-3xl border border-line bg-elevated hover:border-[#e5484d] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="relative aspect-video">
              <Poster s={featured} size={112} />
              <span className="absolute left-4 top-4 flex items-center gap-2"><LiveBadge label={t('live.badge')} big />{featured.format === 'podcast' ? <span className="rounded-md bg-black/65 px-2 py-1 text-[12px] font-bold text-white">{t('live.podcast')}</span> : (featured.quality ?? 720) >= 1080 && <span className="rounded-md bg-black/65 px-2 py-1 text-[12px] font-bold text-white">1080p HD</span>}</span>
              <span className="absolute bottom-4 right-4 flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[13px] font-semibold text-white"><Icon.Eye size={15} />{featured.viewers.toLocaleString(locale)}</span>
            </div>
            <div className="flex min-w-0 flex-col justify-center gap-3 p-5 sm:p-7">
              <p className="text-[12px] font-extrabold uppercase tracking-wider text-[#e5484d]">{t('live.featured')}</p>
              <h2 className="line-clamp-3 font-display text-[24px] font-extrabold leading-tight sm:text-[30px]">{featured.title}</h2>
              <p className="flex min-w-0 items-center gap-2 text-[15px] font-semibold"><Avatar name={featured.channel.name} src={featured.channel.avatarUrl} size={32} /><span className="truncate">{featured.channel.name}</span>{featured.channel.isVerified && <VerifiedBadge size={15} />}</p>
              {featured.description && <p className="line-clamp-2 text-[14px] text-muted">{featured.description}</p>}
              <p className="text-[13px] text-muted" suppressHydrationWarning>{t('live.for', { time: since(featured.startedAt) })}</p>
              <span className="mt-1 inline-flex h-11 w-fit items-center gap-2 rounded-xl bg-[#e5484d] px-5 text-[15px] font-bold text-white group-hover:bg-[#d13d42]">{featured.format === 'podcast' ? <Icon.VolumeHigh size={18} /> : <Icon.Play size={18} />}{featured.format === 'podcast' ? t('live.listenNow') : t('live.watchNow')}</span>
            </div>
          </Link>
          {rest.length > 0 && (
            <ul className="mt-6 grid gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {rest.map((s) => (
                <li key={s.id}>
                  <Link href={`/live/${s.id}`} className="group block">
                    <div className="relative aspect-video overflow-hidden rounded-2xl border border-line group-hover:border-[#e5484d]">
                      <Poster s={s} size={64} />
                      <span className="absolute left-2.5 top-2.5 flex items-center gap-1.5"><LiveBadge label={t('live.badge')} />{s.format === 'podcast' ? <span className="rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-bold text-white">{t('live.podcast')}</span> : (s.quality ?? 720) >= 1080 && <span className="rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-bold text-white">HD</span>}</span>
                      <span className="absolute bottom-2.5 right-2.5 flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[12px] font-semibold text-white"><Icon.Eye size={13} />{s.viewers.toLocaleString(locale)}</span>
                    </div>
                    <div className="mt-2.5 flex gap-3">
                      <Avatar name={s.channel.name} src={s.channel.avatarUrl} size={36} />
                      <div className="min-w-0">
                        <p className="line-clamp-2 font-semibold leading-snug">{s.title}</p>
                        <p className="flex items-center gap-1 truncate text-[13px] text-muted">{s.channel.name}{s.channel.isVerified && <VerifiedBadge size={13} />}</p>
                        <p className="text-[12px] text-muted" suppressHydrationWarning>{t('live.for', { time: since(s.startedAt) })}</p>
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <div className="mt-6 flex flex-col items-center rounded-3xl border border-dashed border-line px-6 py-14 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-[#e5484d]/10 text-[#e5484d]">{filter === 'podcast' ? <Icon.Mic size={30} /> : <Icon.Live size={30} />}</span>
          <h2 className="mt-4 font-display text-[20px] font-bold">{filter === 'podcast' ? t('live.noPodcasts') : t('live.nobody')}</h2>
          <p className="mt-1 max-w-[440px] text-[15px] leading-relaxed text-muted">{t('live.nobodyText')}{upcoming.length ? ` ${t('live.seeUpcoming')}` : ''}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href={goLive} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#e5484d] px-5 text-[14px] font-bold text-white hover:bg-[#d13d42]"><Icon.Live size={18} />{t('live.goLive')}</Link>
            <Link href="/explore" className="inline-flex h-10 items-center rounded-xl border border-line px-5 text-[14px] font-semibold hover:bg-surface">{t('live.exploreVideos')}</Link>
          </div>
        </div>
      )}

      {upcoming.length > 0 && (
        <section aria-labelledby="upcoming" className="mt-10">
          <h2 id="upcoming" className="flex items-center gap-2 font-display text-[22px] font-bold"><Icon.Clock size={22} />{t('live.upcoming')}</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {upcoming.map((s) => (
              <li key={s.id}>
                <Link href={`/live/${s.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-elevated p-4 hover:border-brand">
                  <Avatar name={s.channel.name} src={s.channel.avatarUrl} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate font-semibold">{s.format === 'podcast' && <Icon.Mic size={15} className="shrink-0 text-brand" />}<span className="truncate">{s.title}</span></span>
                    <span className="block truncate text-[13px] text-muted">{s.channel.name}</span>
                    <span className="mt-0.5 flex items-center gap-1 text-[13px] font-semibold text-brand" suppressHydrationWarning><Icon.Clock size={14} />{s.scheduledFor ? new Date(s.scheduledFor).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-10 flex flex-wrap items-center gap-4 rounded-3xl border border-line bg-[radial-gradient(circle_at_0%_0%,rgba(229,72,77,0.16),transparent_55%)] p-5 sm:p-6">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#e5484d] text-white"><Icon.Live size={24} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[18px] font-bold">{t('live.ctaTitle')}</h2>
          <p className="text-[14px] text-muted">{t('live.ctaText')}</p>
        </div>
        <Link href={goLive} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#e5484d] px-5 text-[14px] font-bold text-white hover:bg-[#d13d42]">{t('live.goLive')}</Link>
      </section>
    </div>
  );
}
