'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { currentTheme, setTheme } from './theme';
import { setupPwa } from '@/lib/pwa';
import type { Viewer } from '@/lib/types';
import { ShellProvider } from './ShellContext';
import type { Lang, TextOverrides } from '@/i18n';
import { MiniDock } from '@/components/player/MiniDock';
import { Header } from './Header';
import { MobileDock } from './MobileDock';
import { UploadsProvider } from '../hub/UploadsContext';
import { UploadDialog } from '../hub/UploadDialog';
import { startReach } from '@/lib/reach';

export function AppShell({ viewer, locale, lang, texts, children }: { viewer: Viewer | null; locale: string; lang: Lang; texts?: TextOverrides; children: ReactNode }) {
  // Keeps the theme right if React ever re-renders <html>, and follows the device when it switches light/dark.
  useEffect(() => {
    setTheme(currentTheme());
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = () => { if (currentTheme() === 'system') setTheme('system'); };
    mq.addEventListener('change', follow);
    return () => mq.removeEventListener('change', follow);
  }, []);
  useEffect(() => { setupPwa(); }, []);
  // Like a chat app: pages open at once from memory, and when the app comes back after a minute or more away, what is
  // on screen stays while fresh data replaces it quietly (no loading screen).
  const router = useRouter();
  useEffect(() => {
    let hiddenAt = 0;
    const onVisible = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 60_000 && navigator.onLine) router.refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    // Opened from the kept copy (public/sw.js): shown at once, then brought up to date the same way.
    // Never with no connection: the refresh would fail, and Next.js then reloads the whole page, again and again.
    const opened = window.setTimeout(() => { if (navigator.serviceWorker?.controller && navigator.onLine) router.refresh(); }, 300);
    return () => { window.clearTimeout(opened); document.removeEventListener('visibilitychange', onVisible); };
  }, [router]);
  // Impressions and traffic sources for Creator Hub (lib/reach.ts).
  useEffect(() => startReach(), []);
  // An image that cannot load (a removed or moved file) is hidden instead of showing a broken icon: the tinted box
  // behind every thumbnail and avatar shows through. One listener for the whole app.
  useEffect(() => {
    const onError = (e: Event) => { const t = e.target; if (t instanceof HTMLImageElement) t.style.visibility = 'hidden'; };
    window.addEventListener('error', onError, true);
    return () => window.removeEventListener('error', onError, true);
  }, []);
  return (
    <ShellProvider viewer={viewer} locale={locale} lang={lang} texts={texts}>
      <UploadsProvider>
        <Header />
        <main className="min-h-[calc(100dvh-4rem-1px)] pb-28 md:pb-10">{children}</main>
        <MiniDock />
        <MobileDock />
        {viewer?.channel && <UploadDialog />}
      </UploadsProvider>
    </ShellProvider>
  );
}
