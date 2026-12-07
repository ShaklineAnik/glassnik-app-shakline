import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useFocusEffect } from 'expo-router';
import { engineKeyFor, pickFor } from '@/lib/music/engineAdapter';
import { useVideoPaused } from '@/lib/music/pauseStore';

// Remembers the viewer's choice. Music is ON unless they switched it off
// (V2 change 5.7). A new key, so the old development "off" default is not
// carried over.
const STORAGE_KEY = '@glassnik/musicOn';
const VOLUME = 0.4;

interface Props {
  /** Immersive mode: hide the icon; the music keeps playing. */
  hidden?: boolean;
  /** The video currently active in the feed (id for pause state, category for track choice). */
  video: { id?: string; category?: string | null; city?: string | null; place?: string | null } | null;
}

/**
 * Background music for the feed. On by default and starts with the first
 * Experience; the white music icon at the top right switches it off and on,
 * and the choice is remembered. Pauses when the viewer pauses the video and
 * when the viewer leaves the feed.
 */
export function MusicController({ video, hidden }: Props) {
  return <FeedMusic video={video} hidden={hidden} />;
}

function FeedMusic({ video, hidden }: Props) {
  const insets = useSafeAreaInsets();
  const [enabled, setEnabled] = useState(true);
  // True only while the feed screen is the one on screen.
  const [feedFocused, setFeedFocused] = useState(true);

  useFocusEffect(
    useCallback(() => {
      setFeedFocused(true);
      return () => setFeedFocused(false);
    }, [])
  );

  const playerRef = useRef<any>(null);
  const subRef = useRef<any>(null);
  const videoRef = useRef(video);
  videoRef.current = video;
  const historyRef = useRef<string[]>([]);
  const wantedKeyRef = useRef<string | null>(null);
  const playingKeyRef = useRef<string | null>(null);
  const enabledRef = useRef(false);
  const pausedRef = useRef(false);
  const playForRef = useRef<(key: string) => void>(() => {});

  const key = video ? engineKeyFor(video) : null;
  const videoPaused = useVideoPaused(video?.id);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((v) => { if (v === 'false') setEnabled(false); })
      .catch(() => {});
  }, []);

  const playFor = useCallback(async (ctxKey: string) => {
    try {
      const v = videoRef.current;
      if (!v) return;
      const pick = await pickFor(v, historyRef.current);
      if (!pick) return;
      const track = { id: pick.trackId, uri: pick.uri };
      historyRef.current = [...historyRef.current, track.id].slice(-15);
      playingKeyRef.current = ctxKey;

      if (!playerRef.current) {
        try {
          await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' } as any);
        } catch {}
        const p: any = createAudioPlayer({ uri: track.uri });
        subRef.current = p.addListener('playbackStatusUpdate', (s: any) => {
          if (s?.didJustFinish && enabledRef.current && !pausedRef.current && wantedKeyRef.current) {
            playForRef.current(wantedKeyRef.current);
          }
        });
        playerRef.current = p;
      } else {
        playerRef.current.replace({ uri: track.uri });
      }
      playerRef.current.volume = VOLUME;
      // The viewer may have paused the video while the track was loading
      if (pausedRef.current || !enabledRef.current) {
        playerRef.current.pause();
      } else {
        playerRef.current.play();
      }
      if (__DEV__) console.log('[MUSIC] context=' + ctxKey + ' track=' + track.id);
    } catch (e) {
      if (__DEV__) console.log('[MUSIC] error', e);
    }
  }, []);
  playForRef.current = playFor;

  useEffect(() => {
    enabledRef.current = enabled;
    // Leaving the feed counts as paused, so a track that ends meanwhile does not start the next one.
    pausedRef.current = videoPaused || !feedFocused;
    wantedKeyRef.current = key;
    if (!enabled || !key || videoPaused || !feedFocused) {
      try { playerRef.current?.pause(); } catch {}
      return;
    }
    if (playerRef.current && playingKeyRef.current === key) {
      try { playerRef.current.play(); } catch {}
      return;
    }
    playFor(key);
  }, [enabled, key, videoPaused, feedFocused, playFor]);

  useEffect(() => {
    return () => {
      try { subRef.current?.remove?.(); } catch {}
      // Stop first, then release, so no track keeps playing after the
      // feed unmounts or the code reloads during development.
      const p = playerRef.current;
      try { p?.pause?.(); } catch {}
      try { (p?.remove ?? p?.release)?.call(p); } catch {}
      playerRef.current = null;
      playingKeyRef.current = null;
    };
  }, []);

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    AsyncStorage.setItem(STORAGE_KEY, String(next)).catch(() => {});
  }

  const top = (Platform.OS === 'web' ? 0 : insets.top) + 10;
  if (hidden) return null;
  return (
    <Pressable
      onPress={toggle}
      hitSlop={10}
      accessibilityRole="switch"
      accessibilityState={{ checked: enabled }}
      accessibilityLabel={enabled ? 'Turn background music off' : 'Turn background music on'}
      style={[styles.btn, { top }]}
    >
      <MusicIcon on={enabled} />
    </Pressable>
  );
}

/** White outline double note; crossed out when music is off. */
function MusicIcon({ on }: { on: boolean }) {
  const stroke = {
    stroke: '#fff',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={28} height={28} viewBox="0 0 24 24">
      <Path d="M9 18 V5.5 L20 3.5 V16" {...stroke} />
      <Circle cx={6.5} cy={18} r={2.5} {...stroke} />
      <Circle cx={17.5} cy={16} r={2.5} {...stroke} />
      {!on && <Path d="M3 3 L21 21" {...stroke} />}
    </Svg>
  );
}

const styles = StyleSheet.create({
  btn: {
    position: 'absolute',
    right: 12,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
});