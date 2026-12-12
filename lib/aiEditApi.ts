import { Platform } from 'react-native';
import * as LegacyFS from 'expo-file-system/legacy';
import { getAccessToken } from './tokenStore';
import { refreshAccessToken } from './api';

// AI video editing service (Glassnik Project 3).
// The app never holds an API key; the service keeps it server-side.
// Every request carries the user's Glassnik login so the service can check it.
const AI_EDIT_URL = (process.env.EXPO_PUBLIC_AI_EDIT_URL ?? '').replace(/\/+$/, '');

export type AiJobStatus =
  | 'queued'
  | 'analyzing'
  | 'validating'
  | 'processing'
  | 'privacy_check'
  | 'privacy_blocked'
  | 'review_required'
  | 'ready_for_review'
  | 'submitted_to_moderation'
  | 'retry_scheduled'
  | 'failed';

export const AI_TERMINAL_STATUSES: AiJobStatus[] = [
  'privacy_blocked',
  'review_required',
  'ready_for_review',
  'submitted_to_moderation',
  'failed',
];

export interface AiPrivacyFlag {
  start_seconds: number;
  end_seconds: number;
  category: string;
  description: string;
  severity: string;
  resolved: boolean;
  resolved_by?: string | null;
  reviewer_note?: string | null;
}

export interface AiJob {
  job_id: string;
  status: AiJobStatus;
  summary?: string;
  warnings?: string[];
  privacy_flags: AiPrivacyFlag[];
  unresolved_flag_count: number;
  can_submit_to_moderation: boolean;
  estimated_processing_seconds?: number;
  source_info?: { duration?: number };
  output_info?: { duration?: number };
  error_history?: { message: string }[];
}

/** One source clip of a multi-clip Experience. */
export interface AiClip {
  uri: string;
  name: string;
}

/** The AI service joins at most 10 clips into one edit. */
export const AI_MAX_CLIPS = 10;

export function isAiEditEnabled(): boolean {
  return AI_EDIT_URL.length > 0;
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// One retry after a token refresh, the same rule lib/api.ts uses.
async function withAuthRetry<R extends { status: number }>(
  send: (auth: Record<string, string>) => Promise<R>,
): Promise<R> {
  const first = await send(await authHeaders());
  if (first.status !== 401) return first;
  const fresh = await refreshAccessToken();
  if (!fresh) return first;
  return send({ Authorization: `Bearer ${fresh}` });
}

function readError(body: any, status: number): string {
  if (status === 401) return 'Please log in again to use AI editing.';
  if (status === 403) return 'AI editing needs videographer access.';
  const d = body?.detail;
  if (typeof d === 'string') return d;
  if (d && typeof d.message === 'string') return d.message;
  if (Array.isArray(d) && d[0]?.msg) return String(d[0].msg);
  return `AI edit service error (HTTP ${status})`;
}

function parse(text: string): any {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await withAuthRetry((auth) =>
    fetch(`${AI_EDIT_URL}${path}`, {
      ...init,
      headers: { ...((init.headers as Record<string, string>) ?? {}), ...auth },
    }),
  );
  const body = parse(await res.text());
  if (!res.ok) throw new Error(readError(body, res.status));
  return body as T;
}

function mimeFor(fileName: string): string {
  return fileName.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4';
}

function editedUrl(jobId: string): string {
  return `${AI_EDIT_URL}/api/v1/jobs/${jobId}/edited`;
}

// The edited clip is behind the Glassnik login, so it is fetched with the header.
async function fetchEditedBlob(jobId: string): Promise<Blob> {
  const res = await withAuthRetry((auth) => fetch(editedUrl(jobId), { headers: auth }));
  if (!res.ok) throw new Error(`Could not load the edited video (HTTP ${res.status})`);
  return res.blob();
}
// POST with XMLHttpRequest (native multi-file upload). Resolves with the
// status and raw body, like LegacyFS.uploadAsync, so errors read the same.
function xhrPost(
  url: string,
  form: FormData,
  headers: Record<string, string>,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    xhr.onload = () => resolve({ status: xhr.status, body: xhr.responseText ?? '' });
    xhr.onerror = () => reject(new Error('Could not reach the AI editor.'));
    xhr.ontimeout = () => reject(new Error('The AI editor took too long to answer.'));
    xhr.send(form);
  });
}

