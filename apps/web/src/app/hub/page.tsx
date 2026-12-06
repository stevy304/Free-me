import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getT, getViewer } from '@/lib/server-api';
import { HubContent } from './HubContent';
import { canUploadLong } from '@/lib/creator';

export async function generateMetadata(): Promise<Metadata> { return { title: (await getT())('watch.creatorHub') }; }

export default async function CreatorHub() {
  const viewer = await getViewer();
  if (!viewer) redirect('/login?returnTo=/hub');
  // Longer videos: by invitation, an approved application, or an upgrade (Creator pass, Premium).
  // Without longer-video access, the Space still posts Moments (free).
  if (!canUploadLong(viewer)) redirect(viewer.channel ? '/moments/new' : '/apply');
  if (!viewer.channel) redirect('/channel/create');
  return <HubContent handle={viewer.channel.handle} />;
}
