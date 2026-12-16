/**
 * /ads.txt: the public list of who may sell this site's ads. Google asks for it before it pays out. Put the line
 * Google gives you in ADS_TXT (several lines can be separated by "|"); until then the file is empty.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  const lines = (process.env.ADS_TXT ?? '').split('|').map((l) => l.trim()).filter((l) => /^[\w.-]+,\s*[\w-]+,\s*(DIRECT|RESELLER)(,\s*[\w]+)?$/i.test(l));
  return new Response(lines.length ? `${lines.join('\n')}\n` : '', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
