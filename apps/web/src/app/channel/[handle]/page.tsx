import { CreatorSupport } from '@/components/billing/CreatorSupport';
import { JoinSpace } from '@/components/billing/JoinSpace';
import * as Icon from '@/components/icons';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { countryName } from '@getplay/shared';
import { Avatar } from '@/components/Avatar';
import { FollowButton } from '@/components/FollowButton';
import { VideoGrid } from '@/components/video/VideoGrid';
import { apiGet, getLocale } from '@/lib/server-api';
import { compactNumber, fullDate, followersLabel } from '@/lib/format';
import { usd } from '@/lib/money';
import type { ChannelInfo, SpaceEarning, VideoCardData } from '@/lib/types';
import { VerifiedBadge } from '@/components/VerifiedBadge';

type Tab = 'videos' | 'moments' | 'members' | 'about';
type Sort = 'latest' | 'popular' | 'oldest';
interface ChannelPage {
  channel: ChannelInfo & { earning?: SpaceEarning }; videoCount: number; counts: { videos: number; moments: number; members: number };
  videos: VideoCardData[]; nextCursor: string | null; viewer: { following: boolean; isOwner: boolean };
}

const clean = (handle: string) => decodeURIComponent(handle).replace(/^@/, '');
const load = (handle: string, q = '') => apiGet<ChannelPage>(`/channels/${encodeURIComponent(clean(handle))}${q}`);

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const data = await load((await params).handle);
  if (!data) return { title: 'Space not found', robots: { index: false } };
  const c = data.channel;
  const description = (c.description?.replace(/\s+/g, ' ').trim() || `Videos and Moments from ${c.name} on Getplay.`).slice(0, 200);
  const image = c.avatarUrl ? [{ url: c.avatarUrl, alt: c.name }] : undefined;
  return {
    title: c.name, description, alternates: { canonical: `/@${c.handle}` },
    openGraph: { type: 'profile', url: `/@${c.handle}`, title: c.name, description, siteName: 'Getplay', images: image },
    twitter: { card: 'summary', title: c.name, description, images: image?.map((i) => i.url) },
  };
}

/** Links in a Space's About text become clickable (only http and https). */
function linkify(text: string) {
  return text.split(/(https?:\/\/[^\s<]+)/g).map((part, i) => /^https?:\/\//.test(part)
    ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-brand underline-offset-2 hover:underline">{part.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>
    : part);
}

