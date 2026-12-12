import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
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
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { FeedVideoItem } from '@/components/FeedVideoItem';
import { CommentsSheet } from '@/components/CommentsSheet';
import { FirstTimeViewerPopup } from '@/components/FirstTimeViewerPopup';
import { MusicController, useMusicPreference } from '@/components/MusicController';
import type { SampleVideo } from '@/constants/sampleVideos';
import { useFeedVideos } from '@/lib/feedVideos';
import { InfoMenu } from '@/components/InfoMenu';
import { FLOATING_NAV_SPACE } from '@/components/FloatingNav';
import { useOverlays } from '@/context/OverlayContext';
import { useAuth } from '@/context/AuthContext';
import { videoApi } from '@/lib/api';
import {
  FEED_CATEGORIES,
  type FeedFilter,
  GLASSNIK_TURQUOISE,
  matchesFeedFilter,
  openFeed,
  readFeedFilter,
  takePendingFeed,
} from '@/lib/feedFilter';


const FIRST_TIME_INTRO_KEY = 'glassnik:seenForYouIntro';

export default function FeedScreen() {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const router = useRouter();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [commentsVideoId, setCommentsVideoId] = useState<string | null>(null);
  // RN 0.88 types FlatList / ScrollView as function components, so the
  // refs are typed loosely; they still expose scrollToIndex / scrollTo.
  const listRef = useRef<any>(null);

  // The same full-screen viewer shows the main feed or one selection:
  // a category, place, location or videographer (route params).
  const params = useLocalSearchParams<{ filter?: string; value?: string; label?: string; start?: string; from?: string; t?: string }>();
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

  // One list for the main feed and every filter (shared with Trending,
  // Nearby and Global), so a filtered feed holds every matching Experience.
  const {
    videos: feedVideos,
    loaded: feedLoaded,
    failed: feedFailed,
    retry: retryFeed,
  } = useFeedVideos();

  const allVideos: SampleVideo[] = useMemo(
    () => (filter ? feedVideos.filter((v) => matchesFeedFilter(v, filter)) : feedVideos),
    [feedVideos, filter],
  );

  // A new selection starts at its first Experience, or at the one that was
  // tapped (start param) once the list has it.
  const appliedRef = useRef<string | null>(null);
  // Back inside the viewer: each selection opened from the viewer itself
  // (place, location, category, clear) remembers the one before it, so the
  // phone's Back button steps back through them. A selection opened from
  // another page starts a fresh list, and Back then returns to that page.
  const backStackRef = useRef<{ filter: FeedFilter | null; start: string }[]>([]);
  const shownRef = useRef<{ filter: FeedFilter | null; start: string } | null>(null);
  const stackedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const key = `${params.filter ?? ''}|${params.value ?? ''}|${params.start ?? ''}|${params.t ?? ''}`;
    if (appliedRef.current === key) return;
    if (stackedKeyRef.current !== key) {
      stackedKeyRef.current = key;
      if (params.from === 'viewer') {
        if (shownRef.current) backStackRef.current.push(shownRef.current);
      } else if (params.from !== 'back') {
        backStackRef.current = [];
      }
    }
    const start = typeof params.start === 'string' ? params.start : '';
    let target = 0;
    if (start) {
      const i = allVideos.findIndex((v) => v.id === start);
      if (i < 0) {
        if (!feedLoaded) return; // wait for the list
      } else {
        target = i;
      }
    }
    appliedRef.current = key;
    setCurrentIndex(target);
    setTimeout(() => {
      try { listRef.current?.scrollToOffset({ offset: target * height, animated: false }); } catch {}
    }, 0);
  }, [params.filter, params.value, params.start, params.t, allVideos, feedLoaded, height]);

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

  // Immersive mode (change 4): a tap on the video hides every overlay.
  const { overlaysHidden, showOverlays } = useOverlays();
  // Leaving the viewer brings the overlays back for next time.
  useFocusEffect(useCallback(() => () => showOverlays(), [showOverlays]));

  // Information menu: closes when the Experience changes or overlays hide.
  const [infoOpen, setInfoOpen] = useState(false);
  useEffect(() => { if (overlaysHidden) setInfoOpen(false); }, [overlaysHidden]);
  const currentVideo = allVideos[currentIndex] ?? null;

  // A view is counted once per Experience per app session, after it has
  // been on screen for 3 seconds (Steve 12 Dec: views were always 0).
  const viewedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const id = currentVideo?.id;
    if (!id || !feedFocused || viewedRef.current.has(id) || !/^\d+$/.test(id)) return;
    const timer = setTimeout(() => {
      viewedRef.current.add(id);
      videoApi.recordView(id).catch(() => {});
    }, 3000);
    return () => clearTimeout(timer);
  }, [currentVideo?.id, feedFocused]);
  useEffect(() => { setInfoOpen(false); }, [currentVideo?.id]);

  // What is on screen now, for the Back list above.
  useEffect(() => {
    shownRef.current = { filter, start: currentVideo?.id ?? '' };
  }, [filter, currentVideo?.id]);

  // Phone Back: return to the previous selection while there is one;
  // otherwise the normal Back (previous page) runs.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        const prev = backStackRef.current.pop();
        if (!prev) return false;
        openFeed(router, prev.filter, prev.start || undefined, 'back');
        return true;
      });
      return () => sub.remove();
    }, [router])
  );

  // A selection asked for on a page above the tabs (another videographer's
  // profile) opens once the viewer is shown again.
  useFocusEffect(
    useCallback(() => {
      const p = takePendingFeed();
      if (p) openFeed(router, p.filter, p.startId, p.source);
    }, [router])
  );

  // The x next to the selection returns to the main feed.
  const clearFilter = useCallback(() => {
    openFeed(router, null, undefined, 'viewer');
  }, [router]);

  // Music on/off; the icon is in each video's right-hand column.
  const [musicOn, toggleMusic] = useMusicPreference();
  const toggleInfo = useCallback(() => setInfoOpen((o) => !o), []);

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
        musicOn={musicOn}
        onMusicToggle={toggleMusic}
        onInfoPress={index === currentIndex ? toggleInfo : undefined}
        infoOpen={index === currentIndex && infoOpen}
      />
    ),
    [currentIndex, feedFocused, handleEnded, musicOn, toggleMusic, toggleInfo, infoOpen]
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

      {/* Tap anywhere outside the information menu to close it. */}
      {infoOpen ? (
        <Pressable
          style={[StyleSheet.absoluteFill, { zIndex: 9 }]}
          onPress={() => setInfoOpen(false)}
          accessibilityLabel="Close information menu"
        />
      ) : null}

      {/* Information menu: opens above the place name from the (i) icon next
          to it (Steve 10 Dec); place, location and category stay visible. */}
      {!overlaysHidden && infoOpen && currentVideo ? (
        <View
          style={[styles.infoMenuWrap, { bottom: insets.bottom + FLOATING_NAV_SPACE + 64 }]}
        >
            <InfoMenu
              creatorHandle={currentVideo.creator?.username ? `@${currentVideo.creator.username}` : null}
              onRecordedByPress={
                currentVideo.creatorId != null
                  ? () => {
                      setInfoOpen(false);
                      // Steve 11 Dec: the videographer's profile page with a
                      // grid of their Experiences (own videos: own Profile).
                      if (user?.id != null && String(user.id) === String(currentVideo.creatorId)) {
                        router.navigate('/(tabs)/profile' as any);
                      } else {
                        router.push(`/user/${currentVideo.creatorId}` as any);
                      }
                    }
                  : null
              }
            />
        </View>
      ) : null}

      {/* ── Top overlay: selection pills, directly below the status bar ── */}
      {!overlaysHidden ? (
      <View style={[styles.topBar, { paddingTop: topInset + 4, pointerEvents: 'box-none' }]}>
        {/* The Explore, Notifications, Profile and mute icons were removed
            (V2 change 5.2): the floating bar handles navigation, and
            Experiences play without their original sound. */}

        {/* Selection pills: every category (selected one turquoise), or the
            selected place / location / videographer. */}
        {filter ? (
          filter.type === 'category' ? (
            <View style={styles.categoryBar}>
            {/* The x stays fixed at the left; the category pills scroll. */}
            <Pressable
              onPress={clearFilter}
              style={[styles.pill, styles.clearPill]}
              hitSlop={6}
              accessibilityLabel="Clear selection"
            >
              <Feather name="x" size={13} color="#fff" />
            </Pressable>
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
                    onPress={() => openFeed(router, { type: 'category', value: cat, label: cat }, undefined, 'viewer')}
                    style={[styles.pill, selected && styles.pillSelected]}
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.pillText, selected && styles.pillTextSelected]}>{cat}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            </View>
          ) : (
            <View style={styles.singlePillRow}>
              <Pressable
                onPress={clearFilter}
                hitSlop={6}
                style={[styles.pill, styles.pillSelected, styles.pillWithClear]}
                accessibilityLabel={`Clear ${filter.label}`}
              >
                <Text style={[styles.pillText, styles.pillTextSelected]}>{filter.label}</Text>
                <Feather name="x" size={12} color="#000" />
              </Pressable>
            </View>
          )
        ) : null}
      </View>
      ) : null}

      {filter && allVideos.length === 0 && feedLoaded ? (
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyText}>No Experiences for {filter.label} yet.</Text>
        </View>
      ) : null}

      {/* Main feed still loading, or it could not be loaded: a spinner or a
          message with Try again, instead of a black screen. */}
      {!filter && allVideos.length === 0 ? (
        <View style={styles.emptyWrap}>
          {feedFailed ? (
            <>
              <Text style={styles.emptyText}>Couldn't load Experiences.</Text>
              <Pressable
                onPress={retryFeed}
                style={({ pressed }) => [styles.retryButton, { opacity: pressed ? 0.7 : 1 }]}
                accessibilityRole="button"
              >
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </>
          ) : feedLoaded ? (
            <Text style={styles.emptyText}>No Experiences yet.</Text>
          ) : (
            <ActivityIndicator color="rgba(255,255,255,0.7)" />
          )}
        </View>
      ) : null}

      <MusicController video={allVideos[currentIndex] ?? null} enabled={musicOn} />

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
  infoBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
    marginTop: -6,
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
  infoMenuWrap: {
    position: 'absolute',
    left: 16,
    zIndex: 11,
  },
  // Category row: fixed x on the left, scrolling pills beside it.
  categoryBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pillRow: {
    flex: 1,
    flexGrow: 1,
  },
  pillRowContent: {
    flexDirection: 'row',
    gap: 8,
    paddingRight: 16,
  },
  singlePillRow: {
    width: '100%',
    flexDirection: 'row',
  },
  // Selected place / location / videographer pill with its x.
  pillWithClear: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  // Round x before the category pills.
  clearPill: {
    paddingHorizontal: 6,
    justifyContent: 'center',
  },
  // Slightly smaller pills (Steve 10 Dec).
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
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
    fontSize: 11.5,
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
  retryButton: {
    marginTop: 14,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
  },
  retryText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  topRight: {
    flexGrow: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 14,
  },
});