'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import * as Icon from '@/components/icons';
import { Logo } from '../Logo';
import { VerifiedBadge } from '../VerifiedBadge';
import { AccountMenu } from './AccountMenu';
import { CreateMenu } from './CreateMenu';
import { FindPanel } from './FindPanel';
import { MessagesButton } from './MessagesButton';
import { NotificationBell } from './NotificationBell';
import { useShell } from './ShellContext';
import { LanguageMenu } from './LanguageMenu';
import { canUploadLong } from '@/lib/creator';

export const TABS = [
  { href: '/', label: 'nav.current' },
  { href: '/following', label: 'nav.following' },
  { href: '/moments', label: 'nav.moments' },
  { href: '/explore', label: 'nav.explore' },
  { href: '/trail', label: 'nav.trail' },
] as const;

export const tabActive = (href: string, path: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));

/**
 * The header: logo, the four main places as a segmented control, Find (also "/" anywhere), Create and the account.
 * No sidebar: everything else lives in the account menu and the You page.
 */
export function Header() {
  const { viewer, t } = useShell();
  const path = usePathname();
  const [find, setFind] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setFind(true); }
      // Some keydown events (e.g. Chrome autofill) carry no key at all.
      if ((e.key ?? '').toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setFind(true); }
    };
    // Pages without the bar (Moments on phones) open Find with their own button.
    const onFind = () => setFind(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('fm:find', onFind);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('fm:find', onFind); };
  }, []);
  useEffect(() => { setFind(false); }, [path]);

  // The frosted backdrop lives on ::before, not the header: a backdrop-filter on the header would stop the menus inside it from blurring the page.
  return (
    <header className={`top-0 z-40 border-b border-transparent before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-bg/85 before:backdrop-blur-md supports-[backdrop-filter]:before:bg-bg/75 ${path === '/watch' ? 'relative sm:sticky' : 'sticky'}`}>
      {/* Moments on phones: no bar, the video takes the screen; the feed shows "Moments" and a search button instead. */}
      <div className={`mx-auto flex h-14 max-w-[1600px] items-center gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 ${path === '/moments' ? 'max-md:hidden' : ''}`}>
        <Logo />
        <nav aria-label={t('nav.main')} className="facet-sm mx-auto hidden gap-0.5 bg-surface p-1 md:flex">
          {TABS.map((tab) => {
            const on = tabActive(tab.href, path);
            return (
              <Link key={tab.href} href={tab.href} prefetch aria-current={on ? 'page' : undefined}
                className={`rounded-xl px-2.5 py-2 text-[14px] font-semibold transition-colors lg:px-4 xl:px-5 ${on ? 'bg-elevated text-ink shadow-[0_1px_4px_rgb(40_24_12/0.12)]' : 'text-muted hover:text-ink'}`}>{t(tab.label)}</Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2 md:ml-0">
          <button type="button" onClick={() => setFind(true)} aria-label={t('header.findShortcut')}
            className="flex h-10 w-10 items-center justify-center gap-2.5 rounded-full text-ink hover:bg-surface sm:facet-sm sm:w-auto sm:justify-start sm:bg-surface sm:px-3 sm:text-[14px] sm:text-muted sm:hover:bg-surface-hover xl:w-56">
            <Icon.Search size={20} /><span className="hidden xl:inline">{t('header.find')}</span>
            <kbd className="ml-auto hidden rounded-md border border-line bg-elevated px-1.5 font-sans text-[11px] font-semibold xl:inline">/</kbd>
          </button>
          {viewer ? (
            <>
              <span className="hidden sm:block">{viewer.channel && canUploadLong(viewer) ? <CreateMenu /> : (
                <Link href={viewer.channel ? '/moments/new' : '/channel/create'} className="facet-sm flex h-10 items-center gap-2 bg-brand px-4 text-[14px] font-semibold text-on-brand hover:bg-brand-strong md:max-lg:px-2.5" aria-label={t('header.create')}><Icon.Plus size={20} /><span className="md:max-lg:hidden">{t('header.create')}</span></Link>
              )}</span>
              {viewer.premium?.active ? (
                <Link href="/plans" aria-label={t('header.plans')} title={t('header.plans')} className="hidden h-10 items-center gap-1.5 rounded-xl px-2.5 text-[14px] font-semibold text-muted hover:bg-surface hover:text-ink sm:flex"><VerifiedBadge size={20} kind="premium" /><span className="hidden xl:inline">{t('header.plans')}</span></Link>
              ) : (
                <Link href="/premium" className="facet-sm hidden h-10 items-center gap-1.5 bg-gradient-to-r from-[#e8b04a] to-[#d9962e] px-3 text-[14px] font-bold text-[#2a1a02] shadow-[0_2px_10px_rgb(227_154_42/0.35)] hover:brightness-105 sm:flex sm:px-4"><Icon.PremiumStar size={18} filled /><span>{t('header.upgrade')}</span></Link>
              )}
              <MessagesButton />
              <NotificationBell />
              <AccountMenu viewer={viewer} />
            </>
          ) : path === '/login' ? <LanguageMenu /> : (
            <>
            <LanguageMenu />
            <Link href={`/login?returnTo=${encodeURIComponent(path || '/')}`} className="facet-sm flex h-10 shrink-0 items-center gap-2 whitespace-nowrap bg-brand px-3 text-[14px] font-semibold text-on-brand hover:bg-brand-strong sm:px-4">
              <Icon.PersonCircle size={20} />{t('header.signIn')}
            </Link>
            </>
          )}
        </div>
      </div>
      <FindPanel open={find} onClose={() => setFind(false)} />
    </header>
  );
}
