// Update notes from the server (2026-12-14): asked at most every half hour; an older server (no such route) or no connection is no notes.
import { useQuery } from '@tanstack/react-query';
import { releaseNotesApi } from '../services/api';
import type { Release } from '../utils/releaseNotes';

export function useReleaseNotes() {
  return useQuery({
    queryKey: ['release-notes'],
    queryFn: async () => {
      const d = (await releaseNotesApi.get()).data?.data;
      return (Array.isArray(d?.releases) ? d.releases : []) as Release[];
    },
    staleTime: 30 * 60 * 1000,
    retry: 1,
  });
}
