import { unwrap, type Play, type Schemas } from '@gnm/api-client';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useApi } from './client';
import { eventKeys } from './events';

export const playKeys = {
  allForGroup: (groupId: string) => ['groups', groupId, 'plays'] as const,
  list: (groupId: string, eventId?: string) =>
    ['groups', groupId, 'plays', eventId ?? 'all'] as const,
  play: (id: string) => ['plays', id] as const,
};

const playPath = (playId: string) => ({ params: { path: { playId } } });

export function useGroupPlays(groupId: string, eventId?: string) {
  const api = useApi();
  return useQuery({
    queryKey: playKeys.list(groupId, eventId),
    queryFn: async () =>
      unwrap(
        await api.GET('/groups/{groupId}/plays', {
          params: { path: { groupId }, query: { eventId, limit: 50 } },
        }),
      ).items,
  });
}

export function usePlay(playId: string) {
  const api = useApi();
  return useQuery({
    queryKey: playKeys.play(playId),
    queryFn: async () => {
      const result = await api.GET('/plays/{playId}', playPath(playId));
      return { play: unwrap(result), etag: result.response.headers.get('etag') };
    },
  });
}

/** Lists, the play itself, and the game night (logging can complete it) all refresh. */
function refreshAfter(qc: QueryClient, play: Pick<Play, 'id' | 'groupId' | 'event'>) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: playKeys.allForGroup(play.groupId) }),
    qc.invalidateQueries({ queryKey: playKeys.play(play.id) }),
    play.event && qc.invalidateQueries({ queryKey: eventKeys.event(play.event.id) }),
    qc.invalidateQueries({ queryKey: eventKeys.allForGroup(play.groupId) }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
  ]);
}

export function useLogPlay(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas['LogPlayRequest']) =>
      unwrap(await api.POST('/groups/{groupId}/plays', { params: { path: { groupId } }, body })),
    onSuccess: (play) => refreshAfter(qc, play),
  });
}

export function useUpdatePlay(playId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { body: Schemas['UpdatePlayRequest']; etag: string | null }) =>
      unwrap(
        await api.PATCH('/plays/{playId}', {
          params: {
            path: { playId },
            header: vars.etag ? { 'If-Match': vars.etag } : undefined,
          },
          body: vars.body,
        }),
      ),
    onSuccess: (play) => refreshAfter(qc, play),
  });
}

export function useDeletePlay(play: Pick<Play, 'id' | 'groupId' | 'event'>) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const result = await api.DELETE('/plays/{playId}', playPath(play.id));
      if (result.error) unwrap(result);
    },
    onSuccess: () => {
      qc.removeQueries({ queryKey: playKeys.play(play.id) });
      return refreshAfter(qc, play);
    },
  });
}
