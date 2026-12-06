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
  const key = normalize(name);
  return list.find((c) => normalize(c.name) === key)?.id ?? null;
}

export function categoryNameFor(list: BackendCategory[] | undefined, id: number | null | undefined): string | null {
  if (!list || id == null) return null;
  return list.find((c) => c.id === id)?.name ?? null;
}
