'use client';

import * as Icon from '@/components/icons';

export type AdAction = 'WEBSITE' | 'MESSAGE' | 'CALL' | 'WHATSAPP' | 'NONE';
export interface AdAdvertiser { name: string; avatarUrl: string | null; handle: string; verified: boolean }
export interface AdCardData { headline: string; businessName: string; advertiser?: AdAdvertiser; action?: AdAction; destinationUrl: string | null; phone?: string | null }

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

/** Where the ad's button leads: the website, a conversation with the advertiser's Space, a phone call or WhatsApp. */
export function adTarget(ad: AdCardData): { href: string; label: string; external: boolean; sub?: string; phone?: boolean } | null {
  const action = ad.action ?? (ad.destinationUrl ? 'WEBSITE' : 'NONE');
  if (action === 'CALL' && ad.phone) return { href: `tel:${ad.phone}`, label: 'Call', external: false, sub: ad.phone, phone: true };
  if (action === 'WHATSAPP' && ad.phone) return { href: `https://wa.me/${ad.phone.replace(/\D/g, '')}`, label: 'WhatsApp', external: true, sub: ad.phone };
  if (action === 'WEBSITE' && ad.destinationUrl) return { href: ad.destinationUrl, label: 'Visit website', external: true };
  if (action === 'MESSAGE' && ad.advertiser?.handle) return { href: `/messages?to=${encodeURIComponent(ad.advertiser.handle)}`, label: 'Send message', external: false };
  return null;
}

/** The advertiser's picture: their Space's avatar, or their initial on a gradient. */
export function AdAvatar({ ad, size = 36 }: { ad: AdCardData; size?: number }) {
  const name = ad.advertiser?.name ?? ad.businessName;
  return ad.advertiser?.avatarUrl
    ? <img src={ad.advertiser.avatarUrl} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover ring-2 ring-white/25" style={{ width: size, height: size }} />
    : <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#f5c56b] to-[#e07a3c] font-display font-extrabold text-[#2a1a02] ring-2 ring-white/25" style={{ width: size, height: size, fontSize: size * 0.42 }}>{name.trim().charAt(0).toUpperCase() || 'A'}</span>;
}

/**
 * Instagram-style action bar, docked under the ad (never over it): who is advertising, then one full-width call to
 * action ("Visit website ›", "Send message ›"). Advertisers who chose no button get just their name and picture.
 */
export function AdActionBar({ ad, onAction, overlay = false }: { ad: AdCardData; onAction: () => void; overlay?: boolean }) {
  const target = adTarget(ad);
  const name = ad.advertiser?.name ?? ad.businessName;
  const sub = target?.sub ?? (target?.external ? host(target.href) : ad.advertiser?.handle ? `@${ad.advertiser.handle}` : null);
  const identity = (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <AdAvatar ad={ad} size={overlay ? 32 : 38} />
      <span className="min-w-0 leading-tight">
        <span className="flex items-center gap-1 text-[14px] font-bold"><span className="truncate">{name}</span>{ad.advertiser?.verified && <Icon.Verified size={14} className="shrink-0 text-[#3ea6ff]" />}</span>
        <span className="block truncate text-[12px] text-white/75">{ad.headline}{sub ? ` · ${sub}` : ''}</span>
      </span>
    </span>
  );
  const shell = `flex w-full items-center gap-3 px-3 text-white ${overlay ? 'h-14 bg-black/70 backdrop-blur-md' : 'h-16 sm:rounded-b-2xl'}`;
  if (!target) return <div className={`${shell} ${overlay ? '' : 'bg-[#15181d]'}`} data-testid="ad-action-bar">{identity}<span className="rounded bg-[#e8b04a] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#2a1a02]">Sponsored</span></div>;
  return (
    <a href={target.href} {...(target.external ? { target: '_blank', rel: 'noopener noreferrer nofollow sponsored' } : {})} onClick={onAction} data-testid="ad-action-bar"
      className={`${shell} group ${overlay ? '' : 'bg-gradient-to-r from-[#1f6fe5] to-[#3ea6ff]'} transition hover:brightness-110`}>
      {identity}
      <span className={`flex shrink-0 items-center gap-1 rounded-full px-4 py-2 text-[13.5px] font-bold ${overlay ? 'bg-[#3ea6ff] text-[#04121f]' : 'bg-white text-[#0b3c8c]'}`}>
        {target.phone ? <Icon.Phone size={15} /> : target.external ? <Icon.ExternalLink size={15} /> : <Icon.Message size={15} />}{target.label}<Icon.ChevronRight size={16} className="-mr-1 transition-transform group-hover:translate-x-0.5" />
      </span>
    </a>
  );
}
