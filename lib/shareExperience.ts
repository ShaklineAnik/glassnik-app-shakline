import { Platform, Share } from 'react-native';

/**
 * Base URL of the Glassnik web app. Shared links open one Experience at
 * /video/<id>; the same path works on the app's web build and as a clickable
 * https link in WhatsApp, Facebook, Messenger and other apps.
 */
const EXPERIENCE_WEB_BASE_URL = 'https://app.glassnik.com';

export interface ShareableExperience {
  id: string | number;
  title?: string | null;
  description?: string | null;
  creatorUsername?: string | null;
}

/** Public Experience URL. Returns null for sample (non-numeric) ids. */
export function experienceShareUrl(id: string | number): string | null {
  const value = String(id ?? '').trim();
  if (!/^\d+$/.test(value)) return null;
  return `${EXPERIENCE_WEB_BASE_URL}/video/${value}`;
}

function experienceTitle(video: ShareableExperience): string {
  const title = (video.title ?? video.description ?? '').trim();
  return title || 'A Glassnik Experience';
}

export function experienceShareMessage(video: ShareableExperience): string {
  const url = experienceShareUrl(video.id);
  const handle = video.creatorUsername?.trim();
  const lines = [
    `${experienceTitle(video)} on Glassnik${handle ? ` by @${handle}` : ''}`,
  ];
  if (url) lines.push(url);
  return lines.join('\n');
}

/**
 * Share one Experience as a clickable link. Uses only React Native's built-in
 * Share API, so this can ship in a JS-only OTA update.
 */
export async function shareExperience(
  video: ShareableExperience,
): Promise<{ shared: boolean }> {
  const url = experienceShareUrl(video.id);
  const title = experienceTitle(video);
  const fullMessage = experienceShareMessage(video);

  if (Platform.OS === 'web') {
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (nav && typeof nav.share === 'function') {
      await nav.share({ title, text: fullMessage, ...(url ? { url } : {}) });
      return { shared: true };
    }
    const win = typeof window !== 'undefined' ? window : null;
    if (url && win) {
      win.open(url, '_blank', 'noopener,noreferrer');
      return { shared: true };
    }
    return { shared: false };
  }

  // iOS uses the separate `url` item for a rich preview; Android reads `message`.
  const ios = Platform.OS === 'ios' && !!url;
  const message = ios ? fullMessage.replace(`\n${url}`, '') : fullMessage;
  const result = await Share.share({
    title,
    message,
    ...(ios ? { url: url as string } : {}),
  });
  return { shared: result.action === Share.sharedAction };
}
