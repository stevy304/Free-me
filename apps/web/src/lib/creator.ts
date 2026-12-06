import type { Viewer } from './types';

/** Longer videos and Creator Hub: invited or approved creators, upgraded accounts (Creator pass, Premium) and administrators. */
export const canUploadLong = (v: Viewer) => v.canUploadLong ?? v.user.roles.some((r) => r === 'CREATOR' || r === 'ADMIN');
