'use client';

import type { ActivityDto, MyProfileDto, UserCardDto } from '@vantor/contracts';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const profileKeys = { me: ['profile', 'me'] as const, activity: ['profile', 'activity'] as const, cards: (ids: string[]) => ['profile', 'cards', ids] as const };

export const useMyProfile = () => useQuery({ queryKey: profileKeys.me, queryFn: () => api<MyProfileDto>('/me/profile') });
export const useMyActivity = () => useQuery({ queryKey: profileKeys.activity, queryFn: () => api<ActivityDto[]>('/me/activity') });
/** Cards of colleagues (avatar, color, role) for lists like approvals and audit. */
export const useUserCards = (ids: string[]) => {
  const key = [...new Set(ids.filter(Boolean))].sort();
  return useQuery({ queryKey: profileKeys.cards(key), queryFn: () => api<UserCardDto[]>('/users/cards', { query: { ids: key.join(',') } }), enabled: key.length > 0, staleTime: 5 * 60_000 });
};
