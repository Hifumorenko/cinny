/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

/* eslint-disable jsx-a11y/media-has-caption */
import React, { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  register as registerGlobalShortcut,
  unregister as unregisterGlobalShortcut,
} from '@tauri-apps/plugin-global-shortcut';
import { listen } from '@tauri-apps/api/event';
import { useAtomValue, useSetAtom } from 'jotai';
import FocusTrap from 'focus-trap-react';
import {
  Avatar,
  Box,
  Button,
  color,
  config,
  Dialog,
  Icon,
  Icons,
  Overlay,
  OverlayBackdrop,
  OverlayCenter,
  Text,
  toRem,
} from 'folds';
import { putSend } from 'neurone/lib/api/matrix/client/v3/rooms';
import { roomTimeline } from 'neurone/lib/utils/sync/v3/join';
import { ClientEventWithoutRoomId } from 'neurone/lib/api/types';
import { ObjectReader } from 'neurone/lib/utils';
import { createShortcutBindings } from '../utils/shortcutBindings';
import { isNonCharacterKey, mouseButtonCode } from '../utils/keyboard';
import { useSetting } from '../state/hooks/settings';
import { CallControl } from '../plugins/call/CallControl';
import {
  CallEmbedContextProvider,
  CallEmbedRefContextProvider,
  useCallHangupEvent,
  useCallJoined,
  useCallThemeSync,
  useCallMemberSoundSync,
  useCallStart,
} from '../hooks/useCallEmbed';
import { callChatAtom, callEmbedAtom } from '../state/callEmbed';
import { CallEmbed } from '../plugins/call';
import { useSelectedRoom } from '../hooks/router/useSelectedRoom';
import { ScreenSize, useScreenSizeContext } from '../hooks/useScreenSize';
import CallSound from '../../../public/sound/call.ogg';
import { useCallMembersChange, useCallSession } from '../hooks/useCall';
import { mDirectAtom } from '../state/mDirectList';
import { useMediaAuthentication } from '../hooks/useMediaAuthentication';
import { RoomAvatar, RoomIcon } from './room-avatar';
import { useRoomNavigate } from '../hooks/useRoomNavigate';
import { CallEventType, MessageEvent, StateEvent, StateEventType } from '../../types/matrix/room';
import { useLivekitSupport } from '../hooks/useLivekitSupport';
import { CallAvatarAnimation } from '../styles/Animations.css';
import { webRTCSupported } from '../utils/rtc';
import { useClient } from '../hooks/useClient';
import { useGetRoomName } from '../hooks/storage/useGetRoomName';
import { useRoomHeroes } from '../hooks/storage/useRoomHeros';
import { useGetRoomAvatar } from '../hooks/storage/useGetRoomAvatar';
import { mxcToHttp } from '../../client/mxcToHttp';
import { RelationType } from '../../types/matrix/common';
import { ensureEncryptionSession } from '../hooks/useEnsureRoomEncryptionSession';
import { SyncValue } from '../../client/sync';
import { isCallRoom } from '../utils/room';
import { reference } from '../../client/room/relations';
import { rContent, rMentions, rRelatesTo } from '../../client/reader';
import { getJoinRoomStateId } from '../../client/storage/collections';
import { getPowerLevels } from '../hooks/usePowerLevels';
import { getRoomPermissionsAPI } from '../hooks/useRoomPermissions';

