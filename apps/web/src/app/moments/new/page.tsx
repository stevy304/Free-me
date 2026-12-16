import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { canUploadLong } from '@/lib/creator';
import { getViewer } from '@/lib/server-api';
import { PostMoment } from './PostMoment';

export const metadata: Metadata = { title: 'Post a Moment' };

/** Posting a Moment: free for every Space (no approval, no plan). Without a Space yet, it is created first (also free). */
export default async function NewMoment() {
  const viewer = await getViewer();
  if (!viewer) redirect('/login?returnTo=/moments/new');
  if (!viewer.channel) redirect('/channel/create');
  const creator = canUploadLong(viewer);
  return <PostMoment creator={creator} />;
}
