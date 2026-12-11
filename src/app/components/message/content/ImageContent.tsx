/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

import React, { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import {
  Badge,
  Box,
  Button,
  Chip,
  Icon,
  Icons,
  Modal,
  Overlay,
  OverlayBackdrop,
  OverlayCenter,
  Spinner,
  Text,
  Tooltip,
  TooltipProvider,
  as,
} from 'folds';
import classNames from 'classnames';
import { BlurhashCanvas } from 'react-blurhash';
import FocusTrap from 'focus-trap-react';
import { EncryptedAttachmentInfo } from 'browser-encrypt-attachment';
import { useMessageMedia } from '../../MessageMediaContext';
import { IImageInfo, MATRIX_BLUR_HASH_PROPERTY_NAME } from '../../../../types/matrix/common';
import { AsyncStatus, useAsyncCallback } from '../../../hooks/useAsyncCallback';
import * as css from './style.css';
import { bytesToSize } from '../../../utils/common';
import { FALLBACK_MIMETYPE } from '../../../utils/mimeTypes';
import { stopPropagation } from '../../../utils/keyboard';
import { decryptFile, downloadEncryptedMedia } from '../../../utils/matrix';
import { useMediaAuthentication } from '../../../hooks/useMediaAuthentication';
import { ModalMedia, OverlayBackdropNoAnimation } from '../../../styles/Modal.css';
import { useMediaGalleryNav } from '../../../hooks/useMediaGalleryNav';
import { validBlurHash } from '../../../utils/blurHash';
import { useClient } from '../../../hooks/useClient';
import { mxcToHttp } from '../../../../client/mxcToHttp';
import { Image } from '../../media';
import { ImageViewer } from '../../image-viewer';

export type ImageContentProps = {
  body: string;
  filename?: string;
  mimeType?: string;
  url: string;
  info?: IImageInfo;
  encInfo?: object;
  autoPlay?: boolean;
  markedAsSpoiler?: boolean;
  spoilerReason?: string;
};
export const ImageContent = as<'div', ImageContentProps>(
  (
    {
      className,
      body,
      filename,
      mimeType,
      url,
      info,
      encInfo,
      autoPlay,
      markedAsSpoiler,
      spoilerReason,
      ...props
    },
    ref
  ) => {
    const ct = useClient();
    const media = useMessageMedia();
    const useAuthentication = useMediaAuthentication();
    const blurHash = validBlurHash(info?.[MATRIX_BLUR_HASH_PROPERTY_NAME]);

    // The plain http(s) location of the media — used to actually fetch it
    // (and, for encrypted media, decrypt it into the blob `srcState.data`
    // ends up holding for in-app display). This is unconditional: fetching
    // needs it regardless of encryption or auth, since this app's own
    // already-logged-in code is what attaches the auth header / decrypts.
    const httpUrl = useMemo(
      // matrix-js-sdk returns `""` (not `null`) when it can't build a URL —
      // `||` catches that too, where `??` would let an empty string through
      // as if it were a valid href.
      () => mxcToHttp(ct.session.baseUrl, url, useAuthentication).url() || undefined,
      [ct, url, useAuthentication]
    );

    // By contrast, this is the URL (if any) that's safe to hand to something
    // *outside* this app — a middle-click, "open in new tab", or a Tauri
    // build routing the link through the system shell. `httpUrl` itself
    // isn't always fit for that:
    //  - Authenticated media (MSC3916) 401s on a bare request; only this
    //    app's own already-logged-in fetch can attach the token.
    //  - Encrypted media's raw URL is undecrypted ciphertext, not a viewable
    //    image, regardless of who requests it.
    //  - `srcState.data` (the decrypted result) is a `blob:` URL in that
    //    case — fine in this webview, but the OS has no handler for `blob:`
    //    externally and falls back to an "open with" prompt instead.
    // `undefined` here means "there is no safe external link", which
    // `ImageViewer`/the thumbnail link below use to hide that action rather
    // than fall back to the in-app-only blob.
    const externalUrl = useAuthentication || encInfo ? undefined : httpUrl;

    const [load, setLoad] = useState(false);
    const [error, setError] = useState(false);
    const [viewer, setViewer] = useState(false);
    const [blurred, setBlurred] = useState(markedAsSpoiler ?? false);

    const [srcState, loadSrc] = useAsyncCallback(
      useCallback(async () => {
        const mediaUrl = mxcToHttp(ct.session.baseUrl, url, useAuthentication).url();
        if (encInfo) {
          const fileContent = await downloadEncryptedMedia(mediaUrl, (encBuf) =>
            decryptFile(encBuf, mimeType ?? FALLBACK_MIMETYPE, encInfo as EncryptedAttachmentInfo)
          );
          return URL.createObjectURL(fileContent);
        }
        return mediaUrl;
      }, [ct, url, useAuthentication, mimeType, encInfo])
    );

    const handleLoad = () => {
      setLoad(true);
    };
    const handleError = () => {
      setLoad(false);
      setError(true);
    };

    const handleRetry = () => {
      setError(false);
      loadSrc();
    };

    useEffect(() => {
      if (autoPlay) loadSrc();
    }, [autoPlay, loadSrc]);

    const viewable = !blurred;
    const modalRef = useRef<HTMLDivElement>(null);
    const navigable = viewable && srcState.status === AsyncStatus.Success;
    const closeViewer = useCallback(() => setViewer(false), []);
    const { navKeyFor, onPrev, onNext } = useMediaGalleryNav(
      viewer && navigable ? 0 : undefined,
      closeViewer
    );

    const mediaImage =
      srcState.status === AsyncStatus.Success ? (
        <Image
          alt={body}
          title={body}
          src={srcState.data}
          onLoad={handleLoad}
          onError={handleError}
          loading="lazy"
        />
      ) : null;

    return (
      <Box className={classNames(css.RelativeBase, className)} {...props} ref={ref}>
        {viewable && srcState.status === AsyncStatus.Success && (
          <Overlay
            open={viewer}
            backdrop={<OverlayBackdrop className={OverlayBackdropNoAnimation} />}
          >
            <OverlayCenter>
              <FocusTrap
                focusTrapOptions={{
                  initialFocus: () => modalRef.current ?? false,
                  onDeactivate: () => setViewer(false),
                  clickOutsideDeactivates: true,
                  escapeDeactivates: stopPropagation,
                }}
              >
                <Modal
                  ref={modalRef}
                  // Focusable only programmatically — never a tab stop of its own.
                  tabIndex={-1}
                  className={ModalMedia}
                  size="500"
                  onContextMenu={(evt) => evt.stopPropagation()}
                >
                  <ImageViewer
                    {...media}
                    src={srcState.data}
                    alt={body}
                    downloadName={filename}
                    openUrl={externalUrl}
                    canOpenExternally={!!externalUrl}
                    onPrev={onPrev}
                    onNext={onNext}
                    requestClose={() => setViewer(false)}
                  />
                </Modal>
              </FocusTrap>
            </OverlayCenter>
          </Overlay>
        )}
        {typeof blurHash === 'string' && !load && (
          <BlurhashCanvas
            style={{ width: '100%', height: '100%' }}
            width={32}
            height={32}
            hash={blurHash}
            punch={1}
          />
        )}
        {!autoPlay && !markedAsSpoiler && srcState.status === AsyncStatus.Idle && (
          <Box className={css.AbsoluteContainer} alignItems="Center" justifyContent="Center">
            <Button
              variant="Secondary"
              fill="Solid"
              radii="300"
              size="300"
              onClick={loadSrc}
              before={<Icon size="Inherit" src={Icons.Photo} filled />}
            >
              <Text size="B300">View</Text>
            </Button>
          </Box>
        )}
        {srcState.status === AsyncStatus.Success && (
          <Box className={classNames(css.AbsoluteContainer, blurred && css.Blur)}>
            {externalUrl && !blurred ? (
              <a
                className={css.MediaLink}
                href={externalUrl}
                target="_blank"
                rel="noreferrer"
                data-media-nav={navigable ? navKeyFor() : undefined}
                onClick={(event) => {
                  if (!event.ctrlKey && !event.metaKey && !event.shiftKey && event.button === 0) {
                    event.preventDefault();
                    setViewer(true);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === ' ' && !event.ctrlKey && !event.metaKey) {
                    event.preventDefault();
                    setViewer(true);
                  }
                }}
              >
                {mediaImage}
              </a>
            ) : (
              <button
                type="button"
                className={css.MediaButton}
                disabled={blurred}
                data-media-nav={navigable ? navKeyFor() : undefined}
                onClick={() => setViewer(true)}
              >
                {mediaImage}
              </button>
            )}
          </Box>
        )}
        {blurred && !error && srcState.status !== AsyncStatus.Error && (
          <Box className={css.AbsoluteContainer} alignItems="Center" justifyContent="Center">
            <TooltipProvider
              tooltip={
                typeof spoilerReason === 'string' && (
                  <Tooltip variant="Secondary">
                    <Text>{spoilerReason}</Text>
                  </Tooltip>
                )
              }
              position="Top"
              align="Center"
            >
              {(triggerRef) => (
                <Chip
                  ref={triggerRef}
                  variant="Secondary"
                  radii="Pill"
                  size="500"
                  outlined
                  onClick={() => {
                    setBlurred(false);
                    if (srcState.status === AsyncStatus.Idle) {
                      loadSrc();
                    }
                  }}
                >
                  <Text size="B300">Spoiler</Text>
                </Chip>
              )}
            </TooltipProvider>
          </Box>
        )}
        {(srcState.status === AsyncStatus.Loading || srcState.status === AsyncStatus.Success) &&
          !load &&
          !blurred && (
            <Box className={css.AbsoluteContainer} alignItems="Center" justifyContent="Center">
              <Spinner variant="Secondary" />
            </Box>
          )}
        {(error || srcState.status === AsyncStatus.Error) && (
          <Box className={css.AbsoluteContainer} alignItems="Center" justifyContent="Center">
            <TooltipProvider
              tooltip={
                <Tooltip variant="Critical">
                  <Text>Failed to load image!</Text>
                </Tooltip>
              }
              position="Top"
              align="Center"
            >
              {(triggerRef) => (
                <Button
                  ref={triggerRef}
                  size="300"
                  variant="Critical"
                  fill="Soft"
                  outlined
                  radii="300"
                  onClick={handleRetry}
                  before={<Icon size="Inherit" src={Icons.Warning} filled />}
                >
                  <Text size="B300">Retry</Text>
                </Button>
              )}
            </TooltipProvider>
          </Box>
        )}
        {!load && typeof info?.size === 'number' && (
          <Box className={css.AbsoluteFooter} justifyContent="End" alignContent="Center" gap="200">
            <Badge variant="Secondary" fill="Soft">
              <Text size="L400">{bytesToSize(info.size)}</Text>
            </Badge>
          </Box>
        )}
      </Box>
    );
  }
);
