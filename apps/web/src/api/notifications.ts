import { unwrap } from '@gnm/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from './client';

/** Notifications and the dashboard refresh on focus and every minute (architecture §9). */
const POLL_MS = 60_000;

export const notificationKeys = {
  list: ['me', 'notifications'] as const,
  dashboard: ['dashboard'] as const,
};

export function useNotifications() {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.list,
    refetchInterval: POLL_MS,
    queryFn: async () =>
      unwrap(await api.GET('/me/notifications', { params: { query: { limit: 30 } } })),
  });
}

export function useMarkNotificationsRead() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (which: string[] | 'all') =>
      unwrap(
        await api.POST('/me/notifications/mark-read', {
          body: which === 'all' ? { all: true } : { ids: which },
        }),
      ),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: notificationKeys.list }),
        qc.invalidateQueries({ queryKey: notificationKeys.dashboard }),
      ]),
  });
}

export function useDashboard() {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.dashboard,
    refetchInterval: POLL_MS,
    queryFn: async () => unwrap(await api.GET('/me/dashboard')),
  });
}
