import {createContext, useContext} from 'react';
import type {Profile} from '../shared/types';

export interface Session {
  user: Profile;
  updateUser(user: Profile): void;
  signOut(): Promise<void>;
  /** Re-open the store after moving to another family book. */
  reload(): void;
}
export const SessionContext = createContext<Session | null>(null);
export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Session missing');
  return session;
}

const PROFILE_KEY = 'cashkeeper-profile';
export function cachedProfile(): Profile | null {
  try {
    const value = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
    return value && typeof value.id === 'string' && typeof value.bookId === 'string' ? value : null;
  } catch {
    return null;
  }
}
export function cacheProfile(profile: Profile | null) {
  if (profile) localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  else localStorage.removeItem(PROFILE_KEY);
}