export const aiEditApi = {
  editedUrl,
  authHeaders,

  async createJob(fileUri: string, fileName: string): Promise<AiJob> {
    if (Platform.OS === 'web') {
      const blob = await (await fetch(fileUri)).blob();
      const form = new FormData();
      form.append('file', blob, fileName);
      return call<AiJob>('/api/v1/jobs', { method: 'POST', body: form });
    }
    const result = await withAuthRetry((auth) =>
      LegacyFS.uploadAsync(`${AI_EDIT_URL}/api/v1/jobs`, fileUri, {
        httpMethod: 'POST',
        uploadType: LegacyFS.FileSystemUploadType.MULTIPART,
        fieldName: 'file',
        mimeType: mimeFor(fileName),
        headers: auth,
      }),
    );
    const body = parse(result.body);
    if (result.status < 200 || result.status >= 300) {
      throw new Error(readError(body, result.status));
    }
    return body as AiJob;
  },

  /**
   * Several clips joined into one edited Experience (Steve 12 Dec). Each clip
   * is sent as a repeated `files` part, in the order given; the service keeps
   * that order. One clip still goes through createJob.
   */
  async createMultiClipJob(clips: AiClip[]): Promise<AiJob> {
    if (clips.length === 1) return aiEditApi.createJob(clips[0].uri, clips[0].name);
    if (Platform.OS === 'web') {
      const form = new FormData();
      for (const clip of clips) {
        const blob = await (await fetch(clip.uri)).blob();
        form.append('files', blob, clip.name);
      }
      return call<AiJob>('/api/v1/jobs', { method: 'POST', body: form });
    }
    // Native: the app's fetch cannot send file parts ({ uri, name, type }),
    // so the clips go through XMLHttpRequest, which streams them from disk.
    const result = await withAuthRetry(async (auth) => {
      const form = new FormData();
      for (const clip of clips) {
        form.append('files', { uri: clip.uri, name: clip.name, type: mimeFor(clip.name) } as any);
      }
      return xhrPost(`${AI_EDIT_URL}/api/v1/jobs`, form, auth);
    });
    const body = parse(result.body);
    if (result.status < 200 || result.status >= 300) {
      throw new Error(readError(body, result.status));
    }
    return body as AiJob;
  },

  getJob(jobId: string): Promise<AiJob> {
    return call<AiJob>(`/api/v1/jobs/${jobId}`);
  },

  async resolveFlag(jobId: string, index: number, note: string): Promise<void> {
    await call<unknown>(`/api/v1/jobs/${jobId}/privacy-flags/${index}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
  },

  async submitModeration(jobId: string): Promise<void> {
    await call<unknown>(`/api/v1/jobs/${jobId}/submit-moderation`, { method: 'POST' });
  },

  async retry(jobId: string): Promise<void> {
    await call<unknown>(`/api/v1/jobs/${jobId}/retry`, { method: 'POST' });
  },

  // Saves the edited clip so the normal Glassnik upload can send it.
  // Native: a cache file. Web: a blob URL, because a plain URL cannot carry
  // the login header.
  async downloadEdited(jobId: string): Promise<{ uri: string; size: number }> {
    if (Platform.OS === 'web') {
      const blob = await fetchEditedBlob(jobId);
      return { uri: URL.createObjectURL(blob), size: blob.size };
    }
    const dest = `${LegacyFS.cacheDirectory ?? ''}ai_edit_${jobId}.mp4`;
    const res = await withAuthRetry((auth) =>
      LegacyFS.downloadAsync(editedUrl(jobId), dest, { headers: auth }),
    );
    if (res.status !== 200) {
      throw new Error(`Could not download the edited video (HTTP ${res.status})`);
    }
    const info = await LegacyFS.getInfoAsync(res.uri);
    return { uri: res.uri, size: info.exists ? ((info as any).size ?? 0) : 0 };
  },

  // What the preview player loads: native sends the header, web plays a blob.
  async previewSource(jobId: string): Promise<{ uri: string; headers?: Record<string, string> }> {
    if (Platform.OS === 'web') {
      const blob = await fetchEditedBlob(jobId);
      return { uri: URL.createObjectURL(blob) };
    }
    return { uri: editedUrl(jobId), headers: await authHeaders() };
  },
};