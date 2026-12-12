import { getAccessToken, getRefreshToken, saveTokens } from './tokenStore';
const BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

async function getToken(): Promise<string | null> {
    return getAccessToken();
}

export async function refreshAccessToken(): Promise<string | null> {
    const refreshToken = await getRefreshToken();
  if (!refreshToken) return null;
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.accessToken) {
            await saveTokens(data.accessToken, data.refreshToken ?? refreshToken);
      return data.accessToken;
    }
    return null;
  } catch {
    return null;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<T> {
  const token = await getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  } catch {
    throw new Error('Unable to reach the server. Check your connection.');
  }

  if (res.status === 401 && retry) {
    const newToken = await refreshAccessToken();
    if (newToken) return request<T>(path, options, false);
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message ?? 'Request failed');
  }

  return res.json() as Promise<T>;
}

// ─── Auth ─────────────────────────────────────────────────────────────────────
export const authApi = {
  register: (email: string, password: string, displayName?: string, username?: string) =>
    request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName, username }),
    }),

  login: (email: string, password: string) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  logout: async () => {
        const refreshToken = await getRefreshToken();
    if (!refreshToken) return;
    return request('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }).catch(() => {});
  },
};

/**
 * Loads every page of a paged list (Steve 12 Dec: only the first 50
 * Experiences were shown). Stops at a short page, an empty page or
 * maxPages; the same Experience is kept once if pages shift while loading.
 */
async function fetchAllPages(
  load: (page: number) => Promise<any>,
  pageSize: number,
  maxPages = 40,
): Promise<any[]> {
  const all: any[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= maxPages; page++) {
    const res = await load(page);
    const items: any[] = Array.isArray(res) ? res : (res?.data ?? res?.videos ?? []);
    for (const item of items) {
      const key = String(item?.id ?? '');
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      all.push(item);
    }
    if (items.length < pageSize) break;
  }
  return all;
}

/**
 * Views of one Experience. The backend field is `views`; `viewCount` is
 * kept as a fallback for older responses.
 */
