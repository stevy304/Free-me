import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getT, getViewer } from '@/lib/server-api';
import { ApplyView } from './ApplyView';

export async function generateMetadata(): Promise<Metadata> { return { title: (await getT())('apply.title') }; }

export default async function Apply() {
  const viewer = await getViewer();
  if (!viewer) redirect('/login?returnTo=/apply');
  return <ApplyView />;
}
