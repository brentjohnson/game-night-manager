import { unwrap, type Schemas } from '@gnm/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useApi } from './client';

/** The value, once it has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function useGameSearch(text: string) {
  const api = useApi();
  const query = useDebounced(text.trim());
  return useQuery({
    queryKey: ['games', 'search', query],
    enabled: query.length >= 2,
    staleTime: 60_000,
    queryFn: async () =>
      unwrap(await api.GET('/games', { params: { query: { query, limit: 10 } } })).items,
  });
}

export function useCreateCustomGame() {
  const api = useApi();
  return useMutation({
    mutationFn: async (body: Schemas['CreateCustomGameRequest']) =>
      unwrap(await api.POST('/games', { body })),
  });
}