export function viewsOf(video: any): number {
  const n = Number(video?.views ?? video?.viewCount ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Total views of a list of Experiences (shown as Total Views on profiles). */
export function totalViewsOf(videos: any[]): number {
  return videos.reduce((sum, v) => sum + viewsOf(v), 0);
}

// ─── Mobile feed & upload ──────────────────────────────────────────────────────
export const mobileApi = {
  getCommunityStats: () =>
    request<{ experiences: number; videographers: number; countries: number; totalViews: number | null }>('/mobile/community-stats'),
  getFeed: (page = 1, limit = 20) =>
    request<any[]>(`/mobile/feed?page=${page}&limit=${limit}`),

  /** The whole feed, page by page (50 per page). */
  getFeedAll: () =>
    fetchAllPages((page) => request<any[]>(`/mobile/feed?page=${page}&limit=50`), 50),

  /** Active categories with their IDs (upload and edit send categoryIds). */
  getCategories: () =>
    request<{ id: number; name: string; slug: string }[]>('/mobile/categories'),

 /** Request a Google Cloud Storage signed upload URL from the backend. */
  requestUpload: (
  title: string,
  fileSize: number,
  description?: string,
  locationName?: string,
  categoryIds?: number[],
) =>
  request<{ id: number; uploadUrl: string }>(
    '/videos/request-upload',
    {
      method: 'POST',
      body: JSON.stringify({
  title,
  fileSize,
  description,
  locationName,
  categoryIds,
  source: 'MOBILE',
}),
    },
  ),

  completeUpload: (videoId: number) =>
  request(`/videos/${videoId}/complete`, {
    method: 'POST',
  }),

};

// ─── User / capabilities / profile ────────────────────────────────────────────
export interface BlockedUser {
  id: number;
  username?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
}

export const userApi = {
  getMyCapabilities: () => request<any[]>('/me/capabilities'),

  getMe: () => request<any>('/users/me'),

  updateMe: (data: { displayName?: string; username?: string; avatarUrl?: string }) =>
    request<any>('/users/me', {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  getUser: (id: number) =>
    request<any>(`/users/${id}`),

  follow: (userId: number) =>
    request<{ following: boolean; followerCount: number }>(`/users/${userId}/follow`, {
      method: 'POST',
    }),

  unfollow: (userId: number) =>
    request<{ following: boolean; followerCount: number }>(`/users/${userId}/follow`, {
      method: 'DELETE',
    }),

  blockUser: (userId: number) =>
    request<{ success: boolean }>(`/users/${userId}/block`, {
      method: 'POST',
    }),

  unblockUser: (userId: number) =>
    request<{ success: boolean }>(`/users/${userId}/block`, {
      method: 'DELETE',
    }),

  /** Users the signed-in user has blocked (for the Blocked users screen). */
  getBlockedUsers: async (): Promise<BlockedUser[]> => {
    // Real backend: GET /users/me/blocked-users returns
    // [{ blockedId, createdAt, blocked: { id, username, displayName, avatarUrl } }]
    const rows = await request<any[]>('/users/me/blocked-users');
    return (rows ?? []).map((r) => ({
      id: r.blocked?.id ?? r.blockedId ?? r.id,
      username: r.blocked?.username ?? r.username ?? null,
      displayName: r.blocked?.displayName ?? r.displayName ?? null,
      avatarUrl: r.blocked?.avatarUrl ?? r.avatarUrl ?? null,
    }));
  },

  deleteMyAccount: () =>
    request<{ success: boolean }>('/users/me', {
      method: 'DELETE',
    }),
};

// ─── Videos ───────────────────────────────────────────────────────────────────
// Backend ReportReason codes: SPAM, NUDITY, VIOLENCE, HATE, HARASSMENT, COPYRIGHT, SELF_HARM, OTHER.
// The app shows friendly labels, so map them to the backend codes.
function toReportReason(label: string): string {
  const codes = ['SPAM', 'NUDITY', 'VIOLENCE', 'HATE', 'HARASSMENT', 'COPYRIGHT', 'SELF_HARM', 'OTHER'];
  if (codes.includes(label)) return label;
  const l = label.toLowerCase();
  if (l.startsWith('spam')) return 'SPAM';
  if (l.startsWith('nudity')) return 'NUDITY';
  if (l.startsWith('violence')) return 'VIOLENCE';
  if (l.startsWith('hate')) return 'HATE';
  if (l.startsWith('harass')) return 'HARASSMENT';
  return 'OTHER';
}

export const videoApi = {
  /** Fetch a single video by ID. */
  getVideo: (id: number) =>
    request<any>(`/videos/${id}`),

  /** Returns videos for a user. Owner sees all statuses; others see published only. */
  getUserVideos: (userId: number, page = 1, limit = 50) =>
    request<any>(`/users/${userId}/videos?page=${page}&limit=${limit}`),

  /** All of a user's videos, page by page (100 per page, the server's maximum). */
  getAllUserVideos: (userId: number): Promise<any> =>
    fetchAllPages((page) => request<any>(`/users/${userId}/videos?page=${page}&limit=100`), 100),

  deleteVideo: (id: number) =>
    request<{ success: boolean }>(`/videos/${id}`, { method: 'DELETE' }),

  /** Owner-only edit. Field names match the backend UpdateVideoDto. */
  updateVideo: (
    id: number,
    data: { title?: string; description?: string; locationName?: string; categoryIds?: number[] },
  ) =>
    request<any>(`/videos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  getComments: (videoId: string | number, page = 1, limit = 50) =>
    request<any>(`/videos/${videoId}/comments?page=${page}&limit=${limit}`),

  postComment: (videoId: string | number, text: string) =>
    request<any>(`/videos/${videoId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  likeVideo: (videoId: string | number) =>
    request<{ liked: boolean; likeCount: number }>(`/videos/${videoId}/like`, {
      method: 'POST',
    }),

  unlikeVideo: (videoId: string | number) =>
    request<{ liked: boolean; likeCount: number }>(`/videos/${videoId}/like`, {
      method: 'DELETE',
    }),

  /**
   * Counts one view of an Experience (POST /videos/:id/view). Until the
   * backend has this endpoint the call fails quietly and nothing changes.
   */
  recordView: (videoId: string | number) =>
    request<{ views: number }>(`/videos/${videoId}/view`, { method: 'POST' }),
  /** Real backend: POST /moderation/reports { videoId, reason (code), details }. The label is kept in details. */
  reportVideo: (videoId: string | number, reason: string, details?: string) =>
    request<unknown>('/moderation/reports', {
      method: 'POST',
      body: JSON.stringify({
        videoId: Number(videoId),
        reason: toReportReason(reason),
        details: (details ?? reason).slice(0, 500),
      }),
    }),
};

// ─── Notifications ────────────────────────────────────────────────────────────
export const notificationsApi = {
  getNotifications: async (): Promise<import('@/types').Notification[]> => {
    const raw = await request<unknown>('/notifications');
    // Normalize: server may return [] or { notifications: [] } or { data: [] }
    if (Array.isArray(raw)) return raw as import('@/types').Notification[];
    const obj = raw as Record<string, unknown>;
    return ((obj?.notifications ?? obj?.data ?? []) as import('@/types').Notification[]);
  },

  getUnreadCount: () => request<{ count: number }>('/notifications/unread-count'),

  markAllRead: () =>
    request<{ success: boolean }>('/notifications/read-all', { method: 'POST' }),

  markRead: (id: number) =>
    request<{ success: boolean }>(`/notifications/${id}/read`, { method: 'PATCH' }),
};