import { Compass, Home, Inbox, User, type LucideIcon } from 'lucide-react';

export type Screen = 'home' | 'explore' | 'inbox' | 'profile';
export const NAV: Array<{ id: Screen; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'profile', label: 'Profile', icon: User },
];
