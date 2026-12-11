import { useQuery } from '@tanstack/react-query';
/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

import { useMemo } from 'react';
import { getStatus, GetStatusOK } from 'neurone/lib/api/matrix/client/v3/presence';
import { parseMatrixResp } from 'neurone/lib/matrix-request';
import { Presence } from 'neurone/lib/api/types';
import { useClient } from './useClient';
import { useObservableValuePromise } from './useObservableValue';
import { PresenceObject } from '../../client/storage/collections';

export type UserPresence = {
  presence: Presence;
  status?: string;
  active: boolean;
  lastActiveTs?: number;
};

const getUserPresence = (user: PresenceObject): UserPresence => ({
  presence: user.presence ?? 'offline',
  status: user.content.status_msg ?? undefined,
  active: user.content.currently_active ?? false,
  lastActiveTs: user.content.last_active_ago,
});

export const useUserPresence = (userId: string): UserPresence | undefined => {
  const ct = useClient();
  const presencePromise = useMemo(
    () => ct.storage.presence.observableRead.get(userId),
    [ct, userId]
  );
  const presenceResult = useObservableValuePromise(presencePromise);
  const presenceObj = presenceResult.value;

  const fallback = useQuery({
    queryKey: ['presence-fallback', ct.session.baseUrl, ct.session.userId, userId],
    enabled: !!userId && !presenceResult.pending && !presenceObj,
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }): Promise<UserPresence | null> => {
      const response = await ct.requestAuthJSON(getStatus({ pathParams: { userId } }), signal);
      const [error, result] = await parseMatrixResp<GetStatusOK>(response);
      if (error || !result.presence) return null;
      return getUserPresence({ id: userId, presence: result.presence, content: result });
    },
  });
  // HTTP fallback data stays separate so a delayed response cannot overwrite live sync state.
  if (presenceObj) return getUserPresence(presenceObj);
  return fallback.data ?? { presence: 'offline', active: false };
};

export const usePresenceLabel = (): Record<Presence, string> =>
  useMemo(
    () => ({
      online: 'Online',
      unavailable: 'Idle-Busy',
      offline: 'Offline',
    }),
    []
  );
