import { appAlert } from '@/lib/appAlert';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

const useNativeDriver = Platform.OS !== 'web';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import type { SampleVideo } from '@/constants/sampleVideos';
import { userApi, videoApi } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useMute } from '@/context/MuteContext';
import { reportPaused } from '@/lib/music/pauseStore';
import { trackEngagement, useExperienceTracking } from '@/lib/analytics';
import { locationFilterFor, openFeed, placeNameOf } from '@/lib/feedFilter';
import { FLOATING_NAV_SPACE } from '@/components/FloatingNav';
import { useOverlays } from '@/context/OverlayContext';
import { MusicIcon } from '@/components/MusicController';
import { InfoIcon } from '@/components/InfoMenu';
import { shareExperience } from '@/lib/shareExperience';

interface Props {
  video: SampleVideo;
  isActive: boolean;
  onCommentPress?: (videoId: string) => void;
  /**
   * Called when this Experience finishes. Returns true when the feed moved
   * on to the next one; otherwise this video starts again.
   */
  onEnded?: () => boolean;
  /** Music toggle shown at the top of the right-hand column. */
  musicOn?: boolean;
  onMusicToggle?: () => void;
  /** Information icon next to the place name (opens the information menu). */
  onInfoPress?: () => void;
  infoOpen?: boolean;
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function FeedVideoItem({ video, isActive, onCommentPress, onEnded, musicOn = true, onMusicToggle, onInfoPress, infoOpen = false }: Props) {
  const { isMuted } = useMute();
  const { width, height } = useWindowDimensions();
  // The app draws behind the Android navigation bar, so keep the bottom
  // controls above it.
  const insets = useSafeAreaInsets();
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(video.likes);
  const [paused, setPaused] = useState(false);
  // Overlays are shown or hidden for the whole viewer (immersive mode).
  const { overlaysHidden, toggleOverlays } = useOverlays();
  const controlsVisible = !overlaysHidden;
  const singleTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (singleTapTimer.current) clearTimeout(singleTapTimer.current); }, []);
  const [progress, setProgress] = useState(0);
  const [following, setFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportSending, setReportSending] = useState(false);
  const [blockSending, setBlockSending] = useState(false);
  const lastTap = useRef(0);
  const { user } = useAuth();
  const isOwnVideo = user?.id != null && video.creatorId != null && video.creatorId === user.id;
  const canBlock = video.creatorId != null && !video.id.startsWith('sv-') && !isOwnVideo;
  const router = useRouter();
  const queryClient = useQueryClient();

  const heartScale = useRef(new Animated.Value(0)).current;
  const heartOpacity = useRef(new Animated.Value(0)).current;

  // Tell the (dev-only) background music when the viewer pauses this video.
  useEffect(() => {
    reportPaused(video.id, paused);
  }, [video.id, paused]);
  useEffect(() => {
    return () => reportPaused(video.id, false);
  }, [video.id]);

  const player = useVideoPlayer(video.uri, useCallback((p: import('expo-video').VideoPlayer) => {
    // No looping: when the video ends the feed moves on (onEnded).
    p.loop = false;
    // Up to five feed items are mounted at once, each with its own player.
    // With the default buffer each player could preload a large part of its
    // video, which ran the Android app out of memory (OutOfMemoryError).
    p.bufferOptions = {
      preferredForwardBufferDuration: 10,
      maxBufferBytes: 16 * 1024 * 1024,
    };
  }, []));

  useExperienceTracking({ player, experienceId: video.id, isActive, paused });

  // Log playback errors in development only. The signed video URL is never
  // logged, because it grants access to the file.
  useEffect(() => {
    if (!__DEV__) return;
    const sub = player.addListener('statusChange', (e: any) => {
      if (e.status === 'error') console.warn('Video playback error:', e.error?.message);
    });
    return () => sub.remove();
  }, [player]);

  // Continuous playback: at the end, ask the feed for the next Experience;
  // if there is none, start this one again.
  const activeRef = useRef(isActive);
  activeRef.current = isActive;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  useEffect(() => {
    const sub = player.addListener('playToEnd', () => {
      if (!activeRef.current) return;
      const moved = onEndedRef.current?.() ?? false;
      if (!moved) {
        try {
          player.currentTime = 0;
          player.play();
        } catch {}
      }
    });
    return () => sub.remove();
  }, [player]);

  useEffect(() => {
    try {
      // Experiences play without their original sound (V2 change 5.6);
      // the category music plays instead.
      player.muted = true;
      if (isActive && !paused) {
        // Coming back to an Experience that already ended: start it again.
        if (player.duration > 0 && player.currentTime >= player.duration - 0.3) {
          player.currentTime = 0;
        }
        player.play();
      } else {
        player.pause();
      }
    } catch {}
  }, [isActive, paused, player, isMuted]);

  useEffect(() => {
    if (!isActive) { setProgress(0); return; }
    const id = setInterval(() => {
      try {
        const d = player.duration;
        const t = player.currentTime;
        if (d > 0) setProgress(t / d);
      } catch {}
    }, 500);
    return () => clearInterval(id);
  }, [isActive, player]);

  function triggerHeartAnim() {
    heartScale.setValue(0);
    heartOpacity.setValue(1);
    Animated.sequence([
      Animated.spring(heartScale, { toValue: 1.2, useNativeDriver, friction: 4 }),
      Animated.timing(heartScale, { toValue: 1, duration: 100, useNativeDriver }),
      Animated.delay(400),
      Animated.timing(heartOpacity, { toValue: 0, duration: 400, useNativeDriver }),
    ]).start();
  }

  function handleLike() {
    if (!user) {
      appAlert(
        'Sign in required',
        'You need to be signed in to like videos.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign In', onPress: () => router.push('/auth/login') },
        ]
      );
      return;
    }
    const wasLiked = liked;
    if (!wasLiked) {
      triggerHeartAnim();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    setLiked(!wasLiked);
    setLikeCount((c) => c + (wasLiked ? -1 : 1));

    const apiCall = wasLiked
      ? videoApi.unlikeVideo(video.id)
      : videoApi.likeVideo(video.id);
    apiCall.then(
      () => trackEngagement(video.id, wasLiked ? 'unlike' : 'like'),
      () => {
        setLiked(wasLiked);
        setLikeCount((c) => c + (wasLiked ? 1 : -1));
      },
    );
  }

  // One tap: hide or show the overlays (V2 change 4); playback goes on.
  // Two quick taps: like. The single tap waits briefly so a double tap
  // does not also flip the overlays.
  function handleTap() {
    const now = Date.now();
    if (now - lastTap.current < 280) {
      if (singleTapTimer.current) {
        clearTimeout(singleTapTimer.current);
        singleTapTimer.current = null;
      }
      if (!liked) handleLike();
      else triggerHeartAnim();
      lastTap.current = 0;
      return;
    }
    lastTap.current = now;
    singleTapTimer.current = setTimeout(() => {
      singleTapTimer.current = null;
      toggleOverlays();
    }, 280);
  }

  async function handleShare() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      const result = await shareExperience({
        id: video.id,
        title: video.place,
        description: video.description,
        creatorUsername: video.creator.username,
      });
      if (result.shared) trackEngagement(video.id, 'share');
    } catch {}
  }

  function handleReport() {
    setReportOpen(true);
  }

  async function submitReport(reason: string) {
    if (reportSending) return;
    const isRealVideo = video.creatorId != null && !video.id.startsWith('sv-');
    if (!isRealVideo) {
      setReportOpen(false);
      appAlert('Sample video', 'This is a sample video, so there is nothing to report.');
      return;
    }
    setReportSending(true);
    try {
      await videoApi.reportVideo(video.id, reason);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setReportOpen(false);
      appAlert('Thanks', 'Your report has been sent to our team.');
    } catch (err: any) {
      appAlert('Could not send report', err?.message ?? 'Please try again.');
    } finally {
      setReportSending(false);
    }
  }

  function handleBlock() {
    if (!user) {
      setReportOpen(false);
      appAlert(
        'Sign in required',
        'You need to be signed in to block a user.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign In', onPress: () => router.push('/auth/login') },
        ],
      );
      return;
    }
    if (!canBlock || video.creatorId == null || blockSending) return;
    const creatorId = video.creatorId;
    setReportOpen(false);
    appAlert(
      `Block @${video.creator.username}?`,
      'You will no longer see their videos.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: async () => {
            setBlockSending(true);
            try {
              await userApi.blockUser(creatorId);
              queryClient.invalidateQueries({ queryKey: ['feed'] }).catch(() => {});
              appAlert('User blocked', 'You will no longer see their videos.');
            } catch (err: any) {
              appAlert('Could not block user', err?.message ?? 'Please try again.');
            } finally {
              setBlockSending(false);
            }
          },
        },
      ],
    );
  }

  async function handleFollow() {
    if (!user) {
      appAlert(
        'Sign in required',
        'You need to be signed in to follow videographers.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign In', onPress: () => router.push('/auth/login') },
        ]
      );
      return;
    }
    if (!video.creatorId || followLoading) return;
    setFollowLoading(true);
    const wasFollowing = following;
    setFollowing(!wasFollowing);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      if (wasFollowing) {
        await userApi.unfollow(video.creatorId);
      } else {
        await userApi.follow(video.creatorId);
      }
      queryClient.invalidateQueries({ queryKey: ['profile-stats', user.id] });
    } catch {
      setFollowing(wasFollowing);
    } finally {
      setFollowLoading(false);
    }
  }

  // Category tap → the same viewer showing only that category.
  function handleCategoryPress() {
    if (!video.category) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    openFeed(router, { type: 'category', value: video.category, label: video.category }, undefined, 'viewer');
  }

  // Location tap → the same viewer showing only that location (city,
  // else country).
  const locationFilter = locationFilterFor(video);
  function handleLocationPress() {
    if (!locationFilter) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    openFeed(router, locationFilter, undefined, 'viewer');
  }

  // The place / tour / transport line is the linked place's name, else the
  // title the videographer entered on upload.
  const placeName = placeNameOf(video);
  const locationText = [video.city, video.country].filter(Boolean).join(', ') || null;
  function handlePlacePress() {
    if (!placeName) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    // Place tap → the same viewer showing every Experience at this place
    // (matched on the linked place name or the title), like category and
    // location (Steve 11 Dec).
    openFeed(router, { type: 'place', value: placeName, label: placeName }, undefined, 'viewer');
  }

  const ITEM_HEIGHT = height;

    return (
      <View style={[styles.container, { width, height: ITEM_HEIGHT }]}>
      {/* The thumbnail (or placeholder) stays mounted all the time and the
          video is layered on top only while active. Swapping the video view
          for an image in the same slot crashed release builds on Android
          (Fabric addViewAt: "The specified child already has a parent"). */}
      {video.thumbnailUrl ? (
        <Image
          source={{ uri: video.thumbnailUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.videoPlaceholder]} />
      )}
      <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
        {isActive ? (
          <VideoView
            player={player}
            // On the web the player is a <video> element, which keeps its own
            // size with only top/left/right/bottom set; width/height 100% makes
            // it fill the screen there too.
            style={[StyleSheet.absoluteFill, styles.videoFill]}
            contentFit="cover"
            nativeControls={false}
            surfaceType="textureView"
          />
        ) : null}
      </View>

      <Pressable style={StyleSheet.absoluteFill} onPress={handleTap} />

      {paused && isActive && (
        <View style={[styles.pauseOverlay, { pointerEvents: 'none' }]}>
          <View style={styles.pauseIcon}>
            <Feather name="pause" size={44} color="rgba(255,255,255,0.85)" />
          </View>
        </View>
      )}

      <Animated.View
        style={[styles.heartOverlay, { opacity: heartOpacity, transform: [{ scale: heartScale }], pointerEvents: 'none' }]}
      >
        <Ionicons name="heart" size={90} color="#FE2C55" />
      </Animated.View>

      {controlsVisible && (
        <>
          {/* Soft fade behind the text so it stays readable on bright video. */}
          <LinearGradient
            colors={['transparent', 'rgba(0,0,0,0.55)']}
            style={[styles.bottomFade, { height: 260 + insets.bottom, pointerEvents: 'none' }]}
          />

          {/* Right-side interaction controls (V2 change 5.5 / 8.6). */}
          <View
            style={[styles.sideActions, { bottom: insets.bottom + FLOATING_NAV_SPACE + 68, pointerEvents: 'box-none' }]}
          >
            {/* Music on/off, directly above the heart (Steve 10 Dec). */}
            {onMusicToggle ? (
              <Pressable
                style={styles.sideItem}
                onPress={onMusicToggle}
                hitSlop={6}
                accessibilityRole="switch"
                accessibilityState={{ checked: musicOn }}
                accessibilityLabel={musicOn ? 'Turn background music off' : 'Turn background music on'}
              >
                <MusicIcon on={musicOn} size={24} />
              </Pressable>
            ) : null}
            <Pressable style={styles.sideItem} onPress={handleLike} hitSlop={6} accessibilityLabel="Like">
              <Ionicons name={liked ? 'heart' : 'heart-outline'} size={26} color={liked ? '#FE2C55' : '#fff'} />
              <Text style={styles.sideCount}>{formatCount(likeCount)}</Text>
            </Pressable>
            <Pressable
              style={styles.sideItem}
              hitSlop={6}
              accessibilityLabel="Comments"
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onCommentPress?.(video.id);
              }}
            >
              <Ionicons name="chatbubble-outline" size={23} color="#fff" />
              <Text style={styles.sideCount}>{formatCount(video.comments)}</Text>
            </Pressable>
            <Pressable style={styles.sideItem} onPress={handleShare} hitSlop={6} accessibilityLabel="Share">
              <Feather name="share-2" size={22} color="#fff" />
              <Text style={styles.sideCount}>{formatCount(video.shares)}</Text>
            </Pressable>
            <Pressable style={styles.sideItem} onPress={handleReport} hitSlop={6} accessibilityLabel="Report">
              <Feather name="flag" size={21} color="#fff" />
            </Pressable>
          </View>

          {/* Place (bold, own line), location underneath, category on the
              right; all three open the matching filtered feed. The bottom
              padding keeps this above the floating navigation bar. */}
          <View style={[styles.bottomBox, { paddingBottom: 12 + insets.bottom + FLOATING_NAV_SPACE }]}>
            <View style={styles.metaRow}>
              <View style={styles.metaLeft}>
                {/* Place name with the information icon to its right. No extra
                    touch area below the name, and a taller one under the small
                    location line, so each tap reaches the line it is on. */}
                <View style={styles.placeRow}>
                  {placeName ? (
                    <Pressable
                      onPress={handlePlacePress}
                      hitSlop={{ top: 6, left: 6, right: 4, bottom: 0 }}
                      style={styles.placePress}
                      accessibilityLabel={`Experiences at ${placeName}`}
                    >
                      <Text style={styles.placeText}>{placeName}</Text>
                    </Pressable>
                  ) : null}
                  {onInfoPress ? (
                    <Pressable
                      onPress={onInfoPress}
                      hitSlop={8}
                      accessibilityLabel="Experience information"
                      accessibilityState={{ expanded: infoOpen }}
                    >
                      <InfoIcon size={18} />
                    </Pressable>
                  ) : null}
                </View>
                {locationText ? (
                  <Pressable
                    onPress={handleLocationPress}
                    disabled={!locationFilter}
                    hitSlop={{ top: 0, left: 6, right: 12, bottom: 8 }}
                    accessibilityLabel={`Experiences in ${locationText}`}
                  >
                    <View style={styles.locationRow}>
                      <Feather name="map-pin" size={10} color="rgba(255,255,255,0.9)" />
                      <Text style={styles.locationText}>{locationText}</Text>
                    </View>
                  </Pressable>
                ) : null}
              </View>
              {video.category ? (
                <Pressable style={styles.categoryPill} onPress={handleCategoryPress} hitSlop={4}>
                  <Text style={styles.categoryText}>{video.category.toUpperCase()}</Text>
                </Pressable>
              ) : null}
            </View>
            {/* Thin line under the metadata; it also shows playback progress. */}
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
            </View>
          </View>
        </>
      )}

      <Modal
        visible={reportOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setReportOpen(false)}
      >
        <View style={reportStyles.backdrop}>
          <View style={reportStyles.sheet}>
            <Text style={reportStyles.title}>Report video</Text>
            <Text style={reportStyles.subtitle}>Why are you reporting this video?</Text>
            {REPORT_REASONS.map((reason) => (
              <Pressable
                key={reason}
                style={reportStyles.option}
                onPress={() => submitReport(reason)}
                disabled={reportSending}
              >
                <Text style={reportStyles.optionText}>{reason}</Text>
              </Pressable>
            ))}
            {canBlock && (
              <Pressable style={reportStyles.option} onPress={handleBlock} disabled={blockSending}>
                <Text style={[reportStyles.optionText, { color: '#ef4444' }]}>
                  Block @{video.creator.username}
                </Text>
              </Pressable>
            )}
            <Pressable style={reportStyles.cancel} onPress={() => setReportOpen(false)}>
              <Text style={reportStyles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const REPORT_REASONS = [
  'Spam or misleading',
  'Nudity or sexual content',
  'Violence or dangerous acts',
  'Hate or harassment',
  'Something else',
];

const reportStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#14141c',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
    gap: 8,
  },
  title: { color: '#fff', fontSize: 18, fontFamily: 'Inter_700Bold' },
  subtitle: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    marginBottom: 6,
  },
  option: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  optionText: { color: '#fff', fontSize: 15, fontFamily: 'Inter_400Regular' },
  cancel: { paddingVertical: 14, alignItems: 'center' },
  cancelText: { color: 'rgba(255,255,255,0.7)', fontSize: 15, fontFamily: 'Inter_600SemiBold' },
});

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#000',
    overflow: 'hidden',
  },
  videoPlaceholder: {
    backgroundColor: '#111',
  },

  pauseOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  heartOverlay: {
    position: 'absolute',
    top: '35%',
    alignSelf: 'center',
  },

  progressTrack: {
    height: 1.5,
    backgroundColor: 'rgba(255,255,255,0.3)',
    borderRadius: 1,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#fff',
    minWidth: 2,
  },

  bottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  bottomBox: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 10,
  },
  sideActions: {
    position: 'absolute',
    right: 10,
    alignItems: 'center',
    gap: 12,
  },
  sideItem: {
    alignItems: 'center',
    gap: 2,
    minWidth: 44,
  },
  sideCount: {
    color: '#fff',
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  metaLeft: {
    flex: 1,
    gap: 0,
  },
  // Steve 10 Dec: place about 25-30% smaller and a little lighter.
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  placePress: {
    flexShrink: 1,
  },
  placeText: {
    color: '#fff',
    fontSize: 12.5,
    fontFamily: 'Inter_600SemiBold',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  // A little space between the place name and the location line, and
  // padding below it, so each line is easy to tap on its own (Kazi 11 Dec).
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 4,
    paddingTop: 3,
    paddingBottom: 6,
  },
  // About 20% smaller than before, with a small pin.
  locationText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 10.5,
    fontFamily: 'Inter_400Regular',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  creatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  creatorName: {
    color: '#fff',
    fontSize: 14,
    fontFamily: 'Inter_700Bold',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  followTextBtn: {
    borderWidth: 1,
    borderColor: '#fff',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  followTextBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderColor: 'rgba(255,255,255,0.5)',
  },
  followTextBtnLabel: {
    color: '#fff',
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  followingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
  },
  videoFill: {
    width: '100%',
    height: '100%',
  },
  metaPress: {
    flex: 1,
  },
  metaText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
  },
  // Compact pill, as in Steve's mockup.
  categoryPill: {
    backgroundColor: 'rgba(0,0,0,0.25)',
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.85)',
    flexShrink: 0,
    marginBottom: 2,
  },
  categoryText: {
    color: '#fff',
    fontSize: 8.5,
    fontFamily: 'Inter_700Bold',
    letterSpacing: 0.4,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    alignItems: 'center',
  },
  actionItem: {
    alignItems: 'center',
    gap: 3,
  },
  actionLabel: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 11,
    fontFamily: 'Inter_500Medium',
  },
});