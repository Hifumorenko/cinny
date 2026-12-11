import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { listen } from '@tauri-apps/api/event';
import { PushRules, MessageEventWithoutRoomId } from 'neurone/lib/api/types';
import { createSerialTaskQueue } from '../../utils/serialTasks';
import { ThreadId } from '../../../types/matrix/room';
import { getThreadId } from '../../utils/room';
import { parseIgnoreUsersContent } from '../../hooks/useIgnoredUsers';
import { useClient } from '../../hooks/useClient';
import { useSetting } from '../../state/hooks/settings';
import { useNotificationPermission } from '../../hooks/usePermission';
import { useSelectedRoom } from '../../hooks/router/useSelectedRoom';
import { useInboxNotificationsSelected } from '../../hooks/router/useInbox';
import { useRoomNavigate } from '../../hooks/useRoomNavigate';
import { useSound } from '../../hooks/useSound';
import { NotificationCooldown, receiptCoversNotification } from '../../utils/notificationCooldown';
import { shouldNotifyMessage } from '../../utils/messageNotifications';
import { countNewInvitations } from '../../utils/invitationNotifications';
import {
  canShowSystemNotification,
  DesktopNotificationTarget,
  isDesktopApp,
  showSystemNotification,
} from '../../utils/systemNotifications';
import { getInboxInvitesPath } from '../pathUtils';
import { getJoinRoomMemberId, getJoinRoomStateId } from '../../../client/storage/collections';
import { EventDecryptionSuccess } from '../../../client/decryption';
import { mxcToHttp } from '../../../client/mxcToHttp';
import { rContent } from '../../../client/reader';
import NotificationSound from '../../../../public/sound/notification.ogg';
import InviteSound from '../../../../public/sound/invite.ogg';

