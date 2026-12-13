import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SAMPLE_VIDEOS, type SampleVideo } from '@/constants/sampleVideos';
import { mobileApi } from '@/lib/api';
import { displayCategory } from '@/lib/categories';
import type { VideoAsset } from '@/types';

// The real backend sends `locationName` ("City, Country"), an optional `place` object
// and a `categories` list. The mock server sends flat place/city/country/category strings.
function backendMeta(v: VideoAsset) {
  const raw = v as any;
  const placeObj = raw.place && typeof raw.place === 'object' ? raw.place : null;
  const parts: string[] = typeof raw.locationName === 'string'
    ? raw.locationName.split(',').map((s: string) => s.trim()).filter(Boolean)
    : [];
  return {
    place: placeObj?.name ?? (typeof v.place === 'string' ? v.place : null),
    city: placeObj?.city ?? v.city ?? parts[0] ?? null,
    country: placeObj?.country ?? v.country ?? (parts.length > 1 ? parts[parts.length - 1] : null),
    // Renamed categories show their new name (e.g. Landmarks).
    category: displayCategory(v.category ?? raw.categories?.[0]?.name ?? null),
  };
}

export function apiVideoToSample(v: VideoAsset): SampleVideo {
  const colors = ['#FF6B9D', '#FF4500', '#7C3AED', '#0EA5E9', '#F59E0B', '#10B981', '#EF4444', '#6366F1'];
  const name = v.owner?.displayName ?? 'Unknown';
  const username = v.owner?.username ?? name.toLowerCase().replace(/\s+/g, '');
  return {
    id: String(v.id),
    uri: v.publicUrl ?? '',
    thumbnailUrl: v.thumbnailUrl ?? undefined,
    creatorId: v.owner?.id,
    creator: {
      name,
      username,
      initial: name.charAt(0).toUpperCase(),
      color: colors[v.id % colors.length] ?? '#7C3AED',
      avatarUrl: v.owner?.avatarUrl ?? undefined,
    },
    description: v.description ?? v.title ?? '',
    hashtags: [],
    music: '',
    likes: v.likes ?? 0,
    comments: (v as any).commentCount ?? 0,
    shares: 0,
    createdAt: v.createdAt,
    ...backendMeta(v),
  };
}

/**
 * The Experiences the app works with: published videos from the backend
 * (newest first), plus the sample videos in development builds. Shared by
 * the viewer and the Trending / Nearby / Global pages.
 */
export function useFeedVideos() {
  // The first 50 show at once; the whole feed (every page) follows and
  // replaces them. Newest first in both, so the first 50 stay in place.
  // Tried up to 4 times: the server can be slow to wake up, and one failed
  // request used to leave the viewer black until the app was restarted.
  const query = useQuery<VideoAsset[]>({
    queryKey: ['feed', 50],
    queryFn: () => mobileApi.getFeed(1, 50),
    retry: 3,
  });
  const allQuery = useQuery<VideoAsset[]>({
    queryKey: ['feed', 'all'],
    queryFn: () => mobileApi.getFeedAll(),
    enabled: query.data !== undefined,
    retry: 1,
  });
  const data = allQuery.data ?? query.data;
  const videos: SampleVideo[] = useMemo(() => [
    ...(data ?? []).filter((v) => !!v.publicUrl).map(apiVideoToSample),
    ...(__DEV__ ? SAMPLE_VIDEOS : []),
  ], [data]);
  return {
    videos,
    loaded: data !== undefined,
    isLoading: query.isLoading,
    // No Experiences could be loaded after every try.
    failed: data === undefined && query.isError,
    retry: () => { query.refetch(); },
  };
}