type IncomingCallInfo = {
  roomId: string;
  sender: string;
  senderTs: number;
  lifetime: number;
  intent?: string;
  silent?: boolean;
  refEventId: string;
};
type IncomingCallProps = {
  dm: boolean;
  info: IncomingCallInfo;
  onIgnore: () => void;
  onAnswer: (roomId: string, video: boolean) => void;
  onReject: (roomId: string, eventId: string) => void;
};
function IncomingCall({ dm, info, onIgnore, onAnswer, onReject }: IncomingCallProps) {
  const ct = useClient();
  const useAuthentication = useMediaAuthentication();
  const livekitSupported = useLivekitSupport();
  const rtcSupported = webRTCSupported();
  const canAnswer = livekitSupported && rtcSupported;
  const { roomId } = info;

  const audioRef = useRef<HTMLAudioElement>(null);

  const getRoomHeroes = useRoomHeroes();
  const getRoomName = useGetRoomName(getRoomHeroes);
  const getRoomAvatar = useGetRoomAvatar(getRoomHeroes);

  const roomName = getRoomName(roomId);
  const roomAvatar = getRoomAvatar(roomId);

  const avatarUrl = roomAvatar
    ? mxcToHttp(ct.session.baseUrl, roomAvatar, useAuthentication).thumbnail({
        width: 96,
        height: 96,
        method: 'crop',
      })
    : undefined;

  const session = useCallSession(roomId);
  useCallMembersChange(
    session,
    useCallback(
      (members) => {
        if (members.length === 0) {
          onIgnore();
        }
      },
      [onIgnore]
    )
  );

  const playSound = useCallback(() => {
    const audioElement = audioRef.current;
    audioElement?.play();
  }, []);

  useEffect(() => {
    if (!info.silent) {
      playSound();
    }
  }, [playSound, info.silent]);

  return (
    <>
      <Overlay open backdrop={<OverlayBackdrop />}>
        <OverlayCenter>
          <FocusTrap
            focusTrapOptions={{
              initialFocus: false,
              onDeactivate: () => onIgnore(),
              clickOutsideDeactivates: false,
              escapeDeactivates: false,
            }}
          >
            <Dialog style={{ maxWidth: toRem(324) }}>
              <Box style={{ padding: config.space.S400 }} direction="Column" gap="700">
                <Text size="T200" align="Center">
                  {info.sender}
                </Text>
                <Box direction="Column" gap="500" alignItems="Center">
                  <Box shrink="No">
                    <Avatar size="500" className={CallAvatarAnimation}>
                      <RoomAvatar
                        roomId={roomId}
                        src={avatarUrl}
                        alt={roomName}
                        renderFallback={() => (
                          <RoomIcon
                            roomType={ct.roomToType.read.get(roomId)}
                            size="400"
                            joinRule={ct.roomToJoinRule.read.get(roomId)}
                            filled
                          />
                        )}
                      />
                    </Avatar>
                  </Box>
                  <Box grow="Yes" direction="Column" gap="100" alignItems="Center">
                    <Text size="H3" align="Center" truncate>
                      {roomName}
                    </Text>
                    <Text size="T300" align="Center">
                      Incoming Call
                    </Text>
                  </Box>
                </Box>
                {!livekitSupported && (
                  <Text
                    style={{ margin: 'auto', color: color.Critical.Main }}
                    size="L400"
                    align="Center"
                  >
                    Your homeserver does not support calling.
                  </Text>
                )}
                {!webRTCSupported && (
                  <Text
                    style={{ margin: 'auto', color: color.Critical.Main }}
                    size="L400"
                    align="Center"
                  >
                    Your browser does not support WebRTC, which is required for calling.
                  </Text>
                )}
                <Box direction="Column" gap="300">
                  <Button
                    style={{ flexGrow: 1 }}
                    variant="Success"
                    size="400"
                    radii="400"
                    onClick={() => onAnswer(roomId, info.intent === 'video')}
                    before={
                      <Icon
                        size="200"
                        src={info.intent === 'video' ? Icons.VideoCamera : Icons.Phone}
                        filled
                      />
                    }
                    disabled={!canAnswer}
                  >
                    <Text as="span" size="B400">
                      Answer
                    </Text>
                  </Button>
                  <Button
                    style={{ flexGrow: 1 }}
                    variant="Success"
                    fill="Soft"
                    size="400"
                    radii="400"
                    onClick={() => (dm ? onReject(roomId, info.refEventId) : onIgnore())}
                    before={<Icon size="200" src={Icons.Cross} filled />}
                  >
                    <Text as="span" size="B400">
                      {dm ? 'Reject' : 'Ignore'}
                    </Text>
                  </Button>
                </Box>
              </Box>
            </Dialog>
          </FocusTrap>
        </OverlayCenter>
      </Overlay>
      <audio ref={audioRef} loop style={{ display: 'none' }}>
        <source src={CallSound} type="audio/ogg" />
      </audio>
    </>
  );
}

