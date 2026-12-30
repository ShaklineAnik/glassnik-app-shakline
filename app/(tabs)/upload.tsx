import { appAlert } from '@/lib/appAlert';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  AppStateStatus,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import * as LegacyFS from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRouter } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/context/AuthContext';
import { mobileApi, userApi, videoApi } from '@/lib/api';
import { hasCapability } from '@/lib/capabilities';
import { categoryIdFor, useBackendCategories } from '@/lib/categories';
import { useUploadGuard } from '@/context/UploadGuardContext';
import AiEditPanel from '@/components/AiEditPanel';

// ─── Category list (matches Explore) — reordered to match the MVP spec ────────
const UPLOAD_CATEGORIES = [
  'Attractions',
  'City Walks',
  'Local Life',
  'Hidden Gems',
  'Peaceful Places',
  'Food & Markets',
  'Cafes',
  'Shopping',
  'Landmarks',
  'Museums & Galleries',
  'Parks & Gardens',
  'Beaches & Coastlines',
  'Nature & Scenery',
  'Trails & Hiking',
  'Adventure',
  'Rides & Transport',
  'Scenic Drives',
  'Tours and Cruises',
  'Sports',
  'Events & Festivals',
  'Music & Performance',
  'Sacred Places',
  'After Dark',
];

// ─── Component ────────────────────────────────────────────────────────────────

type UploadPhase = 'idle' | 'uploading' | 'processing' | 'done' | 'error';