export function ForkNotifications() {
  const ct = useClient();
  const navigate = useNavigate();
  const { navigateRoom } = useRoomNavigate();
  const [desktop] = useSetting('showNotifications');
  const [audio] = useSetting('isNotificationSounds');
  const permission = useNotificationPermission();
  const selectedRoom = useSelectedRoom();
  const inbox = useInboxNotificationsSelected();
  const { play } = useSound(NotificationSound);
  const { play: playInvite } = useSound(InviteSound);
  const latest = useRef({
    desktop,
    audio,
    permission,
    selectedRoom,
    inbox,
    navigate,
    navigateRoom,
    play,
    playInvite,
  });
  latest.current = {
    desktop,
    audio,
    permission,
    selectedRoom,
    inbox,
    navigate,
    navigateRoom,
    play,
    playInvite,
  };

  useEffect(() => {
    let active = true;
    const enqueueNotification = createSerialTaskQueue<string>();
    const cooldown = new NotificationCooldown();
    const seen = new Set<string>();
    const positions = new Map<string, number>();
    let nextPosition = 0;
    const latestByRoom = new Map<string, { eventId: string; position: number; threadId: string }>();
    const popups = new Map<string, Notification>();
    const pending = new Map<string, () => void>();
    const readReceipts = new Map(
      ct.userReadReceipt.read.map((receipt) => [receipt.id, receipt.eventId])
    );
    const roomVisible = (roomId: string) =>
      document.visibilityState === 'visible' &&
      document.hasFocus() &&
      (latest.current.selectedRoom === roomId || latest.current.inbox);

    const notify = async (roomId: string, wireEvent: MessageEventWithoutRoomId) => {
      if (
        !active ||
        seen.has(wireEvent.event_id) ||
        roomVisible(roomId) ||
        !ct.rooms.join.read.includes(roomId) ||
        ct.spaceRooms.read.has(roomId)
      )
        return;
      if ('state_key' in wireEvent) return;
      const event = await ct.decryption.tryDecryptEvent(roomId, wireEvent);
      if (!active) return;
      if (event.type === 'm.room.encrypted') {
        if (!pending.has(event.event_id)) {
          const encrypted = ct.decryption.decryptableMessageEvent(roomId, wireEvent);
          const unsubscribe = encrypted.decryption.subscribe((result) => {
            if (result instanceof EventDecryptionSuccess) {
              pending.get(event.event_id)?.();
              pending.delete(event.event_id);
              enqueueNotification(roomId, () =>
                notify(roomId, result.event as MessageEventWithoutRoomId)
              ).catch(console.error);
            }
          });
          pending.set(event.event_id, unsubscribe);
          const current = encrypted.decryption.read;
          if (current instanceof EventDecryptionSuccess) {
            unsubscribe();
            pending.delete(event.event_id);
            enqueueNotification(roomId, () =>
              notify(roomId, current.event as MessageEventWithoutRoomId)
            ).catch(console.error);
          }
        }
        return;
      }
      if (event.type !== 'm.room.message' && event.type !== 'm.sticker') return;
      if (event.sender === ct.session.userId) return;
      const [rulesObj, ownMember, senderMember, powerObj, ignoredObj] = await Promise.all([
        ct.storage.accountData.read.get('m.push_rules'),
        ct.storage.joinRoomMember.read.get(getJoinRoomMemberId(roomId, ct.session.userId)),
        ct.storage.joinRoomMember.read.get(getJoinRoomMemberId(roomId, event.sender)),
        ct.storage.joinRoomState.read.get(getJoinRoomStateId(roomId, 'm.room.power_levels', '')),
        ct.storage.accountData.read.get('m.ignored_user_list'),
      ]);
      if (!active) return;
      if (parseIgnoreUsersContent(ignoredObj?.event.content).includes(event.sender)) return;
      const own = ownMember?.event.content as { displayname?: string } | undefined;
      const sender = senderMember?.event.content as
        | { displayname?: string; avatar_url?: string }
        | undefined;
      const power = powerObj?.event.content as
        | {
            users?: Record<string, number>;
            users_default?: number;
            notifications?: Record<string, number>;
          }
        | undefined;
      if (
        !shouldNotifyMessage(
          rulesObj?.event.content as PushRules | undefined,
          { ...event, room_id: roomId },
          {
            userId: ct.session.userId,
            displayName: own?.displayname,
            memberCount: ct.roomToSummary.read.get(roomId)?.['m.joined_member_count'],
            senderPower: ct.roomToCreators.read.get(roomId)?.has(event.sender)
              ? Infinity
              : power?.users?.[event.sender] ?? power?.users_default,
            notificationPower: power?.notifications,
          }
        )
      )
        return;
      const threadId = getThreadId(event as MessageEventWithoutRoomId) ?? ThreadId.Main;
      const position = positions.get(event.event_id);
      const alreadyRead = () =>
        ct.userReadReceipt.read.some(
          (receipt) =>
            receipt.roomId === roomId &&
            receipt.threadId === threadId &&
            (receipt.eventId === event.event_id ||
              (position !== undefined && (positions.get(receipt.eventId) ?? -Infinity) >= position))
        );
      if (alreadyRead()) return;
      if ((latestByRoom.get(roomId)?.position ?? -1) > (position ?? nextPosition)) return;
      seen.add(event.event_id);
      if (seen.size > 2000) {
        const oldest = seen.values().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      if (!active || roomVisible(roomId)) return;
      const target: DesktopNotificationTarget = { kind: 'room', roomId, eventId: event.event_id };
      const settings = latest.current;
      const popup =
        settings.desktop && settings.permission === 'granted' && canShowSystemNotification(target);
      latestByRoom.set(roomId, {
        eventId: event.event_id,
        position: positions.get(event.event_id) ?? nextPosition,
        threadId,
      });
      if ((!popup && !settings.audio) || !cooldown.take(roomId, event.event_id)) return;
      const token = cooldown.tokenFor(roomId);
      if (settings.audio) settings.play();
      if (popup) {
        const avatar = sender?.avatar_url
          ? mxcToHttp(ct.session.baseUrl, sender.avatar_url).thumbnail({
              width: 96,
              height: 96,
              method: 'crop',
            })
          : undefined;
        const name = sender?.displayname ?? event.sender;
        const body =
          rContent.body(rContent.newContent(event.content) ?? event.content) ??
          (event.type === 'm.sticker' ? 'Sticker' : 'New message');
        const notification = await showSystemNotification(
          ct.roomToName.read.get(roomId) ?? 'New message',
          {
            body: `${name}: ${body}`,
            icon: avatar,
            tag: `cinny-${ct.session.userId}-${roomId}`,
            silent: true,
          },
          () => latest.current.navigateRoom(roomId, event.event_id),
          target,
          () =>
            active &&
            latest.current.desktop &&
            latest.current.permission === 'granted' &&
            cooldown.tokenFor(roomId) === token &&
            !roomVisible(roomId) &&
            !alreadyRead() &&
            ct.rooms.join.read.includes(roomId),
          () => {
            if (!settings.audio) cooldown.release(roomId, token);
          }
        );
        if (!active) notification?.close();
        else if (notification) {
          popups.get(roomId)?.close();
          popups.set(roomId, notification);
        }
      }
    };

    const queueNotification = (roomId: string, wireEvent: MessageEventWithoutRoomId) => {
      if (!positions.has(wireEvent.event_id)) {
        positions.set(wireEvent.event_id, nextPosition);
        nextPosition += 1;
      }
      if (positions.size > 2000) {
        const oldest = positions.keys().next().value;
        if (oldest !== undefined) positions.delete(oldest);
      }

      return enqueueNotification(roomId, () => notify(roomId, wireEvent));
    };

    const unsubscribeSync = ct.sync.processed.subscribe((value) => {
      Object.entries(value.rooms?.join ?? {}).forEach(([roomId, room]) => {
        room.timeline?.events?.forEach((event) =>
          queueNotification(roomId, event as MessageEventWithoutRoomId).catch(console.error)
        );
      });
    });
    const unsubscribeReceipts = ct.userReadReceipt.subscribe((receipts) => {
      receipts.forEach((receipt) => {
        if (readReceipts.get(receipt.id) === receipt.eventId) return;
        readReceipts.set(receipt.id, receipt.eventId);
        const latestEvent = latestByRoom.get(receipt.roomId);
        if (latestEvent && latestEvent.threadId !== receipt.threadId) return;
        if (
          !receiptCoversNotification(latestEvent, receipt.eventId, positions.get(receipt.eventId))
        )
          return;
        cooldown.reset(receipt.roomId);
        latestByRoom.delete(receipt.roomId);
        popups.get(receipt.roomId)?.close();
        popups.delete(receipt.roomId);
      });
    });
    let invites = ct.rooms.invite.read;
    const unsubscribeInvites = ct.rooms.invite.subscribe((current) => {
      const count = countNewInvitations(invites, current);
      invites = current;
      if (!count || ct.firstSync.read) return;
      if (latest.current.audio) latest.current.playInvite();
      if (latest.current.desktop && latest.current.permission === 'granted')
        showSystemNotification(
          'Invitation',
          { body: `You have ${count} new invitation request.`, silent: true },
          () => latest.current.navigate(getInboxInvitesPath()),
          { kind: 'invites' }
        ).catch(console.error);
    });
    const listener = isDesktopApp()
      ? listen<DesktopNotificationTarget>('desktop-notification-clicked', ({ payload }) => {
          if (!active) return;
          if (payload.kind === 'invites') latest.current.navigate(getInboxInvitesPath());
          if (payload.kind === 'room') latest.current.navigateRoom(payload.roomId, payload.eventId);
        })
      : undefined;
    return () => {
      active = false;
      unsubscribeSync();
      unsubscribeReceipts();
      unsubscribeInvites();
      pending.forEach((unsubscribe) => unsubscribe());
      popups.forEach((notification) => notification.close());
      listener?.then((unsubscribe) => unsubscribe()).catch(console.error);
    };
  }, [ct]);
  return null;
}
