/**
 * Prepaid ad packs for individuals: a fixed number of watched views for a fixed price, the bigger the cheaper per view.
 * Prices are set in Rwandan francs (about RWF 1,450 a dollar) and kept in US cents like every price; at that rate they
 * come to RWF 1,000, 3,000, 10,000 and 30,000. Businesses add any amount at the business rate (AD_CPM_USD_CENTS).
 *
 * A view is counted once the ad was watched for 5 seconds (or to the end of a shorter ad), see AdsController.event.
 */
export interface AdPack { id: AdPackId; usdCents: number; rwf: number; views: number }
export type AdPackId = 'p1' | 'p3' | 'p10' | 'p30';

export const AD_PACKS: readonly AdPack[] = [
  { id: 'p1', usdCents: 69, rwf: 1_000, views: 1_000 },
  { id: 'p3', usdCents: 207, rwf: 3_000, views: 3_500 },
  { id: 'p10', usdCents: 690, rwf: 10_000, views: 13_000 },
  { id: 'p30', usdCents: 2_069, rwf: 30_000, views: 45_000 },
];
export const AD_PACK_IDS = AD_PACKS.map((p) => p.id);
/** The launch offer: an advertiser's first ad, bought with the smallest pack, gets twice the views. */
export const LAUNCH_PACK: AdPackId = 'p1';
export const LAUNCH_MULTIPLIER = 2;

export const adPack = (id: string | null | undefined) => AD_PACKS.find((p) => p.id === id) ?? null;

/** Views a pack gives (doubled by the launch offer). */
export const packViews = (p: AdPack, launch: boolean) => p.views * (launch ? LAUNCH_MULTIPLIER : 1);

/**
 * The price of 1,000 views in a pack, in whole US cents, rounded down so the pack delivers at least its views
 * (a campaign's views are budget * 1000 / cpm).
 */
export const packCpm = (p: AdPack, launch: boolean) => Math.max(1, Math.floor((p.usdCents * 1000) / packViews(p, launch)));

/** The packs as the apps show them. */
export const adPacksView = () => AD_PACKS.map((p) => ({ ...p, launchViews: p.id === LAUNCH_PACK ? packViews(p, true) : null }));

/** A view counts after this many milliseconds of the ad (5 seconds, or the whole ad when shorter, less a little slack). */
export const countedAfterMs = (adSeconds: number) => Math.max(1000, Math.min(5000, adSeconds * 1000 - 500));