export default function UploadScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: backendCategories } = useBackendCategories();
  const router = useRouter();

  // The floating bar is hidden on this page, so a back arrow returns to
  // where Upload was opened from (Profile). The blur guard below still asks
  // first while an upload is running.
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.navigate('/profile' as any);
  };

  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [pickedName, setPickedName] = useState<string>('');
  const [pickedSize, setPickedSize] = useState<number>(0);
  // "title" now holds the Place / Tour / Transport / Walk value (field relabeled per MVP spec)
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [confirmedGuidelines, setConfirmedGuidelines] = useState(false);
  const [phase, setPhase] = useState<UploadPhase>('idle');
  const [uploadProgress, setUploadProgress] = useState(0); // 0–1
  const [statusMsg, setStatusMsg] = useState('');
  const [aiEdited, setAiEdited] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  const navigation = useNavigation();
  const { setGuardActive, cancelUploadRef, intentionalLeaveRef } = useUploadGuard();

  const uploadTaskRef = useRef<LegacyFS.UploadTask | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Check for mobile.creator capability
  const { data: capabilities, isLoading: capsLoading } = useQuery({
    queryKey: ['my-capabilities'],
    queryFn: userApi.getMyCapabilities,
    enabled: !!user,
  });

  // Poll for previously uploaded videos still being processed (survives navigation)
  const { data: rawMyVideos } = useQuery({
    queryKey: ['my-videos', user?.id],
    queryFn: () => videoApi.getUserVideos(user!.id),
    enabled: !!user && !capsLoading,
    staleTime: 5_000,
    refetchInterval: (query) => {
      const data = (query.state as any).data;
      const all = Array.isArray(data) ? data : (data?.data ?? data?.videos ?? []);
      const hasProcessing = all.some(
        (v: any) =>
          v.status === 'pending' || v.status === 'inprogress' || v.status === 'pendingupload',
      );
      return hasProcessing ? 5000 : false;
    },
  });

  const allMyVideos: any[] = Array.isArray(rawMyVideos)
    ? rawMyVideos
    : ((rawMyVideos as any)?.data ?? (rawMyVideos as any)?.videos ?? []);

  // Videos from prior sessions that are still encoding (not the current active upload)
  const serverProcessingVideos = allMyVideos.filter(
    (v: any) =>
      v.status === 'pending' || v.status === 'inprogress' || v.status === 'pendingupload',
  );

  // Videos that failed Cloudflare encoding
  const serverErrorVideos = allMyVideos.filter((v: any) => v.status === 'error');

  const hasCreatorCap = hasCapability(capabilities, 'mobile.creator');

  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const isUploading = phase === 'uploading' || phase === 'processing';


  // ── Sync isUploading → context guard (consumed by tab bar buttons) ──────────
  useEffect(() => {
    setGuardActive(isUploading);
    return () => setGuardActive(false);
  }, [isUploading]);

  // ── Register cancel callback for the context guard ────────────────────────
  // Uses refs + stable setters so the effect never needs to re-run.
  useEffect(() => {
    cancelUploadRef.current = () => {
      if (uploadTaskRef.current) {
        try { uploadTaskRef.current.cancelAsync(); } catch {}
        uploadTaskRef.current = null;
      }
      clearPollTimer();
      setPhase('idle');
      setUploadProgress(0);
      setStatusMsg('');
    };
    return () => { cancelUploadRef.current = null; };
  }, []);

  /**
   * Ref-mirror of isUploading. The blur handler reads this to avoid the
   * React batching delay between setState and the next render.
   */
  const isUploadingRef = useRef(false);
  isUploadingRef.current = isUploading;

  // ── Blur guard (fallback for NativeTabs layout on iOS 26+) ───────────────
  // GuardedTabButton in _layout.tsx handles ClassicTabLayout; this catches any
  // navigation path that bypasses that (e.g. native iOS tab switcher, hardware
  // back button leading to a parent stack pop, etc.).
  useEffect(() => {
    const unsubscribe = navigation.addListener('blur', () => {
      // intentionalLeaveRef is set by GuardedTabButton when the user confirms
      // "Leave" in ClassicTabLayout — skip the dialog to avoid double-prompting.
      if (!isUploadingRef.current || intentionalLeaveRef.current) {
        intentionalLeaveRef.current = false;
        return;
      }

      // Navigate back to the upload tab so the user stays on it.
      const parentNav = navigation.getParent();
      parentNav?.navigate('upload' as never);

      appAlert(
        'Upload in progress',
        'Leaving will pause your upload. Resume next time you visit this screen.',
        [
          { text: 'Stay', style: 'cancel' },
          {
            text: 'Leave',
            style: 'destructive',
            onPress: () => {
              // Prevent the blur handler from re-triggering on the next navigation.
              intentionalLeaveRef.current = true;
              cancelUploadRef.current?.();
            },
          },
        ],
      );
    });

    return unsubscribe;
  }, [navigation]);

  async function pickVideo() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      appAlert('Permission required', 'Please allow access to your photo library.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      quality: 0.7,
      allowsEditing: false,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];

      // Copy to a stable file:// cache path immediately.
      // On iOS production builds, expo-image-picker can return ph:// or
      // ph-upload:// URIs that expo-file-system's native upload task cannot
      // read — copying ensures we always have a file:// URI for the upload.
      const ext = (asset.fileName?.split('.').pop() ?? 'mp4').toLowerCase();
      let stableUri = asset.uri;

      // Native builds benefit from a stable file:// cache copy. On web the
      // picker URI is a browser blob: URL and should be used directly.
      if (Platform.OS !== 'web') {
        const dest = `${LegacyFS.cacheDirectory ?? ''}upload_${Date.now()}.${ext}`;
        try {
          await LegacyFS.copyAsync({ from: asset.uri, to: dest });
          stableUri = dest;
        } catch {
          // If copy fails, fall back to the picker URI.
        }
      }

      setPickedUri(stableUri);
      setPickedName(asset.fileName ?? `video_${Date.now()}.mp4`);

      // On web use ImagePicker's fileSize. On native, stat the cached file.
      let fileSize = asset.fileSize ?? 0;
      if (Platform.OS !== 'web') {
        try {
          const info = await LegacyFS.getInfoAsync(stableUri);
          fileSize = info.exists ? (info as any).size ?? fileSize : fileSize;
        } catch {}
      }

      setPickedSize(fileSize);
      setAiEdited(false);
      setPhase('idle');
      setUploadProgress(0);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }

  function clearPollTimer() {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }

  /**
   * Upload using the Google Cloud Storage V4 signed URL returned by the backend.
   * This is a normal signed PUT upload, not a TUS HEAD/PATCH session.
   */
  async function runUpload(opts: {
    fileUri: string;
    fileSize: number;
    title: string;
    categoryId: number;
  }) {
    const {
      fileUri,
      fileSize,
      title: uploadTitle,
      categoryId,
    } = opts;

    clearPollTimer();
    setPhase('uploading');
    setUploadProgress(0);
    setStatusMsg('');

    try {
      // Create the backend video record and obtain a fresh GCS signed URL.
      // The location goes in as locationName ("City, State, Country") and the
      // category as its backend ID (from GET /mobile/categories). Description
      // was removed from the MVP form, so it stays undefined.
      const slot = await mobileApi.requestUpload(
        uploadTitle.trim(),
        fileSize,
        undefined,
        location.trim() || undefined,
        [categoryId],
      );

      const uploadUrl = slot.uploadUrl;
      const videoId = slot.id;

      if (!uploadUrl || !videoId) {
        throw new Error('The upload server did not return a valid upload URL.');
      }

      if (Platform.OS === 'web') {
        // expo-file-system UploadTask is native-only. On web, read the
        // ImagePicker URI as a Blob and PUT it directly to the signed GCS URL.
        // NOTE: fetch() gives no upload-progress events on web, so uploadProgress
        // stays at 0 for the whole PUT and only flips to 1 once it resolves — the
        // UI below deliberately shows a plain spinner (no %) on web for this reason.
        setStatusMsg('Uploading video…');

        const fileResponse = await fetch(fileUri);
        if (!fileResponse.ok) {
          throw new Error('Could not read the selected video file.');
        }

        const blob = await fileResponse.blob();
        const contentType = blob.type || 'video/mp4';

        const uploadResponse = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType,
          },
          body: blob,
        });

        if (!uploadResponse.ok) {
          const errorBody = await uploadResponse.text().catch(() => '');
          console.error(
            'GCS upload failed:',
            uploadResponse.status,
            errorBody,
          );
          throw new Error(`Upload failed (HTTP ${uploadResponse.status})`);
        }

        setUploadProgress(1);
      } else {
        // Native Android/iOS can use Expo FileSystem for real upload progress.
        const task = LegacyFS.createUploadTask(
          uploadUrl,
          fileUri,
          {
            httpMethod: 'PUT',
            uploadType: LegacyFS.FileSystemUploadType.BINARY_CONTENT,
            headers: {
              'Content-Type': 'video/mp4',
            },
          },
          (event) => {
            if (event.totalBytesExpectedToSend > 0) {
              const progress =
                event.totalBytesSent / event.totalBytesExpectedToSend;
              setUploadProgress(Math.max(0, Math.min(1, progress)));
            }
          },
        );

        uploadTaskRef.current = task;
        const result = await task.uploadAsync();
        uploadTaskRef.current = null;

        if (!result || result.status < 200 || result.status >= 300) {
          throw new Error(
            `Upload failed (HTTP ${result?.status ?? 'unknown'})`,
          );
        }

        setUploadProgress(1);
      }

      // The bytes are now in GCS. Tell the backend the upload is complete,
      // processing finishes before /complete returns; moderation happens separately.
      setPhase('processing');
      setStatusMsg('Finalising video…');

      console.log('GCS upload complete. Completing video:', videoId);

      await mobileApi.completeUpload(videoId);

      console.log('Video completed successfully:', videoId);

      queryClient.invalidateQueries({ queryKey: ['feed'] });
      queryClient.invalidateQueries({ queryKey: ['explore'] });
      queryClient.invalidateQueries({ queryKey: ['my-videos'] });

      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      );

      setPhase('done');

      setPickedUri(null);
      setPickedName('');
      setPickedSize(0);
      setAiEdited(false);
      setTitle('');
      setLocation('');
      setCategory(null);
      setConfirmedGuidelines(false);
    } catch (err: any) {
      clearPollTimer();

      if (uploadTaskRef.current) {
        try {
          await uploadTaskRef.current.cancelAsync();
        } catch {}
        uploadTaskRef.current = null;
      }

      console.error('Video upload failed:', err);
      setPhase('error');

      const rawMessage = err?.message ?? String(err ?? '');

      if (
        rawMessage.includes('403') ||
        rawMessage.includes('SignatureDoesNotMatch')
      ) {
        setStatusMsg(
          'Google Cloud Storage rejected the signed upload URL (HTTP 403).',
        );
      } else if (
        rawMessage.toLowerCase().includes('network') ||
        rawMessage.toLowerCase().includes('failed to fetch')
      ) {
        setStatusMsg(
          'Could not reach Google Cloud Storage. Check the Network tab for the PUT request and its HTTP status.',
        );
      } else {
        setStatusMsg(
          rawMessage || 'Something went wrong. Please try again.',
        );
      }
    }
  }

  async function handleUpload() {
    if (!pickedUri) {
      appAlert('No video selected', 'Please pick a video first.');
      return;
    }
    if (!title.trim()) {
      appAlert('Details required', 'Please add Place / Tour / Transport / Walk details before uploading.');
      return;
    }
    if (!location.trim()) {
      appAlert('Location required', 'Please add a location before uploading.');
      return;
    }
    if (!category) {
      appAlert('Category required', 'Please select a category before uploading.');
      return;
    }
    if (!confirmedGuidelines) {
      appAlert('Confirmation required', 'Please confirm this video was recorded using smart glasses and complies with the Glassnik upload guidelines.');
      return;
    }

    // Never upload without the backend category ID. If the cached category
    // list is missing or stale, fetch it now and stop on a real mismatch
    // instead of silently saving an Experience with no category.
    let categoryId = categoryIdFor(backendCategories, category);
    if (categoryId == null) {
      try {
        const freshCategories = await mobileApi.getCategories();
        queryClient.setQueryData(['backend-categories'], freshCategories);
        categoryId = categoryIdFor(freshCategories, category);
      } catch {}
    }
    if (categoryId == null) {
      appAlert(
        'Category unavailable',
        'Could not match the selected category with the server. Check your connection and try again.',
      );
      return;
    }

    let fileSize = pickedSize;
    if (!fileSize && Platform.OS !== 'web') {
      const info = await LegacyFS.getInfoAsync(pickedUri);
      fileSize = info.exists ? (info as any).size ?? 0 : 0;
    }
    if (!fileSize) {
      appAlert('Error', 'Could not determine file size. Please try again.');
      return;
    }

    await runUpload({ fileUri: pickedUri, fileSize, title, categoryId });
  }


  function handleRetry() {
    setPhase('idle');
    setUploadProgress(0);
    setStatusMsg('');
  }

  async function handleDeleteErrorVideo(video: any) {
    appAlert(
      'Upload Failed',
      `"${video.title ?? 'Untitled'}" failed to process.\n\nDelete this video and re-upload it to try again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete & Re-upload',
          style: 'destructive',
          onPress: async () => {
            try {
              await videoApi.deleteVideo(video.id);
              queryClient.invalidateQueries({ queryKey: ['my-videos', user?.id] });
              queryClient.invalidateQueries({ queryKey: ['user-videos', user?.id] });
            } catch {
              appAlert('Error', 'Could not delete the video. Please try again.');
            }
          },
        },
      ],
    );
  }

  if (capsLoading) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </View>
    );
  }

  if (!hasCreatorCap) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <View style={[styles.header, styles.headerRow, { paddingTop: topPad + 12, borderBottomColor: colors.border }]}>
          <Pressable onPress={goBack} hitSlop={10} accessibilityLabel="Back">
            <Feather name="arrow-left" size={22} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Upload</Text>
        </View>
        <View style={styles.centered}>
          <View style={[styles.lockIcon, { backgroundColor: colors.muted }]}>
            <Feather name="lock" size={32} color={colors.mutedForeground} />
          </View>
          <Text style={[styles.lockTitle, { color: colors.foreground }]}>Videographer Access Required</Text>
          <Text style={[styles.lockSubtitle, { color: colors.mutedForeground }]}>
            You need videographer access to upload Experiences.
          </Text>
          <Text style={[styles.lockHint, { color: colors.mutedForeground }]}>
            Apply in your profile or contact the team to get access.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.header, styles.headerRow, { paddingTop: topPad + 12, borderBottomColor: colors.border }]}>
        <Pressable onPress={goBack} hitSlop={10} accessibilityLabel="Back">
          <Feather name="arrow-left" size={22} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Upload</Text>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 32 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >


        {/* Processing videos from prior sessions */}
        {(serverProcessingVideos.length > 0 || serverErrorVideos.length > 0) && !isUploading && (
          <View style={[styles.processingSection, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {serverProcessingVideos.length > 0 && (
              <>
                <View style={styles.processingSectionHeader}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.processingSectionTitle, { color: colors.foreground }]}>
                    Processing{serverProcessingVideos.length > 1 ? ` (${serverProcessingVideos.length})` : ''}
                  </Text>
                </View>
                <Text style={[styles.processingSectionHint, { color: colors.mutedForeground }]}>
                  {serverProcessingVideos.length === 1
                    ? 'This video is still being processed.'
                    : 'These videos are still being processed.'}
                  {' '}They will appear in the feed once ready.
                </Text>
                {serverProcessingVideos.map((video: any) => {
                  const statusLabel =
                    video.status === 'pendingupload'
                      ? 'Uploading'
                      : video.status === 'pending'
                      ? 'Queued'
                      : 'Encoding';
                  return (
                    <View
                      key={video.id}
                      style={[styles.processingItem, { borderTopColor: colors.border }]}
                    >
                      <View style={[styles.processingThumb, { backgroundColor: colors.muted }]}>
                        <ActivityIndicator size="small" color={colors.primary} />
                      </View>
                      <View style={styles.processingInfo}>
                        <Text style={[styles.processingTitle, { color: colors.foreground }]} numberOfLines={1}>
                          {video.title ?? 'Untitled'}
                        </Text>
                        <View style={styles.processingStatusRow}>
                          <View style={[styles.processingDot, { backgroundColor: colors.primary }]} />
                          <Text style={[styles.processingStatusText, { color: colors.mutedForeground }]}>
                            {statusLabel}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </>
            )}
            {serverErrorVideos.length > 0 && (
              <>
                <View style={[styles.processingSectionHeader, serverProcessingVideos.length > 0 && { marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 }]}>
                  <Feather name="alert-circle" size={14} color="#ef4444" />
                  <Text style={[styles.processingSectionTitle, { color: colors.foreground }]}>
                    Failed{serverErrorVideos.length > 1 ? ` (${serverErrorVideos.length})` : ''}
                  </Text>
                </View>
                <Text style={[styles.processingSectionHint, { color: colors.mutedForeground }]}>
                  {serverErrorVideos.length === 1
                    ? 'This video failed to process.'
                    : 'These videos failed to process.'}{' '}
                  Tap to delete and re-upload.
                </Text>
                {serverErrorVideos.map((video: any) => (
                  <Pressable
                    key={video.id}
                    style={({ pressed }) => [
                      styles.processingItem,
                      { borderTopColor: colors.border, opacity: pressed ? 0.7 : 1 },
                    ]}
                    onPress={() => handleDeleteErrorVideo(video)}
                  >
                    <View style={[styles.processingThumb, { backgroundColor: 'rgba(239,68,68,0.12)' }]}>
                      <Feather name="alert-circle" size={20} color="#ef4444" />
                    </View>
                    <View style={styles.processingInfo}>
                      <Text style={[styles.processingTitle, { color: colors.foreground }]} numberOfLines={1}>
                        {video.title ?? 'Untitled'}
                      </Text>
                      <View style={styles.processingStatusRow}>
                        <View style={[styles.processingDot, { backgroundColor: '#ef4444' }]} />
                        <Text style={[styles.processingStatusText, { color: '#ef4444' }]}>
                          Processing failed
                        </Text>
                      </View>
                    </View>
                    <Feather name="trash-2" size={15} color="rgba(239,68,68,0.6)" />
                  </Pressable>
                ))}
              </>
            )}
          </View>
        )}

        {/* Video picker — compact confirmation once a video is selected, per MVP
            spec: no large preview box, just a checkmark row + filename + "Change
            video" link. */}
        {pickedUri ? (
          <View style={[styles.pickedCard, { backgroundColor: colors.card, borderColor: colors.primary }]}>
            <View style={styles.pickedCardRow}>
              <View style={[styles.pickedCheckCircle, { backgroundColor: colors.primary }]}>
                <Feather name="check" size={14} color="#fff" />
              </View>
              {/* Two short lines, so "Change video" never cuts the text. */}
              <View style={styles.pickedCardTextWrap}>
                <Text style={[styles.pickedCardText, { color: colors.foreground }]} numberOfLines={1}>
                  Video selected
                </Text>
                {pickedName ? (
                  <Text
                    style={[styles.pickedFileName, { color: colors.mutedForeground }]}
                    numberOfLines={1}
                    ellipsizeMode="middle"
                  >
                    {pickedName}
                  </Text>
                ) : null}
              </View>
            </View>
            {!isUploading && !aiBusy && (
              <Pressable onPress={pickVideo} hitSlop={8}>
                <Text style={[styles.changeVideoLink, { color: colors.primary }]}>Change video</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <Pressable
            style={({ pressed }) => [
              styles.picker,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
            onPress={pickVideo}
          >
            <View style={styles.pickerContent}>
              <View style={[styles.pickerIcon, { backgroundColor: colors.secondary }]}>
                <Feather name="video" size={28} color={colors.primary} />
              </View>
              <Text style={[styles.pickerLabel, { color: colors.foreground }]}>
                Tap to select a video
              </Text>
              <Text style={[styles.pickerHint, { color: colors.mutedForeground }]}>
                MP4 or MOV
              </Text>
            </View>
          </Pressable>
        )}

        {pickedUri && !isUploading && phase !== 'done' && (
          <View style={styles.fields}>
            <View style={styles.sectionHeadingBlock}>
              <Text style={[styles.sectionHeading, { color: colors.foreground }]}>
                Where is your experience?
              </Text>
              <Text style={[styles.sectionSubtext, { color: colors.mutedForeground }]}>
                Help viewers know exactly where your video was recorded.
              </Text>
            </View>

            <View>
              <Text style={[styles.fieldLabel, { color: colors.foreground, fontFamily: 'Inter_600SemiBold', marginBottom: 2 }]}>
                Place / Tour / Transport / Walk (from [location name] to [location name]){' '}
                <Text style={{ color: colors.primary }}>*</Text>
              </Text>
              <Text style={[styles.fieldHelper, { color: colors.mutedForeground }]}>
                e.g. Rundle Mall, Kuala Lumpur City Bus Tour, Train from London to Manchester, Bangkok Streets
              </Text>
              <View style={[styles.inputWrap, { backgroundColor: colors.input, borderColor: colors.border }]}>
                <TextInput
                  style={[styles.input, { color: colors.foreground }]}
                  placeholder="Enter place, tour or transport details"
                  placeholderTextColor={colors.mutedForeground}
                  value={title}
                  onChangeText={setTitle}
                  maxLength={120}
                />
              </View>
              <Text style={[styles.charCount, { color: colors.mutedForeground }]}>{title.length}/120</Text>
            </View>

            <View>
              <Text style={[styles.fieldLabel, { color: colors.foreground, fontFamily: 'Inter_600SemiBold', marginBottom: 2 }]}>
                Location <Text style={{ color: colors.primary }}>*</Text>
              </Text>
              <Text style={[styles.fieldHelper, { color: colors.mutedForeground }]}>
                City / State / Region, Country
              </Text>
              <View style={[styles.inputWrap, { backgroundColor: colors.input, borderColor: colors.border }]}>
                <TextInput
                  style={[styles.input, { color: colors.foreground }]}
                  placeholder="Enter city, state/region and country"
                  placeholderTextColor={colors.mutedForeground}
                  value={location}
                  onChangeText={setLocation}
                  maxLength={100}
                />
              </View>
              <Text style={[styles.charCount, { color: colors.mutedForeground }]}>{location.length}/100</Text>
            </View>

            <View>
              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                Category <Text style={{ color: colors.primary }}>*</Text>
              </Text>
              <Pressable
                onPress={() => setCategoryOpen((v) => !v)}
                style={[styles.dropdownTrigger, { backgroundColor: colors.input, borderColor: colors.border }]}
              >
                <Text
                  style={[
                    styles.dropdownTriggerText,
                    { color: category ? colors.foreground : colors.mutedForeground },
                  ]}
                >
                  {category ?? 'Select a category'}
                </Text>
                <Feather
                  name={categoryOpen ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.mutedForeground}
                />
              </Pressable>
              {categoryOpen && (
                <View style={[styles.dropdownList, { backgroundColor: colors.input, borderColor: colors.border }]}>
                  <ScrollView style={styles.dropdownScroll} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                    {[...UPLOAD_CATEGORIES].sort((x, y) => x.localeCompare(y)).map((cat) => {
                      const isActive = category === cat;
                      return (
                        <Pressable
                          key={cat}
                          onPress={() => {
                            setCategory(cat);
                            setCategoryOpen(false);
                          }}
                          style={[styles.dropdownItem, isActive && { backgroundColor: colors.secondary }]}
                        >
                          <Text
                            style={[
                              styles.dropdownItemText,
                              { color: isActive ? colors.primary : colors.foreground },
                            ]}
                          >
                            {cat}
                          </Text>
                          {isActive && <Feather name="check" size={14} color={colors.primary} />}
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
            </View>

            <Pressable
              style={styles.checkboxRow}
              onPress={() => setConfirmedGuidelines((v) => !v)}
            >
              <View
                style={[
                  styles.checkbox,
                  { borderColor: colors.border },
                  confirmedGuidelines && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
              >
                {confirmedGuidelines && <Feather name="check" size={13} color="#fff" />}
              </View>
              <Text style={[styles.checkboxLabel, { color: colors.mutedForeground }]}>
                I confirm this video was recorded using smart glasses and complies with the Glassnik upload guidelines.
              </Text>
            </Pressable>
          </View>
        )}

        {/* Upload progress — on web, fetch() gives no incremental progress events,
            so a percentage would be fake; show a plain spinner there instead.
            Native uses expo-file-system's real byte-tracked progress. */}
        {phase === 'uploading' && (
          <View style={[styles.progressCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.progressHeader}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.progressLabel, { color: colors.foreground }]}>
                {Platform.OS === 'web'
                  ? 'Uploading video…'
                  : `Uploading… ${Math.round(uploadProgress * 100)}%`}
              </Text>
            </View>
            {Platform.OS !== 'web' && (
              <View style={[styles.progressTrack, { backgroundColor: colors.muted }]}>
                <View
                  style={[
                    styles.progressFill,
                    { backgroundColor: colors.primary, width: `${Math.round(uploadProgress * 100)}%` },
                  ]}
                />
              </View>
            )}
            <Text style={[styles.progressHint, { color: colors.mutedForeground }]}>
              Keep the app open until the upload finishes.
            </Text>
          </View>
        )}

        {/* Processing state */}
        {phase === 'processing' && (
          <View style={[styles.progressCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.progressHeader}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.progressLabel, { color: colors.foreground }]}>Processing video…</Text>
            </View>
            <Text style={[styles.progressHint, { color: colors.mutedForeground }]}>
              Your video has been uploaded and is being finalised by the server.
            </Text>
          </View>
        )}

        {/* Error state */}
        {phase === 'error' && (
          <View style={[styles.errorCard, { backgroundColor: colors.card, borderColor: '#ef4444' }]}>
            <Feather name="alert-circle" size={16} color="#ef4444" />
            <Text style={[styles.errorText, { color: colors.foreground }]}>
              {statusMsg || 'Upload failed. Please try again.'}
            </Text>
            <Pressable
              onPress={handleRetry}
              style={[styles.retryBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {/* AI edit (optional) */}
        {pickedUri && phase === 'idle' && !aiEdited && (
          <AiEditPanel
            fileUri={pickedUri}
            fileName={pickedName}
            onBusyChange={setAiBusy}
            onUseEdited={(uri, name, size) => {
              setPickedUri(uri);
              setPickedName(name);
              setPickedSize(size);
              setAiEdited(true);
              setAiBusy(false);
            }}
          />
        )}
        {pickedUri && phase === 'idle' && aiEdited && (
          <Text style={{ fontSize: 12, fontFamily: 'Inter_500Medium', color: colors.primary }}>
            AI-edited version selected. Tap "Change video" to start again.
          </Text>
        )}

        {/* Upload button */}
        {pickedUri && phase === 'idle' && !aiBusy && (
          <Pressable
            style={({ pressed }) => [
              styles.uploadBtn,
              {
                backgroundColor: colors.primary,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
            onPress={handleUpload}
          >
            <Feather name="upload-cloud" size={18} color="#fff" />
            <Text style={styles.uploadBtnText}>Upload Video</Text>
          </Pressable>
        )}

        {/* Success screen — updated copy + "Upload another video" so a
            videographer can immediately start the next one. */}
        {phase === 'done' && (
          <View style={[styles.doneCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            <Feather name="check-circle" size={22} color={colors.primary} />
            <Text style={[styles.doneTitle, { color: colors.foreground }]}>
              Video submitted successfully!
            </Text>
            <Text style={[styles.doneSubtext, { color: colors.mutedForeground }]}>
              Your Experience has been sent for review. You'll be notified when it's published.
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.uploadAnotherBtn,
                { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
              ]}
              onPress={() => setPhase('idle')}
            >
              <Feather name="plus" size={16} color="#fff" />
              <Text style={styles.uploadAnotherBtnText}>Upload another video</Text>
            </Pressable>
          </View>
        )}

        <View style={[styles.note, { backgroundColor: colors.muted, borderColor: colors.border }]}>
          <Feather name="info" size={14} color={colors.mutedForeground} />
          <Text style={[styles.noteText, { color: colors.mutedForeground }]}>
            Upload a smart-glasses Eye-POV video to create a new Glassnik Experience.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  headerTitle: { fontSize: 22, fontFamily: 'Inter_700Bold', letterSpacing: -0.3 },
  scroll: { padding: 20, gap: 16 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 },
  lockIcon: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  lockTitle: { fontSize: 20, fontFamily: 'Inter_700Bold', textAlign: 'center' },
  lockSubtitle: { fontSize: 14, fontFamily: 'Inter_400Regular', textAlign: 'center', lineHeight: 20 },
  lockHint: { fontSize: 12, fontFamily: 'Inter_400Regular', textAlign: 'center', lineHeight: 18, marginTop: 4 },
  picker: {
    borderRadius: 16,
    borderWidth: 2,
    borderStyle: 'dashed',
    minHeight: 200,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickerContent: { alignItems: 'center', gap: 12, padding: 32 },
  pickerIcon: { width: 60, height: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pickerLabel: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  pickerHint: { fontSize: 13, fontFamily: 'Inter_400Regular' },
  pickedCard: {
    borderRadius: 12,
    borderWidth: 1.5,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pickedCardRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  pickedCheckCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pickedCardTextWrap: { flex: 1, minWidth: 0 },
  pickedCardText: { fontSize: 14, fontFamily: 'Inter_500Medium' },
  pickedFileName: { fontSize: 12, fontFamily: 'Inter_400Regular', marginTop: 2 },
  changeVideoLink: { fontSize: 13, fontFamily: 'Inter_600SemiBold' },
  fields: { gap: 12 },
  sectionHeadingBlock: { gap: 4, marginBottom: 4 },
  sectionHeading: { fontSize: 17, fontFamily: 'Inter_700Bold' },
  sectionSubtext: { fontSize: 13, fontFamily: 'Inter_400Regular', lineHeight: 18 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, marginLeft: 2 },
  fieldLabel: { fontSize: 12, fontFamily: 'Inter_500Medium', marginBottom: 6, marginLeft: 2 },
  fieldHelper: { fontSize: 12, fontFamily: 'Inter_400Regular', marginBottom: 8, marginLeft: 2 },
  charCount: { fontSize: 11, fontFamily: 'Inter_400Regular', textAlign: 'right', marginTop: 4, marginRight: 2 },
  inputWrap: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    height: 48,
    justifyContent: 'center',
  },
  input: { fontSize: 15, fontFamily: 'Inter_400Regular' },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    height: 48,
  },
  dropdownTriggerText: { fontSize: 15, fontFamily: 'Inter_400Regular' },
  dropdownList: {
    marginTop: 6,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  dropdownScroll: { maxHeight: 240 },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  dropdownItemText: { fontSize: 14, fontFamily: 'Inter_500Medium' },
  checkboxRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingRight: 8 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxLabel: { flex: 1, fontSize: 12, fontFamily: 'Inter_400Regular', lineHeight: 17 },
  uploadBtn: {
    height: 52,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadBtnText: { color: '#fff', fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  progressCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  progressHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressLabel: { fontSize: 14, fontFamily: 'Inter_600SemiBold' },
  progressHint: { fontSize: 12, fontFamily: 'Inter_400Regular', lineHeight: 18 },
  progressTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3 },
  errorCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
  },
  errorText: { flex: 1, fontSize: 13, fontFamily: 'Inter_400Regular', lineHeight: 18 },
  retryBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 8 },
  retryBtnText: { color: '#fff', fontSize: 13, fontFamily: 'Inter_600SemiBold' },
  doneCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  doneTitle: { fontSize: 16, fontFamily: 'Inter_700Bold', textAlign: 'center' },
  doneSubtext: { fontSize: 13, fontFamily: 'Inter_400Regular', textAlign: 'center', lineHeight: 18, marginBottom: 4 },
  uploadAnotherBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 4,
  },
  uploadAnotherBtnText: { color: '#fff', fontSize: 14, fontFamily: 'Inter_600SemiBold' },
  note: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'flex-start',
  },
  noteText: { flex: 1, fontSize: 12, fontFamily: 'Inter_400Regular', lineHeight: 18 },
  processingSection: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  processingSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  processingSectionTitle: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    flex: 1,
  },
  processingSectionHint: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    lineHeight: 17,
  },
  processingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  processingThumb: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  processingInfo: {
    flex: 1,
    gap: 3,
  },
  processingTitle: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
  },
  processingStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  processingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  processingStatusText: {
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
  },
});