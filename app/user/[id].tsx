import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { userApi, videoApi } from '@/lib/api';
import type { VideoItem } from '@/types';
import { openFeed } from '@/lib/feedFilter';

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatMemberSince(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

const normaliseStatus = (status?: string | null) => (status ?? '').toLowerCase().replace(/_/g, '');

/**
 * Another videographer's profile (Steve 11 Dec): the same layout as the
 * user's own Profile page, without Edit, Videos, Upload, the Settings icon
 * and the liked tab. Their Experiences show as a grid of thumbnails; a
 * thumbnail opens the full-screen viewer.
 */
export default function UserProfileScreen() {
  const { id: idParam } = useLocalSearchParams<{ id: string }>();
  const userId = parseInt(String(idParam ?? ''), 10);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data: profile, isLoading: profileLoading, error: profileError } = useQuery({
    queryKey: ['user-profile', userId],
    queryFn: () => userApi.getUser(userId),
    enabled: !isNaN(userId),
    staleTime: 30_000,
    retry: 1,
  });

  // Fresh numbers and grid each time the page is shown.
  useFocusEffect(
    useCallback(() => {
      if (!isNaN(userId)) {
        queryClient.invalidateQueries({ queryKey: ['user-profile', userId] });
        queryClient.invalidateQueries({ queryKey: ['user-videos-public', userId] });
      }
    }, [userId, queryClient])
  );

  const { data: rawVideos, isLoading: videosLoading } = useQuery({
    queryKey: ['user-videos-public', userId],
    queryFn: () => videoApi.getUserVideos(userId),
    enabled: !isNaN(userId),
    retry: 1,
  });

  const allVideos: VideoItem[] = Array.isArray(rawVideos)
    ? rawVideos
    : (rawVideos?.data ?? rawVideos?.videos ?? []);

  // Only approved, ready Experiences (the backend already sends only these
  // to other viewers; checked again here, the same as the own Profile grid).
  const videos = allVideos.filter((v) => {
    const status = normaliseStatus(v.status);
    const mod = String((v as any).moderationStatus ?? '').toUpperCase();
    return (status === 'published' || status === 'ready') && (mod === '' || mod === 'APPROVED');
  });

  // A thumbnail opens the full-screen viewer with this videographer's
  // Experiences, starting at the one tapped. Back returns to where the
  // viewer was before this page was opened. This page sits above the tabs,
  // so it is closed first; the viewer tab then opens like from Profile.
  function navigateToVideo(video: VideoItem) {
    if (router.canDismiss()) router.dismissAll();
    openFeed(
      router,
      { type: 'videographer', value: String(userId), label: `@${profile?.username ?? 'user'}` },
      String(video.id),
      'viewer',
    );
  }

  const topPad = Platform.OS === 'web' ? 8 : insets.top + 12;
  const CELL_SIZE = (width - 3) / 3;

  const backHeader = (
    <View style={[styles.coverHeader, { paddingTop: topPad }]}>
      <Pressable onPress={() => router.back()} hitSlop={8} accessibilityLabel="Back">
        <Feather name="arrow-left" size={22} color="#fff" />
      </Pressable>
      <View style={{ flex: 1 }} />
    </View>
  );

  if (isNaN(userId)) {
    return (
      <View style={styles.root}>
        {backHeader}
        <View style={styles.centered}>
          <Feather name="alert-circle" size={32} color="rgba(255,255,255,0.4)" />
          <Text style={styles.errorText}>Invalid user</Text>
        </View>
      </View>
    );
  }

  if (profileLoading) {
    return (
      <View style={styles.root}>
        {backHeader}
        <View style={styles.centered}>
          <ActivityIndicator color="rgba(255,255,255,0.5)" />
        </View>
      </View>
    );
  }

  if (profileError || !profile) {
    return (
      <View style={styles.root}>
        {backHeader}
        <View style={styles.centered}>
          <Feather name="user-x" size={36} color="rgba(255,255,255,0.2)" />
          <Text style={styles.errorText}>User not found</Text>
        </View>
      </View>
    );
  }

  const displayName = profile.displayName ?? profile.username ?? 'User';
  const username = profile.username ?? 'user';
  const totalViews = profile.likeCount != null ? formatCount(profile.likeCount) : '—';

  // Shown only when the backend sends them, as on the own Profile page.
  const bio: string | null = profile.bio ?? null;
  const location: string | null =
    profile.location ?? ([profile.city, profile.country].filter(Boolean).join(', ') || null);
  const memberSince = formatMemberSince(profile.createdAt);

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
        stickyHeaderIndices={[1]}
      >
        {/* ── Cover area (same as the own Profile page) ── */}
        <View style={[styles.cover, { paddingTop: topPad }]}>
          {/* Header row: back, username; no Settings icon */}
          <View style={styles.coverHeader}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              style={({ pressed }) => ({ width: 36, opacity: pressed ? 0.6 : 1 })}
              accessibilityLabel="Back"
            >
              <Feather name="arrow-left" size={22} color="#fff" />
            </Pressable>
            <Text style={styles.coverUsername}>@{username}</Text>
            <View style={{ width: 36 }} />
          </View>

          <View style={styles.avatarSection}>
            <Text style={styles.displayName}>{displayName}</Text>
            <Text style={styles.roleLabel}>Eye-POV Videographer</Text>

            {(location || memberSince) && (
              <View style={styles.metaRow}>
                {location ? (
                  <View style={styles.metaItem}>
                    <Feather name="map-pin" size={12} color="rgba(255,255,255,0.5)" />
                    <Text style={styles.metaText}>{location}</Text>
                  </View>
                ) : null}
                {memberSince ? (
                  <View style={styles.metaItem}>
                    <Feather name="calendar" size={12} color="rgba(255,255,255,0.5)" />
                    <Text style={styles.metaText}>Member since {memberSince}</Text>
                  </View>
                ) : null}
              </View>
            )}

            {bio ? <Text style={styles.bioText}>{bio}</Text> : null}

            <View style={styles.statsRow}>
              <View style={styles.statItem}>
                <Text style={styles.statNum}>{totalViews}</Text>
                <Text style={styles.statLabel}>Total Views</Text>
              </View>
            </View>

            {/* Edit, Videos and Upload are not shown on another
                videographer's profile. */}
            {videos.length > 0 ? (
              <View style={styles.capRow}>
                <View style={styles.capBadge}>
                  <Text style={styles.capBadgeText}>Videographer</Text>
                </View>
              </View>
            ) : null}
          </View>
        </View>

        {/* ── Grid tab (no liked tab here) ──
            Wrapped in a plain View, as on the own Profile page, so Android
            keeps the row layout in the sticky header. */}
        <View>
          <View style={styles.gridTabs}>
            <View style={[styles.gridTab, styles.gridTabActive]}>
              <Feather name="grid" size={20} color="#fff" />
            </View>
          </View>
        </View>

        {/* ── Experiences grid ── */}
        {videosLoading ? (
          <View style={styles.gridLoader}>
            <ActivityIndicator color="rgba(255,255,255,0.4)" />
          </View>
        ) : videos.length === 0 ? (
          <View style={styles.gridEmpty}>
            <Feather name="video-off" size={36} color="rgba(255,255,255,0.15)" />
            <Text style={styles.gridEmptyText}>No Experiences yet</Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {videos.map((video, idx) => {
              const colors = ['#FF6B9D', '#FF4500', '#7C3AED', '#0EA5E9', '#F59E0B', '#10B981', '#EF4444', '#6366F1'];
              const color = colors[video.id % colors.length] ?? '#7C3AED';
              const initial = (video.title ?? 'V').charAt(0).toUpperCase();
              return (
                <Pressable
                  key={video.id}
                  onPress={() => navigateToVideo(video)}
                  style={({ pressed }) => [
                    styles.gridCell,
                    { width: CELL_SIZE, height: CELL_SIZE * 1.5, opacity: pressed ? 0.8 : 1 },
                    idx % 3 !== 2 ? { marginRight: 1.5 } : {},
                  ]}
                  accessibilityLabel={video.title ?? 'Experience'}
                >
                  {(video as any).thumbnailUrl ? (
                    <Image
                      source={{ uri: (video as any).thumbnailUrl }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      transition={200}
                    />
                  ) : (
                    <>
                      <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.25 }]} />
                      <Text style={[styles.gridCellInitial, { color }]}>{initial}</Text>
                    </>
                  )}
                  <View style={styles.gridCellScrim} />
                  <View style={styles.gridCellLikes}>
                    <Feather name="eye" size={10} color="#fff" />
                    <Text style={styles.gridCellLikeText}>
                      {video.viewCount != null
                        ? video.viewCount >= 1_000
                          ? `${(video.viewCount / 1000).toFixed(0)}K`
                          : String(video.viewCount)
                        : '0'}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
            {videos.length % 3 !== 0 && (
              <View style={{ width: CELL_SIZE * (3 - (videos.length % 3)), height: CELL_SIZE * 1.5 }} />
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// Same values as the own Profile page (app/(tabs)/profile.tsx).
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  errorText: { color: 'rgba(255,255,255,0.4)', fontSize: 15, fontFamily: 'Inter_400Regular' },

  cover: { backgroundColor: '#000', paddingBottom: 8 },
  coverHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  coverUsername: { color: '#fff', fontSize: 16, fontFamily: 'Inter_700Bold' },

  avatarSection: { alignItems: 'center', paddingHorizontal: 20, gap: 10 },
  displayName: { color: '#fff', fontSize: 18, fontFamily: 'Inter_700Bold', marginTop: 8 },
  roleLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 12, fontFamily: 'Inter_500Medium', marginTop: 2 },

  metaRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12, marginTop: 4 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { color: 'rgba(255,255,255,0.5)', fontSize: 12, fontFamily: 'Inter_400Regular' },

  bioText: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    marginTop: 6,
    paddingHorizontal: 16,
    lineHeight: 18,
  },

  statsRow: { flexDirection: 'row', alignItems: 'center', gap: 0, marginTop: 8 },
  statItem: { alignItems: 'center', paddingHorizontal: 24, paddingVertical: 4 },
  statNum: { color: '#fff', fontSize: 18, fontFamily: 'Inter_700Bold' },
  statLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontFamily: 'Inter_400Regular' },

  capRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  capBadge: {
    backgroundColor: 'rgba(254,44,85,0.2)',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: 'rgba(254,44,85,0.5)',
  },
  capBadgeText: { color: '#FE2C55', fontSize: 11, fontFamily: 'Inter_600SemiBold' },

  gridTabs: {
    flexDirection: 'row',
    backgroundColor: '#000',
    borderTopColor: 'rgba(255,255,255,0.1)',
    borderTopWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
    borderBottomWidth: 1,
  },
  gridTab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  gridTabActive: { borderBottomColor: '#fff' },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 0, marginTop: 1.5 },
  gridCell: {
    backgroundColor: '#111',
    marginBottom: 1.5,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridCellInitial: { fontSize: 40, fontFamily: 'Inter_700Bold', opacity: 0.8 },
  gridCellScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.3)' },
  gridCellLikes: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  gridCellLikeText: { color: '#fff', fontSize: 11, fontFamily: 'Inter_600SemiBold' },

  gridLoader: { height: 180, alignItems: 'center', justifyContent: 'center' },
  gridEmpty: { height: 220, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 32 },
  gridEmptyText: { color: 'rgba(255,255,255,0.35)', fontSize: 15, fontFamily: 'Inter_500Medium', textAlign: 'center' },
});
