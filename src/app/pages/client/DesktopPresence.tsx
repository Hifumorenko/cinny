import { useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getStatus, GetStatusOK, putStatus } from 'neurone/lib/api/matrix/client/v3/presence';
import { parseMatrixResp, printMatrixError } from 'neurone/lib/matrix-request';
import { setSyncPresence } from '../../../client/sync';
import { useClient } from '../../hooks/useClient';
import { isDesktopApp } from '../../utils/systemNotifications';
import {
  createDesktopPresenceController,
  DesktopPresenceSnapshot,
} from '../../utils/desktopPresence';

export function DesktopPresence() {
  const mx = useClient();
  useEffect(() => {
    if (!isDesktopApp()) return undefined;
    const controller = createDesktopPresenceController(
      {
        setSyncPresence: (presence) => setSyncPresence(mx.requestAuthJSON, presence),
        getPresence: async () => {
          const response = await mx.requestAuthJSON(
            getStatus({ pathParams: { userId: mx.session.userId } })
          );
          const [error, result] = await parseMatrixResp<GetStatusOK>(response);
          if (error) throw new Error(printMatrixError(error));
          return result;
        },
        setPresence: async (options) => {
          const response = await mx.requestAuthJSON(
            putStatus({ pathParams: { userId: mx.session.userId }, body: options })
          );
          const [error] = await parseMatrixResp(response);
          if (error) throw new Error(printMatrixError(error));
        },
      },
      console.error
    );
    // Subscribe before taking a snapshot; revision numbers reject a stale
    // response if a newer window event arrives while invoke() is pending.
    const listener = listen<DesktopPresenceSnapshot>('desktop-presence-changed', ({ payload }) => {
      controller.update(payload);
    });
    listener
      .then(() => invoke<DesktopPresenceSnapshot>('get_desktop_presence'))
      .then((snapshot) => controller.update(snapshot))
      .catch(console.error);
    return () => {
      controller.dispose();
      listener.then((unlisten) => unlisten()).catch(console.error);
    };
  }, [mx]);
  return null;
}
