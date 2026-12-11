/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

import { useSetAtom, useStore } from 'jotai';
import { useCallback } from 'react';
import { Editor } from 'slate';
import { queuePreparedBatch } from '../../../utils/queuePreparedBatch';
import { uploadFilename } from '../../../utils/uploadFilename';
import { withComposerRelations } from '../../../utils/composerRelations';
import { clearDetachedDraft } from '../../../utils/detachedDraft';
import {
  composerToUploadItemsAtom,
  composerToDraftAtom,
  getComposerId,
  UploadItem,
} from '../../../state/room/roomInputDrafts';
import { stripTwitterUrlQueries } from '../../../plugins/fixupx';
import {
  customHtmlEqualsPlainText,
  getBeginCommand,
  getMentions,
  resetEditor,
  resetEditorHistory,
  toMatrixCustomHTML,
  toPlainText,
  trimCommand,
  trimCustomHtml,
} from '../../../components/editor';
import { useSetting } from '../../../state/hooks/settings';
import { MessageEvent } from '../../../../types/matrix/room';
import { Command, CommandRecord, SHRUG, TABLEFLIP, UNFLIP } from '../../../hooks/useCommands';
import { useClient } from '../../../hooks/useClient';
import { getMentionContent } from '../../../utils/room';
import { useRoom } from '../../../hooks/useRoom';
import { useMediaAuthentication } from '../../../hooks/useMediaAuthentication';
import { mxcToHttp } from '../../../../client/mxcToHttp';
import { getImageInfo } from '../../../utils/matrix';
import { getImageUrlBlob, loadImageElement } from '../../../utils/dom';
import { Upload, UploadSuccess } from '../../../state/upload';
import {
  getAudioMsgContent,
  getFileMsgContent,
  getImageMsgContent,
  getVideoMsgContent,
} from '../msgContent';
import {
  MsgType,
  MessageContent,
  RelationType,
  StickerContent,
} from '../../../../types/matrix/common';
import { useEnsureRoomEncryptionSession } from '../../../hooks/useEnsureRoomEncryptionSession';
import { LocalMessage } from '../../../../client/room/local-event';
import { useTimelineView } from './useTimeline';

const useSendLocalMessage = () => {
  const ct = useClient();
  const roomId = useRoom();
  const prepareEncryptionSession = useEnsureRoomEncryptionSession();
  const timeline = useTimelineView();

  const prepare = useCallback(
    async (localMessage: LocalMessage) => {
      let wireMessage = localMessage.clone();

      if (ct.encryptedRooms.read.has(roomId)) {
        await prepareEncryptionSession();
        const encStr = await ct.machine.roomEncryption.encryptMessageEvent(
          roomId,
          localMessage.type,
          localMessage.content
        );
        const encContent = JSON.parse(encStr);

        wireMessage = new LocalMessage(roomId, MessageEvent.RoomMessageEncrypted, encContent);
      }

      const txnId = ct.getTxnId();

      return () => timeline.sendMessage(localMessage, wireMessage, txnId);
    },
    [ct, roomId, prepareEncryptionSession, timeline]
  );

  const send = useCallback(
    async (message: LocalMessage) => {
      const queue = await prepare(message);
      await queue();
    },
    [prepare]
  );
  return { send, prepare };
};

export type ReplyToData = {
  userId: string;
  eventId: string;
  ping: boolean;
};

export type SendMessageCallback = (replyTo?: ReplyToData) => Promise<void>;

export const useSendMessage = (
  editor: Editor,
  commands: CommandRecord,
  threadId?: string
): SendMessageCallback => {
  const ct = useClient();
  const roomId = useRoom();
  const setDraft = useSetAtom(composerToDraftAtom(getComposerId(roomId, threadId)));
  const [isMarkdown] = useSetting('isMarkdown');

  const { send: sendLocalMessage } = useSendLocalMessage();

  const sendMessage: SendMessageCallback = useCallback(
    async (replyTo) => {
      const commandName = getBeginCommand(editor);
      let plainText = toPlainText(editor.children, isMarkdown).trim();
      let customHtml = trimCustomHtml(
        toMatrixCustomHTML(editor.children, {
          allowTextFormatting: true,
          allowBlockMarkdown: isMarkdown,
          allowInlineMarkdown: isMarkdown,
        })
      );
      let msgType: MsgType = MsgType.Text;

      if (commandName) {
        plainText = trimCommand(commandName, plainText);
        customHtml = trimCommand(commandName, customHtml);
      }
      if (commandName === Command.Me) {
        msgType = MsgType.Emote;
      } else if (commandName === Command.Notice) {
        msgType = MsgType.Notice;
      } else if (commandName === Command.Shrug) {
        plainText = `${SHRUG} ${plainText}`;
        customHtml = `${SHRUG} ${customHtml}`;
      } else if (commandName === Command.TableFlip) {
        plainText = `${TABLEFLIP} ${plainText}`;
        customHtml = `${TABLEFLIP} ${customHtml}`;
      } else if (commandName === Command.UnFlip) {
        plainText = `${UNFLIP} ${plainText}`;
        customHtml = `${UNFLIP} ${customHtml}`;
      } else if (commandName) {
        const commandContent = commands[commandName as Command];
        if (commandContent) {
          commandContent.exe(plainText);
        }
        resetEditor(editor);
        resetEditorHistory(editor);
        return;
      }

      if (plainText === '') {
        return;
      }

      const body = stripTwitterUrlQueries(plainText);
      const formattedBody = stripTwitterUrlQueries(customHtml);
      const draftSnapshot = editor.children;
      const mentionData = getMentions(ct, editor);

      const content: MessageContent = {
        msgtype: msgType,
        body,
      };

      if (replyTo && replyTo.userId !== ct.session.userId && replyTo.ping) {
        mentionData.users.add(replyTo.userId);
      }

      const mMentions = getMentionContent(Array.from(mentionData.users), mentionData.room);
      content['m.mentions'] = mMentions;

      if (replyTo || !customHtmlEqualsPlainText(formattedBody, body)) {
        content.format = 'org.matrix.custom.html';
        content.formatted_body = formattedBody;
      }
      if (replyTo) {
        content['m.relates_to'] = {
          'm.in_reply_to': {
            event_id: replyTo.eventId,
          },
        };
      }
      if (threadId) {
        content['m.relates_to'] = {
          ...content['m.relates_to'],
          event_id: threadId,
          rel_type: RelationType.Thread,
        };
        if (!replyTo) {
          // this should be the latest threaded message event_id
          // but we will always keep it to root. The intention is
          // so user always see this message in response to original
          // thread root message as they are not in response to the latest
          // message from thread
          content['m.relates_to']['m.in_reply_to'] = { event_id: threadId };
          content['m.relates_to'].is_falling_back = true;
        }
      }

      const localMessage = new LocalMessage(roomId, MessageEvent.RoomMessage, content);
      await sendLocalMessage(localMessage);
      clearDetachedDraft(editor, draftSnapshot, setDraft);

      if (editor.children === draftSnapshot) {
        resetEditor(editor);
        resetEditorHistory(editor);
      }
    },
    [ct, roomId, editor, isMarkdown, commands, threadId, sendLocalMessage, setDraft]
  );

  return sendMessage;
};

