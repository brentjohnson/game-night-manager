import { unwrap, type Schemas, type User } from '@gnm/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from './client';

const meKey = ['me'] as const;

/** The signed-in user. The first call also creates the account on the server. */
export function useMe(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: meKey,
    enabled,
    queryFn: async (): Promise<User> => unwrap(await api.GET('/me')),
  });
}

export function useUpdateMe() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Schemas['UpdateMeRequest']) =>
      unwrap(
        await api.PATCH('/me', {
          body: patch,
          headers: { 'Content-Type': 'application/merge-patch+json' },
        }),
      ),
    onSuccess: (user) => queryClient.setQueryData(meKey, user),
  });
}
