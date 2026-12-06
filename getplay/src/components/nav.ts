import { Compass, Home, Radio, User, type LucideIcon } from 'lucide-react';

export type Screen = 'home' | 'explore' | 'inbox' | 'profile';
/** A place in the navigation: a screen, or Following (Home's feed of the Spaces you tune in to). */
export type Place = Screen | 'following';

/** As on Freeme's phone dock: Home, Explore, then Create (the diamond, in the middle), Following and You. */
export const NAV: Array<{ id: Place; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'following', label: 'Following', icon: Radio },
  { id: 'profile', label: 'You', icon: User },
];