export const useSendStickerMessage = (threadId?: string) => {
  const ct = useClient();
  const roomId = useRoom();
  const useAuthentication = useMediaAuthentication();

  const { send: sendLocalMessage } = useSendLocalMessage();

  const sendSticker = async (
    mxc: string,
    shortcode: string,
    label: string,
    replyTo?: ReplyToData
  ) => {
    const stickerUrl = mxcToHttp(ct.session.baseUrl, mxc, useAuthentication).url();
    if (!stickerUrl) return;

    const info = getImageInfo(
      await loadImageElement(stickerUrl),
      await getImageUrlBlob(stickerUrl)
    );
    const content: StickerContent = {
      body: label,
      url: mxc,
      info,
    };
    const localMessage = new LocalMessage(
      roomId,
      MessageEvent.Sticker,
      withComposerRelations(content, ct.session.userId, replyTo, threadId)
    );
    await sendLocalMessage(localMessage);
  };

  return sendSticker;
};

export const useSendUploadMessage = (
  dropUploads: (uploads: Upload[]) => void,
  threadId?: string
) => {
  const ct = useClient();
  const [randomizeFilename] = useSetting('randomizeFilename');
  const store = useStore();
  const roomId = useRoom();

  const { prepare } = useSendLocalMessage();

  const sendUpload = useCallback(
    async (
      uploadItems: UploadItem[],
      uploads: UploadSuccess[],
      replyTo?: ReplyToData,
      caption?: MessageContent,
      onCaptionQueued?: () => void
    ) => {
      const contentsPromises = uploads.map(async (upload) => {
        const fileItem = uploadItems.find((f) => f.file === upload.file);
        if (!fileItem) throw new Error('Broken upload');

        const name = uploadFilename(fileItem.originalFile, fileItem.file, randomizeFilename);
        if (fileItem.file.type.startsWith('image')) {
          return getImageMsgContent(ct, fileItem, upload.mxc, name);
        }
        if (fileItem.file.type.startsWith('video')) {
          return getVideoMsgContent(ct, fileItem, upload.mxc, name);
        }
        if (fileItem.file.type.startsWith('audio')) {
          return getAudioMsgContent(fileItem, upload.mxc, name);
        }
        return getFileMsgContent(fileItem, upload.mxc, name);
      });
      const contents = await Promise.all(contentsPromises);

      const validate = () => {
        const currentItems = store.get(composerToUploadItemsAtom(getComposerId(roomId, threadId)));
        if (
          uploads.some(
            (upload) =>
              currentItems.find((item) => item.file === upload.file) !==
              uploadItems.find((item) => item.file === upload.file)
          )
        )
          throw new Error('Attachments changed while preparing. Please send again.');
      };
      validate();
      const imageIndex = contents.findIndex((content) => content.msgtype === MsgType.Image);
      if (caption && imageIndex >= 0)
        Object.assign(contents[imageIndex], caption, { msgtype: MsgType.Image });
      const messages = contents.map(
        (content) =>
          new LocalMessage(
            roomId,
            MessageEvent.RoomMessage,
            withComposerRelations(content, ct.session.userId, replyTo, threadId)
          )
      );
      await queuePreparedBatch(
        messages,
        prepare,
        (queue) => queue(),
        (_message, index) => {
          dropUploads([uploads[index]]);
          if (caption && index === imageIndex) onCaptionQueued?.();
        },
        validate
      );
    },
    [ct, roomId, threadId, store, prepare, dropUploads, randomizeFilename]
  );

  return sendUpload;
};

export const useSendGifMessage = (threadId?: string) => {
  const ct = useClient();
  const roomId = useRoom();
  const { send } = useSendLocalMessage();
  return async (url: string, replyTo?: ReplyToData) => {
    const content: MessageContent = { msgtype: MsgType.Text, body: url };
    await send(
      new LocalMessage(
        roomId,
        MessageEvent.RoomMessage,
        withComposerRelations(content, ct.session.userId, replyTo, threadId)
      )
    );
  };
};
