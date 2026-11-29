import { unwrap, type GameEvent, type Schemas } from '@gnm/api-client';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useApi } from './client';

export const eventKeys = {
  list: (groupId: string, scope: 'upcoming' | 'past') =>
    ['groups', groupId, 'events', scope] as const,
  allForGroup: (groupId: string) => ['groups', groupId, 'events'] as const,
  event: (id: string) => ['events', id] as const,
  availability: (id: string) => ['events', id, 'availability'] as const,
  results: (id: string) => ['events', id, 'results'] as const,
};

const eventPath = (eventId: string) => ({ params: { path: { eventId } } });

export function useGroupEvents(groupId: string, scope: 'upcoming' | 'past') {
  const api = useApi();
  return useQuery({
    queryKey: eventKeys.list(groupId, scope),
    queryFn: async () =>
      unwrap(
        await api.GET('/groups/{groupId}/events', {
          params: { path: { groupId }, query: { scope, limit: 100 } },
        }),
      ).items,
  });
}

export function useEvent(eventId: string) {
  const api = useApi();
  return useQuery({
    queryKey: eventKeys.event(eventId),
    queryFn: async () => {
      const result = await api.GET('/events/{eventId}', eventPath(eventId));
      return { event: unwrap(result), etag: result.response.headers.get('etag') };
    },
  });
}

export function useAvailability(eventId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: eventKeys.availability(eventId),
    enabled,
    queryFn: async () =>
      unwrap(await api.GET('/events/{eventId}/availability', eventPath(eventId))),
  });
}

/** After any change, show the server's version of the event and refresh what depends on it. */
function applyEvent(qc: QueryClient, event: GameEvent) {
  qc.setQueryData(eventKeys.event(event.id), (old: { etag: string | null } | undefined) => ({
    event,
    etag: old?.etag ?? null,
  }));
  return Promise.all([
    // Also refreshes the availability matrix and vote results (same key prefix).
    qc.invalidateQueries({ queryKey: eventKeys.event(event.id) }),
    qc.invalidateQueries({ queryKey: eventKeys.allForGroup(event.groupId) }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
  ]);
}

export function useCreateEvent(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas['CreateEventRequest']) =>
      unwrap(await api.POST('/groups/{groupId}/events', { params: { path: { groupId } }, body })),
    onSuccess: (event) => applyEvent(qc, event),
  });
}

/** One hook for the event's commands that return the updated event. */
export function useEventActions(eventId: string) {
  const api = useApi();
  const qc = useQueryClient();
  const p = eventPath(eventId);
  const onSuccess = (event: GameEvent) => applyEvent(qc, event);
  const m = <V>(fn: (vars: V) => Promise<GameEvent>) => useMutation({ mutationFn: fn, onSuccess });

  return {
    publish: m(async () => unwrap(await api.POST('/events/{eventId}/publish', p))),
    cancel: m(async () => unwrap(await api.POST('/events/{eventId}/cancel', p))),
    complete: m(async () => unwrap(await api.POST('/events/{eventId}/complete', p))),
    confirmDate: m(async (dateOptionId: string) =>
      unwrap(await api.POST('/events/{eventId}/confirm-date', { ...p, body: { dateOptionId } })),
    ),
    setRsvp: m(async (rsvp: 'going' | 'maybe' | 'declined') =>
      unwrap(await api.PUT('/events/{eventId}/rsvp', { ...p, body: { rsvp } })),
    ),
    setAvailability: m(async (answers: Schemas['AvailabilityAnswer'][]) =>
      unwrap(await api.PUT('/events/{eventId}/availability', { ...p, body: { answers } })),
    ),
    replaceInvitees: m(async (userIds: string[]) =>
      unwrap(await api.PUT('/events/{eventId}/invitees', { ...p, body: { userIds } })),
    ),
    addDateOption: m(async (body: Schemas['DateOptionInput']) =>
      unwrap(await api.POST('/events/{eventId}/date-options', { ...p, body })),
    ),
    addCandidate: m(async (gameId: string) =>
      unwrap(await api.POST('/events/{eventId}/candidates', { ...p, body: { gameId } })),
    ),
    openVoting: m(async () =>
      unwrap(await api.POST('/events/{eventId}/game-selection/open-voting', p)),
    ),
    closeVoting: m(async () =>
      unwrap(await api.POST('/events/{eventId}/game-selection/close-voting', p)),
    ),
    selectGames: m(async (gameIds: string[]) =>
      unwrap(await api.PUT('/events/{eventId}/selected-games', { ...p, body: { gameIds } })),
    ),
    vote: m(async (approvedCandidateIds: string[]) =>
      unwrap(
        await api.PUT('/events/{eventId}/ballot', {
          ...p,
          body: { method: 'approval', approvedCandidateIds },
        }),
      ),
    ),
    update: m(async (vars: { patch: Schemas['UpdateEventRequest']; etag: string | null }) =>
      unwrap(
        await api.PATCH('/events/{eventId}', {
          params: { path: { eventId }, header: vars.etag ? { 'If-Match': vars.etag } : undefined },
          body: vars.patch,
          headers: { 'Content-Type': 'application/merge-patch+json' },
        }),
      ),
    ),
  };
}

export function useRemoveDateOption(eventId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (optionId: string) => {
      const result = await api.DELETE('/events/{eventId}/date-options/{optionId}', {
        params: { path: { eventId, optionId } },
      });
      if (result.error) unwrap(result);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: eventKeys.event(eventId) }),
  });
}

export function useDeleteEvent(eventId: string, groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const result = await api.DELETE('/events/{eventId}', eventPath(eventId));
      if (result.error) unwrap(result);
    },
    onSuccess: () => {
      qc.removeQueries({ queryKey: eventKeys.event(eventId) });
      return qc.invalidateQueries({ queryKey: eventKeys.allForGroup(groupId) });
    },
  });
}

export function useVoteResults(eventId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: eventKeys.results(eventId),
    enabled,
    queryFn: async () => unwrap(await api.GET('/events/{eventId}/results', eventPath(eventId))),
  });
}

export function useRemoveCandidate(eventId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (candidateId: string) => {
      const result = await api.DELETE('/events/{eventId}/candidates/{candidateId}', {
        params: { path: { eventId, candidateId } },
      });
      if (result.error) unwrap(result);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: eventKeys.event(eventId) }),
  });
}
