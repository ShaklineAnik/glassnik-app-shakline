// Playback and engagement analytics for the Glassnik analytics collector.
//
// Events follow the collector's contract (schema_version 1, POST /api/events).
// Analytics is off unless EXPO_PUBLIC_ANALYTICS_URL is set.
// Privacy: only opaque random ids are sent. No names, emails, device ids,
// location or comment text ever leave the device.

import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { VideoPlayer } from 'expo-video';

const BASE_URL = (process.env.EXPO_PUBLIC_ANALYTICS_URL ?? '').trim().replace(/\/+$/, '');
export const analyticsEnabled = BASE_URL.length > 0;

const BATCH_SIZE = 20;
const FLUSH_INTERVAL_MS = 8000;
const MAX_BATCH = 200;
const MAX_QUEUE = 1000;
const RETRY_DELAYS_MS = [1000, 2000, 4000];
const PROGRESS_EVERY_S = 10;
const VIEWER_KEY = 'glassnik.analyticsViewerId';
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

type AnalyticsEvent = Record<string, unknown>;
export type EngagementAction = 'like' | 'unlike' | 'share' | 'comment';

function randomId(prefix: string): string {
  const c = (globalThis as any).crypto;
  if (c && typeof c.randomUUID === 'function') return prefix + c.randomUUID();
  const rand = () => Math.random().toString(36).slice(2, 10);
  return `${prefix}${Date.now().toString(36)}-${rand()}${rand()}`;
}

