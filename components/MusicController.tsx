import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
  /** Music on or off (from useMusicPreference). */
  enabled: boolean;
  /** The video currently active in the feed (id for pause state, category for track choice). */
  video: { id?: string; category?: string | null; city?: string | null; place?: string | null } | null;
}

/**
 * Background music for the feed. On by default and starts with the first
 * Experience; the music icon in the video's right-hand column switches it
 * off and on (useMusicPreference). Pauses when the viewer pauses the video
 * and when the viewer leaves the feed.
 */
export function MusicController({ video, enabled }: Props) {
  return <FeedMusic video={video} enabled={enabled} />;
}

/**
 * The viewer's music choice: on by default, remembered across sessions.
 * The music icon sits in the right-hand column of each video (Steve's
 * 10 Dec mock-up); this hook is the single source of truth.
 */
export function useMusicPreference(): [boolean, () => void] {
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((v) => { if (v === 'false') setEnabled(false); })
      .catch(() => {});
  }, []);
  const toggle = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      AsyncStorage.setItem(STORAGE_KEY, String(next)).catch(() => {});
      return next;
    });
  }, []);
  return [enabled, toggle];
}

function FeedMusic({ video, enabled }: Props) {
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

  // Draws nothing: the toggle is in each video's right-hand column.
  return null;
}

/** White outline double note; crossed out when music is off. */
export function MusicIcon({ on, size = 28 }: { on: boolean; size?: number }) {
  const stroke = {
    stroke: '#fff',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M9 18 V5.5 L20 3.5 V16" {...stroke} />
      <Circle cx={6.5} cy={18} r={2.5} {...stroke} />
      <Circle cx={17.5} cy={16} r={2.5} {...stroke} />
      {!on && <Path d="M3 3 L21 21" {...stroke} />}
    </Svg>
  );
}

