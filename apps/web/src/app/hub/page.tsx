import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getT, getViewer } from '@/lib/server-api';
import { HubContent } from './HubContent';
import { canUploadLong } from '@/lib/creator';

export async function generateMetadata(): Promise<Metadata> { return { title: (await getT())('watch.creatorHub') }; }

export default async function CreatorHub() {
  const viewer = await getViewer();
  if (!viewer) redirect('/login?returnTo=/hub');
  // Every Space has its Hub (its Moments, stats, money). Longer videos need an invitation, an approved application
  // or an upgrade (Creator pass, Premium): without them, Upload posts a Moment.
  if (!viewer.channel) redirect(canUploadLong(viewer) ? '/channel/create' : '/apply');
  return <HubContent handle={viewer.channel.handle} canUploadLong={canUploadLong(viewer)} />;
}
