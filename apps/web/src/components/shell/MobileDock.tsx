'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import * as Icon from '@/components/icons';
import { Avatar } from '../Avatar';
import { me } from '@/lib/me';
import { useShell } from './ShellContext';
import { tabActive } from './Header';
import { useUploads } from '../hub/UploadsContext';
import { canUploadLong } from '@/lib/creator';

/** Phones: a floating dock (not a full-width bar) with the main places and Create in the middle. */
export function MobileDock() {
  const { viewer, t } = useShell();
  const path = usePathname();
  const { openDialog } = useUploads();
  const [sheet, setSheet] = useState(false);
  useEffect(() => { setSheet(false); }, [path]);
  useEffect(() => {
    if (!sheet) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheet(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [sheet]);
  // The login page and the watch page (where the video takes the screen, as in video apps) have no dock.
  if (path === '/login' || path === '/watch') return null;
  // Create, as on YouTube's app: a sheet of what you can make. Spaces that post Moments only go straight there (like the header).
  const full = !!viewer?.channel && canUploadLong(viewer);
  const create = !viewer ? '/login?returnTo=/channel/create' : !viewer.channel ? '/channel/create' : '/moments/new';
  const row = 'flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left text-[15px] font-medium hover:bg-surface';
  const ring = 'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface';
  const upload = (kind: 'video' | 'moment' | 'podcast') => { setSheet(false); openDialog(null, kind); };
  const item = (href: string, label: string, I: typeof Icon.Home) => {
    const on = tabActive(href, path);
    return (
      <Link href={href} prefetch aria-current={on ? 'page' : undefined} className={`flex flex-1 flex-col items-center gap-1 text-[10.5px] font-semibold ${on ? 'text-[#f4ede3]' : 'text-[#b0a397]'}`}>
        <I size={23} filled={on} className={on ? 'text-[#d65f36]' : undefined} />{label}
      </Link>
    );
  };
  const meOn = path === '/you';
  return (
    <>
    <nav aria-label={t('nav.main')} className="facet fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 flex h-16 items-center bg-[rgb(20_17_15/0.95)] px-1 shadow-[0_12px_32px_rgb(0_0_0/0.3)] backdrop-blur md:hidden">
      {item('/', t('nav.current'), Icon.Home)}
      {item('/moments', t('nav.moments'), Icon.Moments)}
      {/* Create: the clay diamond of the Getplay mark. */}
      {full
        ? <button type="button" onClick={() => setSheet(true)} aria-label={t('header.create')} aria-haspopup="menu" aria-expanded={sheet} className="diamond mx-1 grid h-[52px] w-[52px] shrink-0 place-items-center bg-[#d65f36] text-[#fffaf3]"><Icon.Plus size={24} strokeWidth={2.4} /></button>
        : <Link href={create} aria-label={t('header.create')} className="diamond mx-1 grid h-[52px] w-[52px] shrink-0 place-items-center bg-[#d65f36] text-[#fffaf3]"><Icon.Plus size={24} strokeWidth={2.4} /></Link>}
      {item('/following', t('nav.following'), Icon.Following)}
      <Link href="/you" prefetch aria-current={meOn ? 'page' : undefined} className={`flex flex-1 flex-col items-center gap-1 text-[10.5px] font-semibold ${meOn ? 'text-[#f4ede3]' : 'text-[#b0a397]'}`}>
        {viewer ? <span className={`rounded-full ${meOn ? 'ring-2 ring-[#d65f36] ring-offset-1 ring-offset-[#14110f]' : ''}`}><Avatar {...me(viewer)} size={23} /></span> : <Icon.PersonCircle size={23} className={meOn ? 'text-[#d65f36]' : undefined} />}{t('nav.me')}
      </Link>
    </nav>
    {/* Outside the dock: its blur would hold a fixed sheet inside it. */}
    {sheet && (
      <>
        <div className="fixed inset-0 z-50 bg-black/50 md:hidden" onClick={() => setSheet(false)} aria-hidden />
        <div role="menu" aria-label={t('header.create')} className="glass-menu fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-line px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 text-ink shadow-[0_-12px_40px_rgb(0_0_0/0.45)] md:hidden">
          <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-muted/40" aria-hidden />
          <div className="flex items-center justify-between px-3 pb-1 pt-1">
            <p className="text-[17px] font-bold">{t('header.create')}</p>
            <button type="button" onClick={() => setSheet(false)} aria-label="Close" className="-mr-1 grid h-10 w-10 place-items-center rounded-full hover:bg-surface"><Icon.Close size={22} /></button>
          </div>
          <button role="menuitem" type="button" onClick={() => upload('video')} className={row}><span className={ring}><Icon.Upload size={20} strokeWidth={1.6} /></span>{t('create.uploadVideo')}</button>
          <button role="menuitem" type="button" onClick={() => upload('moment')} className={row}><span className={ring}><Icon.Moments size={20} /></span>{t('create.postMoment')}</button>
          <button role="menuitem" type="button" onClick={() => upload('podcast')} className={row}><span className={ring}><Icon.Mic size={20} /></span>{t('create.uploadPodcast')}</button>
          <Link role="menuitem" href="/go-live" className={row}><span className={ring}><Icon.Live size={20} /></span>{t('create.goLive')}</Link>
          <Link role="menuitem" href="/studio/ads" className={row}><span className={ring}><Icon.Megaphone size={20} /></span>{t('create.createAd')}</Link>
          <Link role="menuitem" href="/hub" className={row}><span className={ring}><Icon.Hub size={20} /></span>{t('create.creatorHub')}</Link>
        </div>
      </>
    )}
    </>
  );
}