type IncomingCallListenerProps = {
  callEmbed?: CallEmbed;
  joined?: boolean;
};
function IncomingCallListener({ callEmbed, joined }: IncomingCallListenerProps) {
  const ct = useClient();
  const directs = useAtomValue(mDirectAtom);
  const { navigateRoom } = useRoomNavigate();

  const [callInfo, setCallInfo] = useState<IncomingCallInfo>();
  const dm = callInfo ? directs.has(callInfo.roomId) : false;
  const startCall = useCallStart();

  const handleReferenceEvent = useCallback(
    async (roomId: string, event: ClientEventWithoutRoomId) => {
      let targetEvent = event;

      if (ct.encryptedRooms.read.has(roomId) && event.type === MessageEvent.RoomMessageEncrypted) {
        targetEvent = await ct.decryption.tryDecryptEvent(roomId, event);
      }

      if (
        targetEvent.type !== CallEventType.RTCInvite ||
        targetEvent.sender === ct.session.userId
      ) {
        return;
      }

      const { sender, content } = targetEvent;

      const senderTs = ObjectReader.number(content, 'sender_ts') ?? targetEvent.origin_server_ts;
      const lifetime = Math.min(ObjectReader.number(content, 'lifetime') ?? 120000, 120000);

      const refEventId = rRelatesTo.eventId(rContent.relatesTo(content));

      const mention =
        rMentions.room(rContent.mentions(content)) ||
        rMentions.userIds(rContent.mentions(content))?.includes(ct.session.userId);

      if (!refEventId || !mention || Date.now() >= senderTs + lifetime) {
        return;
      }

      const powerLevelsObj = await ct.storage.joinRoomState.read.get(
        getJoinRoomStateId(roomId, StateEventType.RoomPowerLevels, '')
      );
      if (!powerLevelsObj) return;
      const powerLevels = getPowerLevels(powerLevelsObj);
      const creators = ct.roomToCreators.read.get(roomId);
      const permissions = getRoomPermissionsAPI(creators, powerLevels);

      const hasCallPermission = permissions.stateEvent(
        StateEvent.GroupCallMemberPrefix,
        ct.session.userId
      );
      if (!hasCallPermission) return;

      const info: IncomingCallInfo = {
        roomId,
        sender,
        senderTs,
        lifetime,
        intent: ObjectReader.string(content, 'm.call.intent'),
        silent: !ct.directRooms.read.has(roomId),
        refEventId,
      };

      setCallInfo((currentInfo) => {
        if (currentInfo) return currentInfo;
        return info;
      });
    },
    [ct]
  );

  useEffect(() => {
    const unsub = ct.sync.observable.subscribe(async (syncValue: SyncValue) => {
      const [, data] = syncValue ?? [];
      if (!data) return;

      Object.keys(data.rooms?.join ?? {}).forEach(async (roomId) => {
        if (isCallRoom(ct.roomToType.read.get(roomId))) return;

        const joinedRoom = data.rooms?.join?.[roomId];
        if (!joinedRoom) return;

        const timelineEvents = roomTimeline(joinedRoom);
        Array.from(timelineEvents)
          .reverse()
          .forEach((event) => {
            if (reference(event)) handleReferenceEvent(roomId, event);
          });
      });
    });
    return () => {
      unsub();
    };
  }, [ct, handleReferenceEvent]);

  const handleIgnore = useCallback(() => {
    setCallInfo(undefined);
  }, []);

  const handleReject = useCallback(
    async (roomId: string, eventId: string) => {
      setCallInfo(undefined);
      const content = {
        'm.relates_to': {
          rel_type: RelationType.Reference,
          event_id: eventId,
        },
      };

      let encContent: object | undefined;
      if (ct.encryptedRooms.read.has(roomId)) {
        await ensureEncryptionSession(ct, roomId);

        const encStr = await ct.machine.roomEncryption.encryptMessageEvent(
          roomId,
          CallEventType.RTCDecline,
          content
        );
        encContent = JSON.parse(encStr);
      }

      ct.requestAuthJSON(
        putSend({
          pathParams: {
            roomId,
            eventType: encContent ? MessageEvent.RoomMessageEncrypted : CallEventType.RTCDecline,
            txnId: ct.getTxnId(),
          },
          body: encContent ?? content,
        })
      );
    },
    [ct]
  );

  const handleAnswer = useCallback(
    (roomId: string, video: boolean) => {
      startCall(roomId, { microphone: true, video, sound: true });
      setCallInfo(undefined);
      navigateRoom(roomId);
    },
    [startCall, navigateRoom]
  );

  if (callInfo && callEmbed?.roomId === callInfo.roomId) {
    return null;
  }
  return !joined && callInfo ? (
    <IncomingCall
      dm={dm}
      info={callInfo}
      onIgnore={handleIgnore}
      onAnswer={handleAnswer}
      onReject={handleReject}
    />
  ) : null;
}

