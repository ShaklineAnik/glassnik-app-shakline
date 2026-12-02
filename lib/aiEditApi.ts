import { Platform } from 'react-native';
import * as LegacyFS from 'expo-file-system/legacy';

// AI video editing service (Glassnik Project 3).
// The app never holds an API key; the service keeps it server-side.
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

export function isAiEditEnabled(): boolean {
  return AI_EDIT_URL.length > 0;
}

function readError(body: any, status: number): string {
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

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${AI_EDIT_URL}${path}`, init);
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

export const aiEditApi = {
  editedUrl,

  async createJob(fileUri: string, fileName: string): Promise<AiJob> {
    if (Platform.OS === 'web') {
      const blob = await (await fetch(fileUri)).blob();
      const form = new FormData();
      form.append('file', blob, fileName);
      return call<AiJob>('/api/v1/jobs', { method: 'POST', body: form });
    }
    const result = await LegacyFS.uploadAsync(`${AI_EDIT_URL}/api/v1/jobs`, fileUri, {
      httpMethod: 'POST',
      uploadType: LegacyFS.FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: mimeFor(fileName),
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

  // Saves the edited clip locally so the normal Glassnik upload can send it.
  async downloadEdited(jobId: string): Promise<string> {
    if (Platform.OS === 'web') return editedUrl(jobId);
    const dest = `${LegacyFS.cacheDirectory ?? ''}ai_edit_${jobId}.mp4`;
    const res = await LegacyFS.downloadAsync(editedUrl(jobId), dest);
    if (res.status !== 200) {
      throw new Error(`Could not download the edited video (HTTP ${res.status})`);
    }
    return res.uri;
  },
};