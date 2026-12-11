/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

import React, { useMemo } from 'react';
import { HTMLReactParserOptions } from 'html-react-parser';
import { Opts } from 'linkifyjs';
import { config } from 'folds';
import { mxcToHttp } from '../../client/mxcToHttp';
import { useClient } from '../hooks/useClient';
import { MessageMediaContext } from './MessageMediaContext';
import {
  EmptyContent,
  MAudio,
  MEmote,
  MFile,
  MImage,
  MLocation,
  MNotice,
  MSticker,
  MText,
  MVideo,
  UnsupportedContent,
} from './message';
import { MsgType } from '../../types/matrix/common';
import { rContent } from '../../client/reader';
import { MessageEvent } from '../../types/matrix/room';

type RenderMessageContentProps = {
  displayName: string;
  eventType: string;
  ts: number;
  edited?: boolean;
  content: object;
  mediaAutoLoad?: boolean;
  urlPreview?: boolean;
  highlightRegex?: RegExp;
  htmlReactParserOptions: HTMLReactParserOptions;
  linkifyOpts: Opts;
  outlineAttachment?: boolean;
};
function RenderMessageContentInner({
  displayName,
  eventType,
  ts,
  edited,
  content,
  mediaAutoLoad,
  urlPreview,
  highlightRegex,
  htmlReactParserOptions,
  linkifyOpts,
  outlineAttachment,
}: RenderMessageContentProps) {
  if (eventType === MessageEvent.Sticker) {
    return (
      <MSticker
        content={content}
        mediaAutoLoad={mediaAutoLoad}
        outlineAttachment={outlineAttachment}
      />
    );
  }

  if (eventType !== MessageEvent.RoomMessage) {
    return <UnsupportedContent eventType={eventType} />;
  }

  const renderCaption = () => {
    const filename = rContent.filename(content);
    const body = rContent.body(content);

    if (filename && filename !== body && body) {
      return (
        <MText
          style={
            rContent.msgtype(content) === MsgType.Image
              ? { marginBottom: config.space.S200 }
              : { marginTop: config.space.S200 }
          }
          edited={edited}
          content={content}
          urlPreview={urlPreview}
          ts={ts}
          highlightRegex={highlightRegex}
          htmlReactParserOptions={htmlReactParserOptions}
          linkifyOpts={linkifyOpts}
        />
      );
    }
    return null;
  };

  const msgType = rContent.msgtype(content);

  if (msgType === MsgType.Text) {
    return (
      <MText
        edited={edited}
        content={content}
        urlPreview={urlPreview}
        ts={ts}
        highlightRegex={highlightRegex}
        htmlReactParserOptions={htmlReactParserOptions}
        linkifyOpts={linkifyOpts}
      />
    );
  }

  if (msgType === MsgType.Emote) {
    return (
      <MEmote
        displayName={displayName}
        edited={edited}
        content={content}
        urlPreview={urlPreview}
        ts={ts}
        highlightRegex={highlightRegex}
        htmlReactParserOptions={htmlReactParserOptions}
        linkifyOpts={linkifyOpts}
      />
    );
  }

  if (msgType === MsgType.Notice) {
    return (
      <MNotice
        edited={edited}
        content={content}
        urlPreview={urlPreview}
        ts={ts}
        highlightRegex={highlightRegex}
        htmlReactParserOptions={htmlReactParserOptions}
        linkifyOpts={linkifyOpts}
      />
    );
  }

  if (msgType === MsgType.Image) {
    return (
      <>
        {renderCaption()}
        <MImage content={content} mediaAutoLoad={mediaAutoLoad} outlined={outlineAttachment} />
      </>
    );
  }

  if (msgType === MsgType.Video) {
    return (
      <>
        <MVideo content={content} mediaAutoLoad={mediaAutoLoad} outlined={outlineAttachment} />
        {renderCaption()}
      </>
    );
  }

  if (msgType === MsgType.Audio) {
    return (
      <>
        <MAudio content={content} outlined={outlineAttachment} />
        {renderCaption()}
      </>
    );
  }

  if (msgType === MsgType.File) {
    return (
      <>
        <MFile content={content} outlined={outlineAttachment} />
        {renderCaption()}
      </>
    );
  }

  if (msgType === MsgType.Location) {
    return <MLocation content={content} />;
  }

  if (Object.keys(content).length === 0) {
    return <EmptyContent />;
  }

  return (
    <MText
      edited={edited}
      content={content}
      urlPreview={urlPreview}
      ts={ts}
      highlightRegex={highlightRegex}
      htmlReactParserOptions={htmlReactParserOptions}
      linkifyOpts={linkifyOpts}
    />
  );
}

export function RenderMessageContent({
  roomId,
  senderId,
  ...props
}: RenderMessageContentProps & { roomId?: string; senderId?: string }) {
  const ct = useClient();
  const { displayName, ts } = props;
  const member = roomId && senderId ? ct.memberCache.getMember(roomId, senderId) : undefined;
  const avatar = member?.event.content as { avatar_url?: string } | undefined;
  const avatarMxc = avatar?.avatar_url;
  const { baseUrl } = ct.session;
  const media = useMemo(
    () => ({
      senderName: displayName,
      senderId,
      timestamp: ts,
      avatarUrl: avatarMxc
        ? mxcToHttp(baseUrl, avatarMxc).thumbnail({ width: 96, height: 96, method: 'crop' })
        : undefined,
    }),
    [displayName, senderId, ts, baseUrl, avatarMxc]
  );
  return (
    <MessageMediaContext.Provider value={media}>
      <RenderMessageContentInner {...props} />
    </MessageMediaContext.Provider>
  );
}
