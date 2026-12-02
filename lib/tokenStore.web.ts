// Web build of lib/tokenStore.ts (Expo picks this file for web only).
// expo-secure-store has no web implementation, so every call threw and the
// login stopped before any request was sent. The browser keeps the tokens in
// localStorage instead. The keys differ from the old AsyncStorage keys, which
// AuthContext removes after login and which share localStorage on web.
const ACCESS_KEY = 'glassnik.accessToken';
const REFRESH_KEY = 'glassnik.refreshToken';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export async function getAccessToken(): Promise<string | null> {
  return storage()?.getItem(ACCESS_KEY) ?? null;
}

export async function getRefreshToken(): Promise<string | null> {
  return storage()?.getItem(REFRESH_KEY) ?? null;
}

export async function saveTokens(accessToken: string, refreshToken: string): Promise<void> {
  const store = storage();
  if (!store) return;
  store.setItem(ACCESS_KEY, accessToken);
  store.setItem(REFRESH_KEY, refreshToken);
}

export async function clearTokens(): Promise<void> {
  const store = storage();
  store?.removeItem(ACCESS_KEY);
  store?.removeItem(REFRESH_KEY);
}