function CallUtils({ embed }: { embed: CallEmbed }) {
  const setCallEmbed = useSetAtom(callEmbedAtom);

  useCallMemberSoundSync(embed);
  useCallThemeSync(embed);
  useCallHangupEvent(
    embed,
    useCallback(() => {
      setCallEmbed(undefined);
    }, [setCallEmbed])
  );

  return null;
}

let pushToTalkAudioContext: AudioContext | undefined;

function playPushToTalkCue(active: boolean) {
  const AudioContextClass = window.AudioContext;
  if (!AudioContextClass) return;

  const audioContext = pushToTalkAudioContext ?? new AudioContextClass();
  pushToTalkAudioContext = audioContext;
  if (audioContext.state === 'suspended') audioContext.resume().catch(() => undefined);

  const startAt = audioContext.currentTime;
  const frequencies = active ? [440, 660] : [440, 330];
  frequencies.forEach((frequency, index) => {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const noteStart = startAt + index * 0.055;
    const noteEnd = noteStart + 0.075;

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, noteStart);
    gain.gain.setValueAtTime(0, noteStart);
    gain.gain.linearRampToValueAtTime(0.08, noteStart + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, noteEnd);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(noteStart);
    oscillator.stop(noteEnd);
  });
}

// Bound keys/mouse buttons must be captured app-wide, not just while a call is
// joined - otherwise e.g. a mouse button bound to push-to-talk still triggers
// the browser/webview's native "navigate back" action whenever no call is active.
function browserCodeToGlobalShortcut(code: string): string | undefined {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(code)) return code;

  return {
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Backspace: 'Backspace',
    Enter: 'Enter',
    Escape: 'Escape',
    Space: 'Space',
    Tab: 'Tab',
  }[code];
}

function isDesktopApp(): boolean {
  if (isTauri()) return true;

  // Release assets are deliberately served by tauri-plugin-localhost and the
  // main webview is therefore classified as an external URL. Tauri's injected
  // `isTauri` marker is not reliable for that webview, although IPC is enabled
  // for this exact origin in the desktop capability.
  return (
    window.location.protocol === 'http:' &&
    window.location.hostname === 'localhost' &&
    window.location.port === '44548'
  );
}

const bindGlobalShortcut = createShortcutBindings(
  registerGlobalShortcut,
  unregisterGlobalShortcut,
  console.error
);

