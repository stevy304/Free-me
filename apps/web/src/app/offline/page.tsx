import type { Metadata } from 'next';
import { OfflineLibrary } from '@/components/offline/OfflineLibrary';

export const metadata: Metadata = { title: 'Offline', robots: { index: false } };
export const dynamic = 'force-static';

/** Shown by the installed app when there is no connection (kept by the service worker), with the videos saved for offline. */
export default function Offline() {
  return <div className="pt-6"><OfflineLibrary /></div>;
}
