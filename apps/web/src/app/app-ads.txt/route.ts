import { adWebConfig } from '@/lib/server-api';

/**
 * /app-ads.txt: who may sell ads shown in the Getplay Android app. App ad networks (Ad Manager, AdMob, InMobi) look
 * for it on the website named in the app's store listing. Set the lines in Administration → Ad networks.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  const lines = (await adWebConfig()).appAdsTxt.filter((l) => /^[\w.-]+,\s*[\w-]+,\s*(DIRECT|RESELLER)(,\s*\w+)?$/i.test(l));
  return new Response(lines.length ? `${lines.join('\n')}\n` : '', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
