import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  ViewToken,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { FeedVideoItem } from '@/components/FeedVideoItem';
import { CommentsSheet } from '@/components/CommentsSheet';
import { FirstTimeViewerPopup } from '@/components/FirstTimeViewerPopup';
import { MusicController } from '@/components/MusicController';
import { SAMPLE_VIDEOS, type SampleVideo } from '@/constants/sampleVideos';
import { mobileApi } from '@/lib/api';
import { useMute } from '@/context/MuteContext';
import { useAuth } from '@/context/AuthContext';
import type { VideoAsset } from '@/types';
import {
  FEED_CATEGORIES,
  GLASSNIK_TURQUOISE,
  matchesFeedFilter,
  openFeed,
  readFeedFilter,
} from '@/lib/feedFilter';


const FIRST_TIME_INTRO_KEY = 'glassnik:seenForYouIntro';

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
    category: v.category ?? raw.categories?.[0]?.name ?? null,
  };
}

function apiVideoToSample(v: VideoAsset): SampleVideo {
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
    ...backendMeta(v),
  };
}

export default function FeedScreen() {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const router = useRouter();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [commentsVideoId, setCommentsVideoId] = useState<string | null>(null);
  const { isMuted, toggleMute } = useMute();
  // RN 0.88 types FlatList / ScrollView as function components, so the
  // refs are typed loosely; they still expose scrollToIndex / scrollTo.
  const listRef = useRef<any>(null);

  // The same full-screen viewer shows the main feed or one selection:
  // a category, place, location or videographer (route params).
  const params = useLocalSearchParams<{ filter?: string; value?: string; label?: string; t?: string }>();
  const filter = useMemo(
    () => readFeedFilter(params),
    [params.filter, params.value, params.label],
  );

  // Pause the active video while the viewer is on another screen (Explore, Profile, ...).
  const [feedFocused, setFeedFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFeedFocused(true);
      return () => setFeedFocused(false);
    }, [])
  );

  // First-time-viewer explainer — shown once, ever, per device. Explains
  // that Place/Destination/Category under each video are tap targets, not
  // just labels. Checked on mount; dismissing (X or "Got it!") persists
  // the flag so it never shows again.
  const [showIntro, setShowIntro] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(FIRST_TIME_INTRO_KEY)
      .then((v) => {
        if (!v) setShowIntro(true);
      })
      .catch(() => {});
  }, []);

  function dismissIntro() {
    setShowIntro(false);
    AsyncStorage.setItem(FIRST_TIME_INTRO_KEY, 'true').catch(() => {});
  }

  // One list for the main feed and every filter, so a filtered feed holds
  // every matching Experience the app has loaded.
  const { data: apiVideos } = useQuery<VideoAsset[]>({
    queryKey: ['feed', 50],
    queryFn: () => mobileApi.getFeed(1, 50),
    retry: false,
  });

  // Merge: real API videos first, then sample/demo videos
  const feedVideos: SampleVideo[] = useMemo(() => [
    ...(apiVideos ?? [])
      .filter((v) => !!v.publicUrl)
      .map(apiVideoToSample),
    ...(__DEV__ ? SAMPLE_VIDEOS : []),
  ], [apiVideos]);

  const allVideos: SampleVideo[] = useMemo(
    () => (filter ? feedVideos.filter((v) => matchesFeedFilter(v, filter)) : feedVideos),
    [feedVideos, filter],
  );

  // A new selection starts at its first Experience.
  useEffect(() => {
    setCurrentIndex(0);
    try { listRef.current?.scrollToOffset({ offset: 0, animated: false }); } catch {}
  }, [params.filter, params.value, params.t]);

  // Continuous playback: when an Experience ends, move to the next one in
  // the same feed (after the last one, back to the first). Returns false
  // when there is nothing else to play, so the video replays instead.
  const indexRef = useRef(0);
  indexRef.current = currentIndex;
  const countRef = useRef(0);
  countRef.current = allVideos.length;
  const handleEnded = useCallback(() => {
    const count = countRef.current;
    if (count <= 1) return false;
    const next = (indexRef.current + 1) % count;
    try {
      listRef.current?.scrollToIndex({ index: next, animated: true });
    } catch {
      return false;
    }
    setCurrentIndex(next);
    return true;
  }, []);

  // Selected category pill scrolls into view.
  const pillScrollRef = useRef<any>(null);

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const first = viewableItems.find((t) => t.isViewable);
      if (first?.index != null) setCurrentIndex(first.index);
    }
  );

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 });

  const renderItem = useCallback(
    ({ item, index }: { item: SampleVideo; index: number }) => (
      <FeedVideoItem
        video={item}
        isActive={feedFocused && index === currentIndex}
        onCommentPress={(videoId) => setCommentsVideoId(videoId)}
        onEnded={handleEnded}
      />
    ),
    [currentIndex, feedFocused, handleEnded]
  );

  const getItemLayout = useCallback(
    (_: any, index: number) => ({ length: height, offset: height * index, index }),
    [height]
  );

  const topInset = Platform.OS === 'web' ? 0 : insets.top;

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* ── Video feed ── */}
      <FlatList
        ref={listRef}
        data={allVideos}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        getItemLayout={getItemLayout}
        snapToInterval={height}
        snapToAlignment="start"
        decelerationRate="fast"
        pagingEnabled={Platform.OS !== 'web'}
        showsVerticalScrollIndicator={false}
        onViewableItemsChanged={onViewableItemsChanged.current}
        viewabilityConfig={viewabilityConfig.current}
        removeClippedSubviews={false}
        maxToRenderPerBatch={3}
        windowSize={5}
        initialNumToRender={2}
      />

      {/* ── Top overlay: creator handle + icons ── */}
      <View style={[styles.topBar, { paddingTop: topInset + (Platform.OS === 'web' ? 8 : 12), pointerEvents: 'box-none' }]}>
        <View style={[styles.topLeft, { pointerEvents: 'box-none' }]}>
          {allVideos[currentIndex]?.creator?.username &&
           allVideos[currentIndex]?.creatorId !== user?.id ? (
            <Pressable
              disabled={allVideos[currentIndex]?.creatorId == null || allVideos[currentIndex]?.id?.startsWith('sv-')}
              onPress={() => {
                const v = allVideos[currentIndex];
                if (v?.creatorId == null) return;
                // Other Experiences by this videographer, in the same viewer.
                openFeed(router, { type: 'videographer', value: String(v.creatorId), label: `@${v.creator.username}` });
              }}
              hitSlop={8}
            ><Text style={styles.creatorHandle}>
              @{allVideos[currentIndex].creator.username}
            </Text></Pressable>
          ) : null}
        </View>

        {/* Right icons: Explore, Profile (→ Settings → Delete Account), Mute */}
        <View style={styles.topRight}>
          <Pressable
            onPress={() => router.push('/(tabs)/explore' as any)}
            hitSlop={8}
            accessibilityLabel="Explore"
          >
            <Feather name="compass" size={22} color="#fff" />
          </Pressable>
          <Pressable
            onPress={() => router.push('/(tabs)/notifications' as any)}
            hitSlop={8}
            accessibilityLabel="Notifications"
          >
            <Feather name="bell" size={22} color="#fff" />
          </Pressable>
          <Pressable
            onPress={() => router.push('/(tabs)/profile' as any)}
            hitSlop={8}
            accessibilityLabel="Profile"
          >
            <Feather name="user" size={22} color="#fff" />
          </Pressable>
          <Pressable onPress={toggleMute} hitSlop={8} accessibilityLabel="Mute">
            <Feather name={isMuted ? 'volume-x' : 'volume-2'} size={22} color="#fff" />
          </Pressable>
        </View>

        {/* Selection pills: every category (selected one turquoise), or the
            selected place / location / videographer. */}
        {filter ? (
          filter.type === 'category' ? (
            <ScrollView
              ref={pillScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.pillRow}
              contentContainerStyle={styles.pillRowContent}
            >
              {FEED_CATEGORIES.map((cat) => {
                const selected = cat.toLowerCase() === filter.value.toLowerCase();
                return (
                  <Pressable
                    key={cat}
                    onLayout={(e) => {
                      if (selected) {
                        const x = Math.max(0, e.nativeEvent.layout.x - 16);
                        setTimeout(() => pillScrollRef.current?.scrollTo({ x, animated: false }), 0);
                      }
                    }}
                    onPress={() => openFeed(router, { type: 'category', value: cat, label: cat })}
                    style={[styles.pill, selected && styles.pillSelected]}
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.pillText, selected && styles.pillTextSelected]}>{cat}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.singlePillRow}>
              <View style={[styles.pill, styles.pillSelected]}>
                <Text style={[styles.pillText, styles.pillTextSelected]}>{filter.label}</Text>
              </View>
            </View>
          )
        ) : null}
      </View>

      {filter && allVideos.length === 0 && apiVideos ? (
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyText}>No Experiences for {filter.label} yet.</Text>
        </View>
      ) : null}

      <MusicController video={allVideos[currentIndex] ?? null} />

      {/* ── First-time-viewer explainer popup ── */}
      {showIntro && <FirstTimeViewerPopup onDismiss={dismissIntro} />}

      {/* ── Comments Sheet ── */}
      <CommentsSheet
        videoId={commentsVideoId}
        onClose={() => setCommentsVideoId(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    zIndex: 10, flexWrap: 'wrap',
  },
  topLeft: {
    flexGrow: 1,
    alignItems: 'flex-start',
  },
  creatorHandle: {
    color: '#fff',
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  tabSwitcher: {
    flexDirection: 'row',
    gap: 20,
    alignItems: 'center', width: '100%', justifyContent: 'center', marginTop: 10,
  },
  tabText: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  tabTextActive: {
    color: '#fff',
    fontSize: 17,
    fontFamily: 'Inter_700Bold',
  },
  tabUnderline: {
    height: 2.5,
    backgroundColor: '#fff',
    borderRadius: 2,
    marginTop: 3,
    alignSelf: 'center',
    width: '80%',
  },
  pillRow: {
    width: '100%',
    marginTop: 10,
    flexGrow: 0,
  },
  pillRowContent: {
    flexDirection: 'row',
    gap: 8,
    paddingRight: 16,
  },
  singlePillRow: {
    width: '100%',
    flexDirection: 'row',
    marginTop: 10,
  },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  pillSelected: {
    backgroundColor: GLASSNIK_TURQUOISE,
    borderColor: GLASSNIK_TURQUOISE,
  },
  pillText: {
    color: '#fff',
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
  },
  pillTextSelected: {
    color: '#000',
  },
  emptyWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  emptyText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
    textAlign: 'center',
  },
  topRight: {
    flexGrow: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 14,
  },
});