function usePushToTalk(control: CallControl | undefined) {
  const screenSize = useScreenSizeContext();
  const [pushToTalk] = useSetting('pushToTalk');
  const [pushToTalkKeys] = useSetting('pushToTalkKeys');
  const effectivePushToTalk = screenSize !== ScreenSize.Mobile && pushToTalk;
  const desktop = isDesktopApp();

  const pressedBindsRef = useRef<Set<string>>(new Set());
  const controlRef = useRef(control);
  controlRef.current = control;

  useEffect(() => {
    controlRef.current?.setPushToTalk(effectivePushToTalk);
  }, [control, effectivePushToTalk]);

  useEffect(() => {
    if (!effectivePushToTalk || pushToTalkKeys.length === 0) return undefined;

    const isTyping = (evt: KeyboardEvent) => {
      if (isNonCharacterKey(evt.code)) return false;
      const activeEl = document.activeElement;
      return activeEl
        ? activeEl.nodeName.toLowerCase() === 'input' ||
            activeEl.nodeName.toLowerCase() === 'textarea' ||
            activeEl.getAttribute('contenteditable') === 'true'
        : false;
    };

    const setBindPressed = (code: string, pressed: boolean) => {
      const wasPressed = pressedBindsRef.current.size > 0;
      if (pressed) pressedBindsRef.current.add(code);
      else pressedBindsRef.current.delete(code);
      const isPressed = pressedBindsRef.current.size > 0;
      const currentControl = controlRef.current;
      currentControl?.setPushToTalkKeyPressed(isPressed);
      if (currentControl?.microphone && wasPressed !== isPressed) {
        playPushToTalkCue(isPressed);
      }
    };

    const releaseAll = () => {
      if (pressedBindsRef.current.size === 0) return;
      pressedBindsRef.current.clear();
      const currentControl = controlRef.current;
      currentControl?.setPushToTalkKeyPressed(false);
      if (currentControl?.microphone) playPushToTalkCue(false);
    };

    const handleKeyDown = (evt: KeyboardEvent) => {
      if (!pushToTalkKeys.includes(evt.code) || isTyping(evt)) return;
      evt.preventDefault();
      setBindPressed(evt.code, true);
    };

    const handleKeyUp = (evt: KeyboardEvent) => {
      if (!pushToTalkKeys.includes(evt.code)) return;
      evt.preventDefault();
      setBindPressed(evt.code, false);
    };

    // Bound mouse buttons must always be suppressed, including the "back"/
    // "forward" side buttons (button 3/4), which the webview otherwise
    // handles as page navigation before any other JS sees the click.
    const handleMouseDown = (evt: MouseEvent) => {
      const code = mouseButtonCode(evt.button);
      if (!pushToTalkKeys.includes(code)) return;
      evt.preventDefault();
      setBindPressed(code, true);
    };

    const handleMouseUp = (evt: MouseEvent) => {
      const code = mouseButtonCode(evt.button);
      if (!pushToTalkKeys.includes(code)) return;
      evt.preventDefault();
      setBindPressed(code, false);
    };

    const handleAuxClick = (evt: MouseEvent) => {
      const code = mouseButtonCode(evt.button);
      if (!pushToTalkKeys.includes(code)) return;
      evt.preventDefault();
    };

    const handleVisibilityChange = () => {
      if (document.hidden && !desktop) releaseAll();
    };

    let disposed = false;
    let unlisten: (() => void) | undefined;
    const releaseShortcuts: Array<() => void> = [];
    if (desktop) {
      listen<{ code: string; pressed: boolean }>('push-to-talk-input', ({ payload }) => {
        if (!pushToTalkKeys.includes(payload.code)) return;
        setBindPressed(payload.code, payload.pressed);
      }).then((remove) => {
        if (disposed) remove();
        else unlisten = remove;
      });
      invoke('set_push_to_talk_binds', { binds: pushToTalkKeys }).catch(() => undefined);

      // Use the operating system's registered-hotkey path for keyboard binds.
      // Unlike WebView keyboard events, these continue to deliver both press and
      // release events when a packaged application's window is not focused.
      pushToTalkKeys.forEach((code) => {
        const shortcut = browserCodeToGlobalShortcut(code);
        if (!shortcut) return;
        releaseShortcuts.push(
          bindGlobalShortcut(shortcut, (event) => {
            setBindPressed(code, event.state === 'Pressed');
          })
        );
      });
    }

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('mouseup', handleMouseUp, true);
    window.addEventListener('auxclick', handleAuxClick, true);
    if (!desktop) window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('mouseup', handleMouseUp, true);
      window.removeEventListener('auxclick', handleAuxClick, true);
      disposed = true;
      unlisten?.();
      releaseShortcuts.forEach((release) => release());
      if (desktop) invoke('set_push_to_talk_binds', { binds: [] }).catch(() => undefined);
      else window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseAll();
    };
  }, [desktop, effectivePushToTalk, pushToTalkKeys]);
}

type CallEmbedProviderProps = {
  children?: ReactNode;
};
export function CallEmbedProvider({ children }: CallEmbedProviderProps) {
  const callEmbed = useAtomValue(callEmbedAtom);
  const callEmbedRef = useRef<HTMLDivElement>(null);
  const joined = useCallJoined(callEmbed);

  const selectedRoom = useSelectedRoom();
  const chat = useAtomValue(callChatAtom);
  const screenSize = useScreenSizeContext();

  const chatOnlyView = chat && screenSize !== ScreenSize.Desktop;

  const callVisible = callEmbed && selectedRoom === callEmbed.roomId && joined && !chatOnlyView;

  usePushToTalk(callEmbed?.control);

  return (
    <CallEmbedContextProvider value={callEmbed}>
      {callEmbed && <CallUtils embed={callEmbed} />}
      <CallEmbedRefContextProvider value={callEmbedRef}>
        <IncomingCallListener callEmbed={callEmbed} joined={joined} />
        {children}
      </CallEmbedRefContextProvider>
      <div
        data-call-embed-container
        style={{
          visibility: callVisible ? undefined : 'hidden',
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '50%',
        }}
        ref={callEmbedRef}
      />
    </CallEmbedContextProvider>
  );
}
