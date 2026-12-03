import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useColors } from '@/hooks/useColors';
import { AI_TERMINAL_STATUSES, AiJob, aiEditApi, isAiEditEnabled } from '@/lib/aiEditApi';

type Stage = 'idle' | 'sending' | 'working' | 'result' | 'error';

const POLL_MS = 3000;
const MAX_WAIT_MS = 20 * 60 * 1000;
const REVIEW_NOTE = 'Reviewed by the creator in the mobile app';

// Creators may confirm blurred faces and number plates. Screens, documents and
// other flags stay moderator-only; the AI service gates the same rule by role.
const CREATOR_CLEARABLE = ['face', 'license_plate'];

const CATEGORY_LABELS: Record<string, string> = {
  face: 'Face',
  license_plate: 'Number plate',
  private_screen: 'Screen',
  document: 'Document',
  other: 'Other',
};

const STATUS_LABELS: Record<string, string> = {
  queued: 'Waiting in the queue...',
  analyzing: 'Finding the best moments...',
  validating: 'Checking the edit plan...',
  processing: 'Rendering your edit...',
  privacy_check: 'Blurring faces and number plates...',
  retry_scheduled: 'Trying again...',
};

function fmt(sec?: number): string {
  if (sec == null || !isFinite(sec)) return '--';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

type PreviewSource = { uri: string; headers?: Record<string, string> };

function EditedPreview({ jobId }: { jobId: string }) {
  // The edited clip is behind the Glassnik login: native sends the header,
  // web plays a blob fetched with it.
  const [source, setSource] = useState<PreviewSource | null>(null);
  useEffect(() => {
    let alive = true;
    let blobUrl: string | null = null;
    aiEditApi
      .previewSource(jobId)
      .then((s) => {
        if (s.uri.startsWith('blob:')) blobUrl = s.uri;
        if (alive) setSource(s);
        else if (blobUrl) URL.revokeObjectURL(blobUrl);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [jobId]);
  if (!source) return <View style={styles.preview} />;
  return <EditedPlayer source={source} />;
}

function EditedPlayer({ source }: { source: PreviewSource }) {
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
  });
  return <VideoView player={player} style={styles.preview} nativeControls contentFit="contain" />;
}

type Props = {
  fileUri: string;
  fileName: string;
  onUseEdited: (uri: string, name: string, size: number) => void;
  onBusyChange?: (busy: boolean) => void;
};

export default function AiEditPanel({ fileUri, fileName, onUseEdited, onBusyChange }: Props) {
  const colors = useColors();
  const [stage, setStage] = useState<Stage>('idle');
  const [job, setJob] = useState<AiJob | null>(null);
  const [error, setError] = useState('');
  const [acting, setActing] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedRef = useRef(0);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      stopPolling();
    };
  }, []);

  // A different clip resets the panel.
  useEffect(() => {
    reset();
  }, [fileUri]);

  useEffect(() => {
    // Hide the main Upload button until the creator picks edited or original.
    onBusyChange?.(stage !== 'idle' || acting);
  }, [stage, acting]);

  function stopPolling() {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function reset() {
    stopPolling();
    setStage('idle');
    setJob(null);
    setError('');
  }

  function poll(jobId: string) {
    stopPolling();
    timerRef.current = setTimeout(async () => {
      try {
        const next = await aiEditApi.getJob(jobId);
        if (!aliveRef.current) return;
        setJob(next);
        if (AI_TERMINAL_STATUSES.includes(next.status)) {
          setStage('result');
          return;
        }
        if (Date.now() - startedRef.current > MAX_WAIT_MS) {
          setError('The AI editor is taking too long. Please try again later.');
          setStage('error');
          return;
        }
        poll(jobId);
      } catch (e: any) {
        if (!aliveRef.current) return;
        setError(e?.message ?? 'Could not reach the AI editor.');
        setStage('error');
      }
    }, POLL_MS);
  }

  async function start() {
    setError('');
    setJob(null);
    setStage('sending');
    try {
      const created = await aiEditApi.createJob(fileUri, fileName);
      if (!aliveRef.current) return;
      setJob(created);
      startedRef.current = Date.now();
      if (AI_TERMINAL_STATUSES.includes(created.status)) {
        setStage('result');
        return;
      }
      setStage('working');
      poll(created.job_id);
    } catch (e: any) {
      if (!aliveRef.current) return;
      setError(e?.message ?? 'Could not send the video to the AI editor.');
      setStage('error');
    }
  }

  function resume() {
    if (job && !AI_TERMINAL_STATUSES.includes(job.status)) {
      setError('');
      startedRef.current = Date.now();
      setStage('working');
      poll(job.job_id);
    } else {
      start();
    }
  }

  async function retryJob() {
    if (!job) return;
    setActing(true);
    setError('');
    try {
      await aiEditApi.retry(job.job_id);
      startedRef.current = Date.now();
      setStage('working');
      poll(job.job_id);
    } catch (e: any) {
      setError(e?.message ?? 'Retry failed.');
    } finally {
      if (aliveRef.current) setActing(false);
    }
  }

  async function resolveFlag(index: number) {
    if (!job) return;
    setActing(true);
    setError('');
    try {
      await aiEditApi.resolveFlag(job.job_id, index, REVIEW_NOTE);
      const next = await aiEditApi.getJob(job.job_id);
      if (aliveRef.current) setJob(next);
    } catch (e: any) {
      setError(e?.message ?? 'Could not update the privacy check.');
    } finally {
      if (aliveRef.current) setActing(false);
    }
  }

  async function useEdited() {
    if (!job) return;
    setActing(true);
    setError('');
    try {
      if (job.status !== 'submitted_to_moderation') {
        await aiEditApi.submitModeration(job.job_id);
      }
      const file = await aiEditApi.downloadEdited(job.job_id);
      onUseEdited(file.uri, `ai_edit_${job.job_id}.mp4`, file.size);
    } catch (e: any) {
      setError(e?.message ?? 'Could not use the edited video.');
    } finally {
      if (aliveRef.current) setActing(false);
    }
  }

  function btn(label: string, onPress: () => void, filled = false, disabled = false) {
    return (
      <Pressable
        onPress={onPress}
        disabled={disabled}
        style={({ pressed }) => [
          styles.btn,
          {
            borderColor: colors.primary,
            backgroundColor: filled ? colors.primary : 'transparent',
            opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
          },
        ]}
      >
        <Text style={[styles.btnText, { color: filled ? '#fff' : colors.primary }]}>{label}</Text>
      </Pressable>
    );
  }

  if (!isAiEditEnabled()) return null;

  const card = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];

  if (stage === 'idle') {
    return (
      <View style={card}>
        <Pressable
          onPress={start}
          style={({ pressed }) => [styles.mainBtn, { borderColor: colors.primary, opacity: pressed ? 0.8 : 1 }]}
        >
          <Feather name="zap" size={16} color={colors.primary} />
          <Text style={[styles.mainBtnText, { color: colors.primary }]}>Edit with AI</Text>
        </Pressable>
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          Optional. AI trims your clip and blurs faces and number plates. You review the result before uploading.
        </Text>
      </View>
    );
  }

  if (stage === 'sending' || stage === 'working') {
    const label =
      stage === 'sending'
        ? 'Sending video to the AI editor...'
        : STATUS_LABELS[job?.status ?? ''] ?? 'Working...';
    return (
      <View style={card}>
        <View style={styles.row}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.title, { color: colors.foreground }]}>{label}</Text>
        </View>
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {job?.estimated_processing_seconds
            ? `Usually takes about ${fmt(job.estimated_processing_seconds)}. Keep the app open.`
            : 'Keep the app open.'}
        </Text>
      </View>
    );
  }

  if (stage === 'error' || !job) {
    return (
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: '#ef4444' }]}>
        <View style={styles.row}>
          <Feather name="alert-circle" size={16} color="#ef4444" />
          <Text style={[styles.body, styles.flex, { color: colors.foreground }]}>
            {error || 'Something went wrong.'}
          </Text>
        </View>
        <View style={styles.actions}>
          {btn('Try again', resume, true)}
          {btn('Keep original', reset)}
        </View>
      </View>
    );
  }

  const failed = job.status === 'failed';
  const unresolved = (job.privacy_flags ?? [])
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => !f.resolved);
  const canUse =
    !failed &&
    unresolved.length === 0 &&
    (job.can_submit_to_moderation || job.status === 'submitted_to_moderation');
  const lastError = job.error_history?.[job.error_history.length - 1]?.message;

  return (
    <View style={card}>
      <View style={styles.row}>
        <Feather name={failed ? 'alert-circle' : 'zap'} size={16} color={failed ? '#ef4444' : colors.primary} />
        <Text style={[styles.title, { color: colors.foreground }]}>
          {failed
            ? 'AI edit failed'
            : unresolved.length > 0
            ? 'Check privacy before continuing'
            : 'AI edit ready'}
        </Text>
      </View>

      {failed ? (
        <Text style={[styles.body, { color: colors.foreground }]}>
          {lastError ?? 'The AI editor could not finish this clip.'}
        </Text>
      ) : (
        <>
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            Length: {fmt(job.source_info?.duration)} {'->'} {fmt(job.output_info?.duration)}
          </Text>
          {!!job.summary && (
            <Text style={[styles.body, { color: colors.foreground }]}>{job.summary}</Text>
          )}
          {(job.warnings ?? []).slice(0, 3).map((w, i) => (
            <Text key={i} style={[styles.hint, { color: colors.mutedForeground }]}>
              - {w}
            </Text>
          ))}
          <EditedPreview jobId={job.job_id} />
        </>
      )}

      {!failed && unresolved.length > 0 && (
        <View style={styles.flags}>
          <Text style={[styles.body, { color: colors.foreground }]}>
            The AI found {unresolved.length} moment(s) that may show private details.{' '}
            {unresolved.some(({ f }) => CREATOR_CLEARABLE.includes(f.category))
              ? 'Watch the preview, then confirm the ones you have checked.'
              : 'A Glassnik moderator needs to review them before you can use the edited video.'}
          </Text>
          {unresolved.map(({ f, i }) => (
            <View key={i} style={[styles.flag, { borderColor: colors.border }]}>
              <Text style={[styles.flagTitle, { color: colors.foreground }]}>
                {fmt(f.start_seconds)}-{fmt(f.end_seconds)} | {CATEGORY_LABELS[f.category] ?? f.category} ({f.severity})
              </Text>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>{f.description}</Text>
              {CREATOR_CLEARABLE.includes(f.category) ? (
                btn('I have checked this', () => resolveFlag(i), false, acting)
              ) : (
                <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                  A Glassnik moderator needs to review this one. You can keep your original video instead.
                </Text>
              )}
            </View>
          ))}
        </View>
      )}

      {!!error && <Text style={[styles.hint, { color: '#ef4444' }]}>{error}</Text>}

      <View style={styles.actions}>
        {failed
          ? btn('Try again', retryJob, true, acting)
          : btn(acting ? 'Preparing...' : 'Use edited video', useEdited, true, acting || !canUse)}
        {btn('Keep original', reset, false, acting)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, borderWidth: 1, padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
  title: { flex: 1, fontSize: 14, fontFamily: 'Inter_600SemiBold' },
  body: { fontSize: 13, fontFamily: 'Inter_400Regular', lineHeight: 18 },
  hint: { fontSize: 12, fontFamily: 'Inter_400Regular', lineHeight: 17 },
  mainBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainBtnText: { fontSize: 15, fontFamily: 'Inter_600SemiBold' },
  preview: { width: '100%', height: 220, borderRadius: 10, backgroundColor: '#000' },
  flags: { gap: 8 },
  flag: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 6 },
  flagTitle: { fontSize: 12, fontFamily: 'Inter_600SemiBold' },
  actions: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  btn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8, borderWidth: 1 },
  btnText: { fontSize: 13, fontFamily: 'Inter_600SemiBold' },
});