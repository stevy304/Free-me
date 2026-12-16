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
import { apiGet, getLocale, getT } from '@/lib/server-api';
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
  const [locale, t] = await Promise.all([getLocale(), getT()]);
  const base = `/@${c.handle}`;
  const href = (t: Tab, s: Sort = 'latest') => `${base}?tab=${t}${s !== 'latest' ? `&sort=${s}` : ''}`;

  const tabs: Array<[Tab, string, number | null]> = [
    ['videos', t('space.tab.videos'), counts.videos], ['moments', t('space.tab.moments'), counts.moments],
    ...(paid || counts.members ? [['members', t('space.tab.members'), counts.members] as [Tab, string, number]] : []),
    ['about', t('space.tab.about'), null],
  ];

  return (
    <div className="mx-auto max-w-[1284px] pb-10 sm:px-6">
      {/* Profile head, as on TikTok: no banner; picture, name and handle, the three numbers, then the buttons and bio.
          Centred on phones; picture on the left on computers. */}
      <header className="px-4 pt-6 sm:flex sm:items-start sm:gap-8 sm:px-0 sm:pt-8">
        <div className="mx-auto w-fit shrink-0 sm:mx-0">
          <div className="hidden sm:block"><Avatar name={c.name} src={c.avatarUrl} size={168} /></div>
          <div className="sm:hidden"><Avatar name={c.name} src={c.avatarUrl} size={96} /></div>
        </div>

        <div className="min-w-0 flex-1 text-center sm:text-left">
          <h1 className="mt-3 flex items-center justify-center gap-1.5 font-display text-[21px] font-extrabold leading-tight tracking-tight sm:mt-1 sm:justify-start sm:text-[30px]">
            <span className="truncate">{c.name}</span>{c.isVerified && <VerifiedBadge size={20} kind={c.badge} />}
          </h1>
          <p className="mt-0.5 text-[14px] font-medium text-muted sm:text-[16px]">@{c.handle}</p>

          <dl className="mx-auto mt-4 flex w-fit items-stretch sm:mx-0 sm:mt-3 sm:gap-6" aria-label={c.name}>
            {([
              [c.followerCount, t('space.stat.followers')],
              [Number(c.totalViews), t('space.stat.views')],
              [counts.videos + counts.moments, t('space.stat.posts')],
            ] as const).map(([n, label], i) => (
              <div key={label} className={`flex flex-col-reverse items-center px-5 sm:flex-row-reverse sm:items-baseline sm:gap-1.5 sm:px-0 ${i ? 'border-l border-line sm:border-0' : ''}`}>
                <dt className="text-[13px] text-muted sm:text-[15px]">{label}</dt>
                <dd className="text-[17px] font-bold tabular-nums text-ink sm:text-[17px]">{compactNumber(n, locale)}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-4 flex flex-wrap items-start justify-center gap-2 sm:justify-start">
            {viewer.isOwner ? <>
              <Link href="/settings#channel" className="facet-sm inline-flex h-10 min-w-[132px] items-center justify-center gap-2 bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover"><Icon.Pencil size={17} />{t('space.edit')}</Link>
              <Link href="/moments/new" className="facet-sm inline-flex h-10 items-center justify-center gap-2 bg-brand px-4 text-[14px] font-semibold text-on-brand hover:bg-brand-strong"><Icon.Plus size={18} />{t('space.post')}</Link>
              <Link href="/hub" aria-label={t('watch.creatorHub')} className="facet-sm inline-flex h-10 items-center justify-center gap-2 bg-surface px-3 text-[14px] font-semibold hover:bg-surface-hover"><Icon.Hub size={18} /><span className="max-sm:hidden">{t('watch.creatorHub')}</span></Link>
            </> : <>
              <FollowButton handle={c.handle} initial={viewer.following} initialCount={c.followerCount} wide />
              <Link href={`/messages?to=${encodeURIComponent(c.handle)}`} className="facet-sm inline-flex h-10 items-center justify-center gap-2 bg-surface px-4 text-[14px] font-semibold hover:bg-surface-hover"><Icon.Message size={18} />{t('space.message')}</Link>
              <JoinSpace handle={c.handle} name={c.name} />
            </>}
          </div>

          {c.description && <Link href={href('about')} className="mx-auto mt-4 line-clamp-3 max-w-md whitespace-pre-line text-[14px] leading-relaxed text-ink sm:mx-0 sm:max-w-2xl">{c.description}</Link>}
          {paid && c.earning?.priceUsdCents ? (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-[12px] font-semibold text-ink"><Icon.Lock size={13} className="text-accent" />{t('space.paidBadge', { price: usd(c.earning.priceUsdCents, locale) })}</p>
          ) : null}
          {!viewer.isOwner && <div className="mt-3 flex justify-center sm:justify-start"><CreatorSupport handle={c.handle} owner={false} /></div>}
        </div>
      </header>

      <nav className="sticky top-14 z-20 sm:top-16 mt-6 flex gap-1 overflow-x-auto border-b border-line bg-[var(--bg)] px-2 [scrollbar-width:none] sm:px-0" aria-label={c.name}>
        {tabs.map(([t, label, n]) => (
          <Link key={t} href={href(t)} scroll={false} aria-current={tab === t ? 'page' : undefined}
            className={`-mb-px flex flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-[14px] sm:flex-none sm:px-3 sm:text-[15px] font-semibold transition-colors ${tab === t ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
            {t === 'members' && <Icon.Lock size={14} />}{label}{n !== null && n > 0 && <span className="max-sm:hidden rounded-full bg-surface px-1.5 text-[12px] font-medium tabular-nums text-muted">{compactNumber(n, locale)}</span>}
          </Link>
        ))}
      </nav>

      <main className="px-4 sm:px-0">
        {page && page.videos.length > 0 && (
          <div className="flex items-center gap-2 pb-1 pt-4" role="group" aria-label="Sort">
            {(['latest', 'popular', 'oldest'] as const).map((s) => (
              <Link key={s} href={href(tab, s)} scroll={false} aria-current={sort === s ? 'true' : undefined}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${sort === s ? 'bg-ink text-[var(--bg)]' : 'bg-surface text-ink hover:bg-surface-hover'}`}>{t(`space.sort.${s}`)}</Link>
            ))}
          </div>
        )}
        {tab === 'members' && !viewer.isOwner && paid && (
          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-accent/40 bg-accent-soft p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[14px]"><b>{t('space.membersTitle')}</b> {t('space.membersBody', { name: c.name })}</p>
            <JoinSpace handle={c.handle} name={c.name} />
          </div>
        )}

        {tab === 'about' ? (
          <section className="grid gap-6 py-6 lg:grid-cols-[1fr_320px]">
            <div className="max-w-3xl">
              <h2 className="text-[18px] font-semibold">{t('space.tab.about')}</h2>
              <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink">{c.description ? linkify(c.description) : viewer.isOwner ? <Link href="/settings#channel" className="text-brand">{t('space.addDescription')}</Link> : t('space.noDescription')}</p>
            </div>
            <dl className="h-fit space-y-3 rounded-2xl border border-line bg-elevated p-4 text-[14px]">
              <div className="flex items-center gap-3"><Icon.Clock size={18} className="text-muted" /><dd>{t('space.joined', { date: fullDate(c.createdAt, locale) })}</dd></div>
              <div className="flex items-center gap-3"><Icon.Following size={18} className="text-muted" /><dd>{followersLabel(c.followerCount, locale)}</dd></div>
              <div className="flex items-center gap-3"><Icon.Eye size={18} className="text-muted" /><dd>{t('space.views', { count: compactNumber(c.totalViews, locale) })}</dd></div>
              {c.country && <div className="flex items-center gap-3"><Icon.Globe size={18} className="text-muted" /><dd>{countryName(c.country, locale)}</dd></div>}
              <div className="flex items-center gap-3">{paid ? <Icon.Lock size={18} className="text-muted" /> : <Icon.Spark size={18} className="text-muted" />}<dd>{paid ? t('space.paidInfo') : t('space.freeInfo')}</dd></div>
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
              {t(tab === 'members' ? 'space.empty.members' : viewer.isOwner ? tab === 'moments' ? 'space.empty.ownerMoments' : 'space.empty.ownerReady' : tab === 'moments' ? 'space.empty.moments' : 'space.empty.videos')}
            </h2>
            <p className="mt-1.5 text-[14px] text-muted">
              {viewer.isOwner
                ? t(tab === 'members' ? 'space.empty.ownerMembersHint' : 'space.empty.ownerHint')
                : t('space.empty.visitorHint', { name: c.name })}
            </p>
            {viewer.isOwner && (
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {tab === 'members'
                  ? <Link href="/hub?tab=videos" className="facet-sm inline-flex h-10 items-center gap-2 bg-brand px-4 text-[14px] font-semibold text-on-brand">{t('space.chooseVideos')}</Link>
                  : <Link href="/moments/new" className="facet-sm inline-flex h-10 items-center gap-2 bg-brand px-4 text-[14px] font-semibold text-on-brand"><Icon.Plus size={18} />{t('space.postMoment')}</Link>}
                {!c.avatarUrl && <Link href="/settings#channel" className="facet-sm inline-flex h-10 items-center gap-2 bg-surface px-4 text-[14px] font-semibold"><Icon.ImageAdd size={17} />{t('space.addPicture')}</Link>}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
