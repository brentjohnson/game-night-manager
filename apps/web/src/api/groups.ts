import { unwrap, type Schemas } from '@gnm/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from './client';

/** Query keys, so mutations can refresh exactly what they change. */
export const keys = {
  groups: ['groups'] as const,
  group: (id: string) => ['groups', id] as const,
  members: (id: string) => ['groups', id, 'members'] as const,
  invites: (id: string) => ['groups', id, 'invites'] as const,
  joinLinks: (id: string) => ['groups', id, 'join-links'] as const,
  myInvites: ['me', 'group-invites'] as const,
  join: (token: string) => ['join', token] as const,
};

const path = (groupId: string) => ({ params: { path: { groupId } } });

export function useMyGroups() {
  const api = useApi();
  return useQuery({
    queryKey: keys.groups,
    // The first page covers almost everyone; paging UI can come when someone needs it.
    queryFn: async () => unwrap(await api.GET('/groups', { params: { query: { limit: 100 } } })),
  });
}

/** The group plus its ETag, so edits can send If-Match. */
export function useGroup(groupId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.group(groupId),
    queryFn: async () => {
      const result = await api.GET('/groups/{groupId}', path(groupId));
      return { group: unwrap(result), etag: result.response.headers.get('etag') };
    },
  });
}

export function useMembers(groupId: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.members(groupId),
    queryFn: async () => unwrap(await api.GET('/groups/{groupId}/members', path(groupId))).items,
  });
}

export function useGroupInvites(groupId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: keys.invites(groupId),
    enabled,
    queryFn: async () => unwrap(await api.GET('/groups/{groupId}/invites', path(groupId))).items,
  });
}

export function useJoinLinks(groupId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: keys.joinLinks(groupId),
    enabled,
    queryFn: async () => unwrap(await api.GET('/groups/{groupId}/join-links', path(groupId))).items,
  });
}

export function useMyInvites() {
  const api = useApi();
  return useQuery({
    queryKey: keys.myInvites,
    queryFn: async () => unwrap(await api.GET('/me/group-invites')).items,
  });
}

export function useJoinPreview(token: string) {
  const api = useApi();
  return useQuery({
    queryKey: keys.join(token),
    retry: false,
    queryFn: async () => unwrap(await api.GET('/join/{token}', { params: { path: { token } } })),
  });
}

export function useCreateGroup() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas['CreateGroupRequest']) =>
      unwrap(await api.POST('/groups', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.groups }),
  });
}

export function useUpdateGroup(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { patch: Schemas['UpdateGroupRequest']; etag: string | null }) =>
      unwrap(
        await api.PATCH('/groups/{groupId}', {
          params: {
            path: { groupId },
            header: vars.etag ? { 'If-Match': vars.etag } : undefined,
          },
          body: vars.patch,
          headers: { 'Content-Type': 'application/merge-patch+json' },
        }),
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.groups }),
  });
}

export function useDeleteGroup(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const result = await api.DELETE('/groups/{groupId}', path(groupId));
      if (result.error) unwrap(result);
    },
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.group(groupId) });
      return qc.invalidateQueries({ queryKey: keys.groups, exact: true });
    },
  });
}

export function useTransferOwnership(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      unwrap(
        await api.POST('/groups/{groupId}/transfer-ownership', {
          ...path(groupId),
          body: { userId },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.groups }),
  });
}

export function useChangeRole(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { userId: string; role: 'admin' | 'member' }) =>
      unwrap(
        await api.PATCH('/groups/{groupId}/members/{userId}', {
          params: { path: { groupId, userId: vars.userId } },
          body: { role: vars.role },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.members(groupId) }),
  });
}

export function useRemoveMember(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      const result = await api.DELETE('/groups/{groupId}/members/{userId}', {
        params: { path: { groupId, userId } },
      });
      if (result.error) unwrap(result);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.groups }),
  });
}

/** Find a user by exact username or email, then invite them. */
export function useInviteUser(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (query: { username: string } | { email: string }) => {
      const user = unwrap(await api.GET('/users/lookup', { params: { query } }));
      return unwrap(
        await api.POST('/groups/{groupId}/invites', {
          ...path(groupId),
          body: { userId: user.id },
        }),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.invites(groupId) }),
  });
}

export function useRevokeInvite(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (inviteId: string) => {
      const result = await api.DELETE('/groups/{groupId}/invites/{inviteId}', {
        params: { path: { groupId, inviteId } },
      });
      if (result.error) unwrap(result);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.invites(groupId) }),
  });
}

export function useRespondToInvite() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { inviteId: string; accept: boolean }) => {
      const params = { params: { path: { inviteId: vars.inviteId } } };
      if (vars.accept) {
        unwrap(await api.POST('/me/group-invites/{inviteId}/accept', params));
      } else {
        const result = await api.POST('/me/group-invites/{inviteId}/decline', params);
        if (result.error) unwrap(result);
      }
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.myInvites }),
        qc.invalidateQueries({ queryKey: keys.groups, exact: true }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
      ]),
  });
}

export function useCreateJoinLink(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas['CreateJoinLinkRequest']) =>
      unwrap(await api.POST('/groups/{groupId}/join-links', { ...path(groupId), body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.joinLinks(groupId) }),
  });
}

export function useRevokeJoinLink(groupId: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (linkId: string) => {
      const result = await api.DELETE('/groups/{groupId}/join-links/{linkId}', {
        params: { path: { groupId, linkId } },
      });
      if (result.error) unwrap(result);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.joinLinks(groupId) }),
  });
}

export function useJoinGroup(token: string) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(await api.POST('/join/{token}', { params: { path: { token } } })),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.groups, exact: true }),
        qc.invalidateQueries({ queryKey: keys.myInvites }),
      ]),
  });
}
