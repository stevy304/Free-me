'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { setTextOverrides, translator, type Lang, type T, type TextOverrides } from '@/i18n';
import type { Viewer } from '@/lib/types';

interface Shell {
  viewer: Viewer | null;
  /** The visitor's language for numbers and dates (same on server and browser). */
  locale: string;
  /** The interface language (English, Kinyarwanda or French). */
  lang: Lang;
  t: T;
}
const Ctx = createContext<Shell | null>(null);

export function ShellProvider({ viewer, locale, lang, texts, children }: { viewer: Viewer | null; locale: string; lang: Lang; texts?: TextOverrides; children: ReactNode }) {
  // Administrators' words, as the server rendered with them (so the page does not change once it is interactive).
  const value = useMemo(() => { setTextOverrides(texts); return { viewer, locale, lang, t: translator(lang) }; }, [viewer, locale, lang, texts]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useShell(): Shell {
  const v = useContext(Ctx);
  if (!v) throw new Error('useShell outside ShellProvider');
  return v;
}

/** Translations in client components: `const t = useT(); t('nav.current')`. */
export function useT(): T { return useShell().t; }