function platform(): 'android' | 'ios' | 'web' | 'unknown' {
  const os = Platform.OS;
  return os === 'android' || os === 'ios' || os === 'web' ? os : 'unknown';
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function safeId(id: string): string | null {
  return ID_PATTERN.test(id) ? id : null;
}

// ---- queue -----------------------------------------------------------------

const sessionId = randomId('sess-');
let viewerId: string | null = null;
let sequence = 0;
let queue: AnalyticsEvent[] = [];
let sending = false;
let timer: ReturnType<typeof setInterval> | null = null;

if (analyticsEnabled) {
  AsyncStorage.getItem(VIEWER_KEY)
    .then(async (stored) => {
      if (stored && ID_PATTERN.test(stored)) {
        viewerId = stored;
      } else {
        viewerId = randomId('viewer-');
        await AsyncStorage.setItem(VIEWER_KEY, viewerId);
      }
    })
    .catch(() => {
      viewerId = viewerId ?? randomId('viewer-');
    });
}

export function track(eventType: string, fields: AnalyticsEvent = {}): void {
  if (!analyticsEnabled) return;
  queue.push({
    event_id: randomId('evt-'),
    event_type: eventType,
    session_id: sessionId,
    device_platform: platform(),
    sequence: sequence++,
    occurred_at: new Date().toISOString(),
    ...fields,
  });
  if (queue.length > MAX_QUEUE) queue = queue.slice(queue.length - MAX_QUEUE);
  if (!timer) timer = setInterval(() => { void flush(); }, FLUSH_INTERVAL_MS);
  if (queue.length >= BATCH_SIZE) void flush();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function flush(): Promise<void> {
  if (!analyticsEnabled || sending || queue.length === 0) return;
  sending = true;
  try {
    while (queue.length > 0) {
      const batch = queue.slice(0, MAX_BATCH).map((e) =>
        viewerId && !e.viewer_id ? { ...e, viewer_id: viewerId } : e,
      );
      const result = await sendBatch(batch);
      if (result === 'retry-later') break;
      // 'done' (accepted) or 'drop' (payload rejected): remove from the queue.
      queue = queue.slice(batch.length);
    }
  } finally {
    sending = false;
  }
}

async function sendBatch(batch: AnalyticsEvent[]): Promise<'done' | 'drop' | 'retry-later'> {
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const res = await fetch(`${BASE_URL}/api/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ events: batch }),
        keepalive: Platform.OS === 'web',
      } as RequestInit);
      if (res.ok) return 'done';
      if (res.status !== 429 && res.status < 500) {
        const body = await res.text().catch(() => '');
        console.warn(`[analytics] batch rejected (${res.status}): ${body.slice(0, 300)}`);
        return 'drop';
      }
    } catch {
      // network error: retry below
    }
    if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
  }
  return 'retry-later';
}

// ---- app background --------------------------------------------------------

type BackgroundListener = (background: boolean) => void;
const backgroundListeners = new Set<BackgroundListener>();
let lastAppState = AppState.currentState;

if (analyticsEnabled) {
  AppState.addEventListener('change', (next) => {
    const wasActive = lastAppState === 'active';
    lastAppState = next;
    if (wasActive && next !== 'active') {
      backgroundListeners.forEach((fn) => fn(true));
      void flush();
    } else if (!wasActive && next === 'active') {
      backgroundListeners.forEach((fn) => fn(false));
    }
  });
}

// ---- engagement ------------------------------------------------------------

// experience id -> the view currently playing it (id + video length)
const currentViews = new Map<string, { viewId: string; duration: number }>();

export function trackEngagement(experienceId: string, action: EngagementAction): void {
  const expId = safeId(String(experienceId));
  if (!expId) return;
  const engagement: Record<string, unknown> = { action };
  // Comment text never leaves the device; only the fact that there was text.
  if (action === 'comment') {
    engagement.has_text = true;
    engagement.value = 1;
  }
  const view = currentViews.get(expId);
  track('experience_engagement', {
    experience_id: expId,
    view_id: view?.viewId ?? randomId('view-'),
    ...(view && view.duration > 0 ? { video_duration_seconds: round(view.duration) } : {}),
    engagement,
  });
}

// ---- playback tracking hook ------------------------------------------------

interface ViewState {
  viewId: string;
  requestedAt: number;
  started: boolean;
  ended: boolean;
  watch: number;
  lastPos: number;
  duration: number;
  stalls: number;
  buffering: number;
  wasLoading: boolean;
  lastProgressAt: number;
  pausedByUser: boolean;
  pausedByBackground: boolean;
}

function newView(): ViewState {
  return {
    viewId: randomId('view-'),
    requestedAt: Date.now(),
    started: false,
    ended: false,
    watch: 0,
    lastPos: 0,
    duration: 0,
    stalls: 0,
    buffering: 0,
    wasLoading: false,
    lastProgressAt: 0,
    pausedByUser: false,
    pausedByBackground: false,
  };
}

/**
 * Tracks one feed item's playback: started, progress (~10 s), paused,
 * resumed, completed (each loop), replayed, skipped and error.
 * Watch time counts only media seconds actually played (no seeks, no pauses).
 */
export function useExperienceTracking(opts: {
  player: VideoPlayer;
  experienceId: string;
  isActive: boolean;
  paused: boolean;
}): void {
  const { player, isActive, paused } = opts;
  const expId = safeId(String(opts.experienceId));
  const viewRef = useRef<ViewState | null>(null);
  const enabled = analyticsEnabled && expId !== null;

  function playback(v: ViewState, extra: AnalyticsEvent = {}): AnalyticsEvent {
    const pos = Math.min(v.lastPos, v.duration || v.lastPos);
    return {
      experience_id: expId,
      view_id: v.viewId,
      video_duration_seconds: round(v.duration),
      watch_duration_seconds: round(Math.min(v.watch, v.duration || v.watch)),
      position_seconds: round(pos),
      progress_percent: v.duration > 0 ? round(Math.min(100, (pos / v.duration) * 100)) : 0,
      stall_count: v.stalls,
      buffering_seconds: round(v.buffering),
      ...extra,
    };
  }

  // Start a view when the item becomes active; skip it when it stops being active.
  useEffect(() => {
    if (!enabled || !isActive || !expId) return;
    const v = newView();
    viewRef.current = v;
    currentViews.set(expId, { viewId: v.viewId, duration: 0 });
    return () => {
      if (v.started && !v.ended) {
        track('experience_skipped', playback(v, { reason: 'viewer_switched_experience' }));
      }
      if (currentViews.get(expId)?.viewId === v.viewId) currentViews.delete(expId);
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isActive, expId, player]);

  // Sample the player once a second while active.
  useEffect(() => {
    if (!enabled || !isActive || !expId) return;
    const id = setInterval(() => {
      const v = viewRef.current;
      if (!v) return;
      let cur = 0;
      let dur = 0;
      let playing = false;
      let status = '';
      try {
        cur = player.currentTime ?? 0;
        dur = player.duration ?? 0;
        playing = !!player.playing;
        status = String(player.status ?? '');
      } catch {
        return;
      }
      if (dur > 0) {
        v.duration = dur;
        const cv = currentViews.get(expId);
        if (cv && cv.viewId === v.viewId) cv.duration = dur;
      }

      if (!v.started) {
        if (playing && cur > 0 && v.duration > 0) {
          v.started = true;
          v.lastPos = cur;
          v.watch = 0;
          v.lastProgressAt = Date.now();
          track('experience_started', playback(v, {
            time_to_first_play_ms: Math.min(600000, Date.now() - v.requestedAt),
          }));
        }
        return;
      }

      // Stalls: playback wanted but the player is loading.
      const loading = status === 'loading' && !v.pausedByUser && !v.pausedByBackground;
      if (loading) {
        if (!v.wasLoading) v.stalls = Math.min(1000, v.stalls + 1);
        v.buffering += 1;
      }
      v.wasLoading = loading;

      if (playing) {
        const delta = cur - v.lastPos;
        if (delta > 0 && delta <= 2.5) {
          v.watch += delta;
        } else if (delta < 0 && v.duration > 0 && v.lastPos >= v.duration * 0.8 && cur <= v.duration * 0.2) {
          // The feed loops the video: close this view as completed, start a new one.
          v.watch += Math.max(0, v.duration - v.lastPos);
          v.lastPos = v.duration;
          v.ended = true;
          track('experience_completed', playback(v, { reason: 'loop', progress_percent: 100 }));
          const next = newView();
          next.started = true;
          next.duration = v.duration;
          next.lastPos = cur;
          next.watch = cur;
          next.lastProgressAt = Date.now();
          viewRef.current = next;
          currentViews.set(expId, { viewId: next.viewId, duration: next.duration });
          track('experience_replayed', playback(next, { replay_of_view_id: v.viewId, reason: 'loop' }));
          track('experience_started', playback(next));
          return;
        }
        // Any other jump is a seek: do not count it, just move the reference.
        v.lastPos = cur;
      }

      if (playing && Date.now() - v.lastProgressAt >= PROGRESS_EVERY_S * 1000) {
        v.lastProgressAt = Date.now();
        track('experience_progress', playback(v));
      }
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isActive, expId, player]);

  // User pause / resume (tap on the video).
  useEffect(() => {
    const v = viewRef.current;
    if (!enabled || !isActive || !v || !v.started || v.ended) return;
    if (paused && !v.pausedByUser) {
      v.pausedByUser = true;
      track('experience_paused', playback(v, { reason: 'user' }));
    } else if (!paused && v.pausedByUser) {
      v.pausedByUser = false;
      track('experience_resumed', playback(v));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isActive, paused]);

  // App goes to background / comes back.
  useEffect(() => {
    if (!enabled || !isActive) return;
    const fn: BackgroundListener = (background) => {
      const v = viewRef.current;
      if (!v || !v.started || v.ended || v.pausedByUser) return;
      if (background && !v.pausedByBackground) {
        v.pausedByBackground = true;
        track('experience_paused', playback(v, { reason: 'background' }));
      } else if (!background && v.pausedByBackground) {
        v.pausedByBackground = false;
        track('experience_resumed', playback(v));
      }
    };
    backgroundListeners.add(fn);
    return () => { backgroundListeners.delete(fn); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isActive]);

  // Player errors. The message is not sent (it can contain media URLs).
  useEffect(() => {
    if (!enabled || !isActive) return;
    const sub = player.addListener('statusChange', (e: any) => {
      if (e?.status !== 'error') return;
      const v = viewRef.current;
      if (!v) return;
      track('experience_error', playback(v, { error: { type: 'playback_error', fatal: true } }));
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isActive, player]);
}
