import { useQuery } from '@tanstack/react-query';
import { mobileApi } from './api';

export interface BackendCategory {
  id: number;
  name: string;
  slug: string;
}

// "Food & Markets" and "food and markets" count as the same name.
function normalize(name: string): string {
  return name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
}

/**
 * Renamed categories (Steve 13 Dec: "Architecture, Buildings and Landmarks"
 * is now "Landmarks"). Old names, as the backend may still send them, are
 * shown and matched as the new name, so the app works before and after the
 * backend rename and existing Experiences keep their category.
 */
const CATEGORY_RENAMES: Record<string, string> = {
  architecturebuildingsandlandmarks: 'Landmarks',
  architectureandlandmarks: 'Landmarks',
};

/** The name the app shows for a category (new name for a renamed one). */
export function displayCategory(name: string | null | undefined): string | null {
  if (!name) return null;
  return CATEGORY_RENAMES[normalize(name)] ?? name;
}

function categoryKey(name: string): string {
  return normalize(displayCategory(name) ?? name);
}

/** The backend's categories (id + name). The app lists names; the backend wants IDs. */
export function useBackendCategories() {
  return useQuery({
    queryKey: ['backend-categories'],
    queryFn: mobileApi.getCategories,
    staleTime: 60 * 60 * 1000,
    retry: 1,
  });
}

export function categoryIdFor(list: BackendCategory[] | undefined, name: string | null | undefined): number | null {
  if (!list || !name) return null;
  const key = categoryKey(name);
  return list.find((c) => categoryKey(c.name) === key)?.id ?? null;
}

export function categoryNameFor(list: BackendCategory[] | undefined, id: number | null | undefined): string | null {
  if (!list || id == null) return null;
  return displayCategory(list.find((c) => c.id === id)?.name);
}

/** Category name from a feed/list API video (flat category, or categories[]). */
export function categoryNameFromVideo(video: any): string | null {
  const first = Array.isArray(video?.categories) ? video.categories[0] : null;
  const name =
    video?.category ??
    (typeof first === 'string'
      ? first
      : first?.name ?? first?.category?.name ?? null);
  return displayCategory(name);
}
