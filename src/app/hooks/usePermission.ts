/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

import { useEffect, useState } from 'react';
import { getSystemNotificationPermission } from '../utils/systemNotifications';

export function useNotificationPermission(): PermissionState {
  const [permission, setPermission] = useState<PermissionState>('prompt');

  useEffect(() => {
    let disposed = false;
    let revision = 0;
    const refresh = () => {
      revision += 1;
      const requestRevision = revision;
      getSystemNotificationPermission()
        .then((state) => {
          if (!disposed && requestRevision === revision) setPermission(state);
        })
        .catch(() => {
          if (!disposed && requestRevision === revision) setPermission('denied');
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('notification-permission-change', refresh);
    return () => {
      disposed = true;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('notification-permission-change', refresh);
    };
  }, []);

  return permission;
}

export const getNotificationState = (): PermissionState => {
  if ('Notification' in window) {
    if (window.Notification.permission === 'default') {
      return 'prompt';
    }

    return window.Notification.permission;
  }

  return 'denied';
};

export function usePermissionState(name: PermissionName, initialValue: PermissionState = 'prompt') {
  const [permissionState, setPermissionState] = useState<PermissionState>(initialValue);

  useEffect(() => {
    let permissionStatus: PermissionStatus;

    function handlePermissionChange(this: PermissionStatus) {
      setPermissionState(this.state);
    }

    navigator.permissions
      .query({ name })
      .then((permStatus: PermissionStatus) => {
        permissionStatus = permStatus;
        handlePermissionChange.apply(permStatus);
        permStatus.addEventListener('change', handlePermissionChange);
      })
      .catch(() => {
        // Silence error since FF doesn't support microphone permission
      });

    return () => {
      permissionStatus?.removeEventListener('change', handlePermissionChange);
    };
  }, [name]);

  return permissionState;
}
