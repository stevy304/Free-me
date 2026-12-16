/**
 * Google Ad Manager tags built from what the Ad Manager account shows, so nobody copies long addresses by hand:
 * the network code (Admin → Global settings), the ad unit codes (Inventory → Ad units) and the AdSense publisher ID
 * linked to Ad Manager (for ads.txt). The player adds the page address, correlator and mute state to each request.
 */
export interface AdManagerSetup { networkCode: string; videoUnit: string; audioUnit: string; publisherId: string }

export const NETWORK_CODE = /^\d{3,15}$/;
export const AD_UNIT = /^[A-Za-z0-9_.\-]+(\/[A-Za-z0-9_.\-]+)*$/;
export const PUBLISHER_ID = /^pub-\d{10,20}$/;
/** Google's certification authority ID, the same for every Google ads.txt line. */
const GOOGLE_TAG_ID = 'f08c47fec0942fa0';

/** Problems with the values, in plain words (empty: all good). The audio unit and publisher ID may stay empty. */
export function adManagerProblems(s: AdManagerSetup): string[] {
  const p: string[] = [];
  if (!NETWORK_CODE.test(s.networkCode.trim())) p.push('Network code: the number in Ad Manager → Admin → Global settings.');
  if (!AD_UNIT.test(s.videoUnit.trim().replace(/^\/+/, ''))) p.push('Video ad unit: its code from Inventory → Ad units (letters, numbers, _ - . and /).');
  if (s.audioUnit.trim() && !AD_UNIT.test(s.audioUnit.trim().replace(/^\/+/, ''))) p.push('Audio ad unit: its code from Inventory → Ad units.');
  const pub = s.publisherId.trim().replace(/^ca-/, '');
  if (pub && !PUBLISHER_ID.test(pub)) p.push('Publisher ID looks like pub-1234567890123456 (AdSense → Account → Account information).');
  return p;
}

/** The VAST tag for one ad unit: video or audio, linear, VAST 4 when the ad server has it. */
export function adManagerTag(networkCode: string, unit: string, format: 'video' | 'audio'): string {
  const u = new URL('https://pubads.g.doubleclick.net/gampad/ads');
  u.searchParams.set('iu', `/${networkCode.trim()}/${unit.trim().replace(/^\/+/, '')}`);
  u.searchParams.set('sz', format === 'audio' ? '1x1' : '640x360');
  u.searchParams.set('gdfp_req', '1');
  u.searchParams.set('output', 'xml_vast4');
  u.searchParams.set('unviewed_position_start', '1');
  u.searchParams.set('env', 'vp');
  u.searchParams.set('impl', 's');
  u.searchParams.set('ad_type', format === 'audio' ? 'audio' : 'video');
  return u.toString();
}

/** The ads.txt (and app-ads.txt) line for the AdSense account linked to Ad Manager. */
export function googleAdsTxtLine(publisherId: string): string {
  return `google.com, ${publisherId.trim().replace(/^ca-/, '')}, DIRECT, ${GOOGLE_TAG_ID}`;
}

/** Reads the setup back from saved Google tags (so the form opens filled in). */
export function setupFromTags(videoTag: string | undefined, audioTag: string | undefined, adsTxt: string[]): AdManagerSetup {
  const iu = (t?: string) => { try { return t ? new URL(t).searchParams.get('iu') ?? '' : ''; } catch { return ''; } };
  const split = (s: string) => { const m = /^\/(\d+)\/(.+)$/.exec(s); return m ? { code: m[1], unit: m[2] } : { code: '', unit: '' }; };
  const v = split(iu(videoTag)); const a = split(iu(audioTag));
  const pub = adsTxt.map((l) => /^google\.com,\s*(pub-\d+)/i.exec(l)?.[1]).find(Boolean) ?? '';
  return { networkCode: v.code || a.code, videoUnit: v.unit, audioUnit: a.unit, publisherId: pub };
}
