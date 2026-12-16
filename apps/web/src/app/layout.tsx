import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { getLang, getLocale, getTexts, getViewer, siteOrigin } from '@/lib/server-api';
import './fonts/fonts.css';
import './globals.css';

const DESCRIPTION = 'Watch and share videos from creators everywhere. Your content. Your freedom. Your opportunity.';

/** Absolute addresses for link previews (WhatsApp, X, Facebook...) come from the site's public origin. */
export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(await siteOrigin()),
    title: { default: 'Getplay', template: '%s - Getplay' },
    description: DESCRIPTION,
    applicationName: 'Getplay',
    // Added to an iPhone home screen: opens full screen with the Getplay name.
    appleWebApp: { capable: true, title: 'Getplay', statusBarStyle: 'default' },
    openGraph: { siteName: 'Getplay', type: 'website', title: 'Getplay', description: DESCRIPTION, images: [{ url: '/apple-icon.png', width: 180, height: 180, alt: 'Getplay' }] },
    twitter: { card: 'summary', title: 'Getplay', description: DESCRIPTION },
  };
}
export const viewport: Viewport = {
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f6f0e7' }, { media: '(prefers-color-scheme: dark)', color: '#14110f' }],
  width: 'device-width', initialScale: 1,
};

/** Applies the device theme before the first paint when the visitor chose "use device theme". */
const THEME_SCRIPT = `try{var m=document.cookie.match(/(?:^|; )fm_theme=(light|dark|system)/);var t=m?m[1]:'system';if(t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [viewer, jar, locale, lang, allTexts] = await Promise.all([getViewer().catch(() => null), cookies(), getLocale(), getLang(), getTexts()]);
  // Only the visitor's language (and English, the fallback) travels to the browser.
  const texts = { [lang]: allTexts[lang] ?? {}, en: allTexts.en ?? {} };
  const theme = jar.get('fm_theme')?.value;
  return (
    <html lang={lang} className={theme === 'dark' ? 'dark' : undefined} suppressHydrationWarning>
      <head>
        {/* Private preview tunnels need their session cookie on manifest requests. */}
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      {/* Browser extensions (Grammarly, password managers…) add attributes to <body> before React loads. */}
      <body className="font-sans" suppressHydrationWarning>
        <AppShell viewer={viewer} locale={locale} lang={lang} texts={texts}>{children}</AppShell>
      </body>
    </html>
  );
}
