import { adWebConfig } from '@/lib/server-api';

/**
 * /ads.txt: the public list of who may sell this site's ads. Google and other networks check it before they pay.
 * Set the lines in Administration → Ad networks (or ADS_TXT, lines separated by "|"); until then the file is empty.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  const lines = (await adWebConfig()).adsTxt.filter((l) => /^[\w.-]+,\s*[\w-]+,\s*(DIRECT|RESELLER)(,\s*\w+)?$/i.test(l));
  return new Response(lines.length ? `${lines.join('\n')}\n` : '', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
