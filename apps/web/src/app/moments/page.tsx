import * as Icon from '@/components/icons';
import type { Metadata } from 'next';
import { EmptyState } from '@/components/EmptyState';
import { apiGet, getT } from '@/lib/server-api';
import type { VideoPage } from '@/lib/types';
import { MomentsFeed } from './MomentsFeed';

export const metadata: Metadata = { title: 'Moments' };

/** /moments?first=<id> opens at that Moment (a shared link, or an episode chosen from its series). */
export default async function MomentsPage({ searchParams }: { searchParams: Promise<{ first?: string }> }) {
  const first = (await searchParams).first;
  const page = await apiGet<VideoPage>(`/videos?moments=true&limit=12${first && /^[0-9a-f-]{36}$/.test(first) ? `&first=${first}` : ''}`);
  if (!page?.videos.length) { const t = await getT(); return <EmptyState icon={<Icon.Moments size={36} strokeWidth={1.4} />} title={t('space.empty.moments')}>{t('moments.emptyBody')}</EmptyState>; }
  return <MomentsFeed first={page} />;
}