export default async function Channel({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<{ tab?: string; sort?: string }> }) {
  const handle = (await params).handle;
  const q = await searchParams;
  // Counts first (a small page), to know which tab opens by default.
  const head = await load(handle, '?tab=all');
  if (!head) notFound();
  const { channel: c, counts, viewer } = head;
  const paid = c.earning?.mode === 'PAID';
  const fallback: Tab = counts.videos ? 'videos' : counts.moments ? 'moments' : counts.members ? 'members' : 'videos';
  const tab: Tab = q.tab === 'videos' || q.tab === 'moments' || q.tab === 'about' || (q.tab === 'members' && (paid || counts.members)) ? q.tab as Tab : fallback;
  const sort: Sort = q.sort === 'popular' || q.sort === 'oldest' ? q.sort : 'latest';
  const query = `?tab=${tab}${sort !== 'latest' ? `&sort=${sort}` : ''}`;
  const page = tab === 'about' ? null : await load(handle, query);
  const locale = await getLocale();
  const base = `/@${c.handle}`;
  const href = (t: Tab, s: Sort = 'latest') => `${base}?tab=${t}${s !== 'latest' ? `&sort=${s}` : ''}`;

  const tabs: Array<[Tab, string, number | null]> = [
    ['videos', 'Videos', counts.videos], ['moments', 'Moments', counts.moments],
    ...(paid || counts.members ? [['members', 'Members only', counts.members] as [Tab, string, number]] : []),
    ['about', 'About', null],
  ];
  const stat = (n: number | string, label: string) => <span className="whitespace-nowrap"><b className="font-semibold text-ink">{compactNumber(n, locale)}</b> {label}</span>;

  return (
    <div className="mx-auto max-w-[1284px] pb-10 sm:px-6">
      {/* Banner: edge to edge on phones, rounded on computers. */}
      <div className="relative">
        {c.bannerUrl
          ? <img src={c.bannerUrl} alt="" className="aspect-[3/1] w-full object-cover sm:facet-lg sm:mt-3 sm:aspect-[6/1]" />
          : <div aria-hidden="true" className="imigongo-wall aspect-[4/1] w-full sm:facet-lg sm:mt-3 sm:aspect-[6/1]" />}
        {viewer.isOwner && !c.bannerUrl && (
          <Link href="/settings#channel" className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[rgb(20_17_15/0.7)] px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur hover:bg-[rgb(20_17_15/0.85)]"><Icon.ImageAdd size={15} />Add a banner</Link>
        )}
      </div>

      <header className="px-4 sm:px-0">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:gap-6">
          <div className="relative z-10 -mt-10 w-fit rounded-full bg-[var(--bg)] p-1 sm:-mt-14 sm:p-1.5">
            <div className="hidden sm:block"><Avatar name={c.name} src={c.avatarUrl} size={148} /></div>
            <div className="sm:hidden"><Avatar name={c.name} src={c.avatarUrl} size={88} /></div>
          </div>
          <div className="min-w-0 flex-1 sm:pb-1">
            <h1 className="flex items-center gap-2 font-display text-[26px] font-extrabold leading-tight tracking-tight sm:text-[36px]">
              <span className="truncate">{c.name}</span>{c.isVerified && <VerifiedBadge size={22} kind={c.badge} />}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-muted">
              <span className="font-medium text-ink">@{c.handle}</span>
              <span aria-hidden="true">·</span>{followersLabel(c.followerCount, locale)}
              {counts.videos > 0 && <><span aria-hidden="true">·</span>{stat(counts.videos, counts.videos === 1 ? 'video' : 'videos')}</>}
              {counts.moments > 0 && <><span aria-hidden="true">·</span>{stat(counts.moments, counts.moments === 1 ? 'Moment' : 'Moments')}</>}
            </p>
            {paid && c.earning?.priceUsdCents ? (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-[12px] font-semibold text-ink"><Icon.Lock size={13} className="text-accent" />Paid Space · members {usd(c.earning.priceUsdCents, locale)}/month</p>
            ) : null}
          </div>
        </div>
        {c.description && <Link href={href('about')} className="mt-3 line-clamp-2 max-w-2xl text-[14px] leading-relaxed text-muted hover:text-ink">{c.description}</Link>}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {viewer.isOwner ? <>
            <Link href="/moments/new" className="facet-sm inline-flex h-10 items-center gap-2 bg-brand px-4 text-[14px] font-semibold text-on-brand hover:bg-brand-strong"><Icon.Plus size={18} />Post</Link>
            <Link href="/hub" className="facet-sm inline-flex h-10 items-center gap-2 bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover"><Icon.Hub size={18} />Creator Hub</Link>
            <Link href="/settings#channel" className="facet-sm inline-flex h-10 items-center gap-2 bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover"><Icon.Pencil size={17} />Edit Space</Link>
          </> : <>
            <FollowButton handle={c.handle} initial={viewer.following} initialCount={c.followerCount} />
            <JoinSpace handle={c.handle} name={c.name} />
            <Link href={`/messages?to=${encodeURIComponent(c.handle)}`} aria-label="Message" className="facet-sm inline-flex h-10 items-center gap-2 bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover"><Icon.Message size={18} /><span className="max-sm:hidden">Message</span></Link>
          </>}
        </div>
        {!viewer.isOwner && <CreatorSupport handle={c.handle} owner={false} />}
      </header>

      <nav className="sticky top-14 z-20 sm:top-16 mt-5 flex gap-1 overflow-x-auto border-b border-line bg-[var(--bg)] px-2 [scrollbar-width:none] sm:px-0" aria-label="Space">
        {tabs.map(([t, label, n]) => (
          <Link key={t} href={href(t)} scroll={false} aria-current={tab === t ? 'page' : undefined}
            className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-[15px] font-semibold transition-colors ${tab === t ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
            {t === 'members' && <Icon.Lock size={14} />}{label}{n !== null && n > 0 && <span className="rounded-full bg-surface px-1.5 text-[12px] font-medium tabular-nums text-muted">{compactNumber(n, locale)}</span>}
          </Link>
        ))}
      </nav>

      <main className="px-4 sm:px-0">
        {page && page.videos.length > 0 && (
          <div className="flex items-center gap-2 pb-1 pt-4" role="group" aria-label="Sort">
            {(['latest', 'popular', 'oldest'] as const).map((s) => (
              <Link key={s} href={href(tab, s)} scroll={false} aria-current={sort === s ? 'true' : undefined}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${sort === s ? 'bg-ink text-[var(--bg)]' : 'bg-surface text-ink hover:bg-surface-hover'}`}>{s === 'latest' ? 'Latest' : s === 'popular' ? 'Popular' : 'Oldest'}</Link>
            ))}
          </div>
        )}
        {tab === 'members' && !viewer.isOwner && paid && (
          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-accent/40 bg-accent-soft p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[14px]"><b>Members-only videos.</b> Join {c.name} to watch them all. Your payment goes to the creator.</p>
            <JoinSpace handle={c.handle} name={c.name} />
          </div>
        )}

        {tab === 'about' ? (
          <section className="grid gap-6 py-6 lg:grid-cols-[1fr_320px]">
            <div className="max-w-3xl">
              <h2 className="text-[18px] font-semibold">About</h2>
              <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink">{c.description ? linkify(c.description) : viewer.isOwner ? <Link href="/settings#channel" className="text-brand">Add a description so people know what your Space is about.</Link> : 'No description yet.'}</p>
            </div>
            <dl className="h-fit space-y-3 rounded-2xl border border-line bg-elevated p-4 text-[14px]">
              <div className="flex items-center gap-3"><Icon.Clock size={18} className="text-muted" /><dd>Joined {fullDate(c.createdAt, locale)}</dd></div>
              <div className="flex items-center gap-3"><Icon.Following size={18} className="text-muted" /><dd>{followersLabel(c.followerCount, locale)}</dd></div>
              <div className="flex items-center gap-3"><Icon.Eye size={18} className="text-muted" /><dd>{compactNumber(c.totalViews, locale)} views</dd></div>
              {c.country && <div className="flex items-center gap-3"><Icon.Globe size={18} className="text-muted" /><dd>{countryName(c.country, locale)}</dd></div>}
              <div className="flex items-center gap-3">{paid ? <Icon.Lock size={18} className="text-muted" /> : <Icon.Spark size={18} className="text-muted" />}<dd>{paid ? 'Paid Space: members support it directly' : 'Free Space: supported by views, watch time and Sparks'}</dd></div>
            </dl>
          </section>
        ) : page && page.videos.length ? (
          <div className="pt-4">
            <VideoGrid key={query} first={page} endpoint={`/channels/${encodeURIComponent(c.handle)}${query}`} moments={tab === 'moments'} bleed={false} />
          </div>
        ) : (
          <div className="mx-auto max-w-md py-16 text-center">
            <div className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-surface text-muted">{tab === 'members' ? <Icon.Lock size={34} strokeWidth={1.4} /> : tab === 'moments' ? <Icon.Moments size={34} strokeWidth={1.4} /> : <Icon.Videos size={34} strokeWidth={1.4} />}</div>
            <h2 className="mt-5 text-[18px] font-semibold">
              {viewer.isOwner ? tab === 'members' ? 'No members-only videos yet' : tab === 'moments' ? 'Post your first Moment' : 'Your Space is ready' : tab === 'members' ? 'No members-only videos yet' : tab === 'moments' ? 'No Moments yet' : 'No videos yet'}
            </h2>
            <p className="mt-1.5 text-[14px] text-muted">
              {viewer.isOwner
                ? tab === 'members' ? 'Open a video in Creator Hub and tick “Members only”.' : 'Short vertical videos are free to post and the fastest way to be found.'
                : `${c.name} has not published anything here yet. Follow to hear when they do.`}
            </p>
            {viewer.isOwner && (
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {tab === 'members'
                  ? <Link href="/hub?tab=videos" className="facet-sm inline-flex h-10 items-center gap-2 bg-brand px-4 text-[14px] font-semibold text-on-brand">Choose videos</Link>
                  : <Link href="/moments/new" className="facet-sm inline-flex h-10 items-center gap-2 bg-brand px-4 text-[14px] font-semibold text-on-brand"><Icon.Plus size={18} />Post a Moment</Link>}
                {!c.avatarUrl && <Link href="/settings#channel" className="facet-sm inline-flex h-10 items-center gap-2 bg-surface px-4 text-[14px] font-semibold"><Icon.ImageAdd size={17} />Add a picture</Link>}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
