import type { SampleVideo } from '@/constants/sampleVideos';

/** Glassnik turquoise, used for the selected filter pill (and later the nav bar). */
export const GLASSNIK_TURQUOISE = '#19E6D2';

/** Category names as the app shows them (same list as Upload and Explore). */
export const FEED_CATEGORIES = [
  'City Walks',
  'Local Life',
  'Food & Markets',
  'Nature & Scenery',
  'Beaches & Coastlines',
  'Architecture, Buildings and Landmarks',
  'Attractions',
  'Hidden Gems',
  'Peaceful Places',
  'Cafes',
  'Shopping',
  'Museums & Galleries',
  'Parks & Gardens',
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

export type FeedFilterType = 'category' | 'place' | 'location' | 'videographer';

/**
 * One selection shown in the full-screen viewer: a category, a place, a
 * location (city or country) or a videographer. The viewer is the same for
 * all of them; only the list of Experiences changes.
 */
export interface FeedFilter {
  type: FeedFilterType;
  /** What is matched: category or place name, city/country, or creator id. */
  value: string;
  /** What the pill shows. */
  label: string;
}

// "Food & Markets" = "food and markets"; spaces and case ignored.
function normalize(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
}

const TYPES: FeedFilterType[] = ['category', 'place', 'location', 'videographer'];

/** Reads the filter from the viewer's route params (filter, value, label). */
export function readFeedFilter(params: Record<string, unknown>): FeedFilter | null {
  const type = typeof params.filter === 'string' ? (params.filter as FeedFilterType) : null;
  const value = typeof params.value === 'string' ? params.value.trim() : '';
  if (!type || !TYPES.includes(type) || !value) return null;
  const label = typeof params.label === 'string' && params.label.trim() ? params.label.trim() : value;
  return { type, value, label };
}

/**
 * The place / tour / transport name a viewer sees: the linked place's name,
 * else the title the videographer entered on upload. Place links match on
 * this, so a place written only as a title still opens its Experiences.
 */
export function placeNameOf(video: SampleVideo): string | null {
  return (video.place || video.description || '').trim() || null;
}

export function matchesFeedFilter(video: SampleVideo, filter: FeedFilter): boolean {
  const want = normalize(filter.value);
  switch (filter.type) {
    case 'category':
      return normalize(video.category) === want;
    case 'place':
      return normalize(placeNameOf(video)) === want;
    case 'location':
      return normalize(video.city) === want || normalize(video.country) === want;
    case 'videographer':
      return video.creatorId != null && String(video.creatorId) === filter.value;
    default:
      return true;
  }
}

/**
 * Opens the full-screen viewer with a filter, or with none (main feed).
 * Every value is always sent (empty when unused) plus a timestamp, so an
 * old value never survives and the same link works twice.
 */
export function openFeed(
  router: { navigate: (href: any) => void },
  filter: FeedFilter | null,
  /** Optional: the Experience to start with (e.g. a video tapped in Trending). */
  startId?: string,
  /**
   * 'viewer' when the link is tapped inside the viewer itself, so the
   * phone's Back button returns to the previous selection; 'back' when Back
   * restores one. Leave empty from other pages.
   */
  source?: 'viewer' | 'back',
) {
  router.navigate({
    pathname: '/',
    params: {
      filter: filter?.type ?? '',
      value: filter?.value ?? '',
      label: filter?.label ?? '',
      start: startId ?? '',
      from: source ?? '',
      t: String(Date.now()),
    },
  } as any);
}

// A selection asked for from a page that sits above the tabs (e.g. another
// videographer's profile). That page is closed first; the viewer then opens
// the selection as soon as it is shown again.
type PendingFeed = { filter: FeedFilter | null; startId?: string; source?: 'viewer' | 'back' };
let pendingFeed: PendingFeed | null = null;

/** The waiting selection, once; null when there is none. */
export function takePendingFeed(): PendingFeed | null {
  const p = pendingFeed;
  pendingFeed = null;
  return p;
}

/**
 * openFeed for pages outside the tabs: closes those pages, then the viewer
 * opens the selection (see takePendingFeed). If the viewer is not shown
 * after a short wait, the selection is opened directly.
 */
export function openFeedFromStack(
  router: {
    navigate: (href: any) => void;
    canDismiss: () => boolean;
    dismissAll: () => void;
  },
  filter: FeedFilter | null,
  startId?: string,
  source?: 'viewer' | 'back',
) {
  if (!router.canDismiss()) {
    openFeed(router, filter, startId, source);
    return;
  }
  pendingFeed = { filter, startId, source };
  router.dismissAll();
  setTimeout(() => {
    const p = takePendingFeed();
    if (p) openFeed(router, p.filter, p.startId, p.source);
  }, 500);
}

/** The location filter for a video: its city, else its country. */
export function locationFilterFor(video: SampleVideo): FeedFilter | null {
  const value = video.city || video.country || null;
  if (!value) return null;
  const label = [video.city, video.country].filter(Boolean).join(', ') || value;
  return { type: 'location', value, label };
}
