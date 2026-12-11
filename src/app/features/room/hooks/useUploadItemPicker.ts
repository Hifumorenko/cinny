/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

import { RefObject, useCallback } from 'react';
import { useSetting } from '../../../state/hooks/settings';
import { safeFile } from '../../../utils/mimeTypes';
import { randomizedFilename } from '../../../utils/uploadFilename';
import { useFileDropZone } from '../../../hooks/useFileDrop';
import { useFilePasteHandler } from '../../../hooks/useFilePasteHandler';
import { useFilePicker } from '../../../hooks/useFilePicker';

import { UploadItem } from '../../../state/room/roomInputDrafts';
import { useRoom } from '../../../hooks/useRoom';
import { fulfilledPromiseSettledResult } from '../../../utils/common';
import { encryptFile } from '../../../utils/matrix';
import { useClient } from '../../../hooks/useClient';

export const useUploadItemPicker = (
  dropAreaRef: RefObject<HTMLElement>,
  onPick: (uploadItems: UploadItem[]) => void
) => {
  const ct = useClient();
  const [randomizeFilename] = useSetting('randomizeFilename');
  const roomId = useRoom();

  const handleFiles = useCallback(
    async (files: File[]) => {
      const safeFiles = files.map(safeFile);
      const transportFile = (file: File) =>
        randomizeFilename
          ? new File([file], randomizedFilename(file.name), {
              type: file.type,
              lastModified: file.lastModified,
            })
          : file;
      const uploadItems: UploadItem[] = [];

      if (ct.encryptedRooms.read.has(roomId)) {
        const encryptFiles = fulfilledPromiseSettledResult(
          await Promise.allSettled(safeFiles.map((f) => encryptFile(f)))
        );
        encryptFiles.forEach((ef) =>
          uploadItems.push({
            ...ef,
            file: transportFile(ef.file),
            metadata: {
              markedAsSpoiler: false,
            },
          })
        );
      } else {
        safeFiles.forEach((f) =>
          uploadItems.push({
            file: transportFile(f),
            originalFile: f,
            encInfo: undefined,
            metadata: {
              markedAsSpoiler: false,
            },
          })
        );
      }
      onPick(uploadItems);
    },
    [roomId, ct, onPick, randomizeFilename]
  );

  const pickFile = useFilePicker(handleFiles, true);
  const handlePaste = useFilePasteHandler(handleFiles);
  const dropZoneVisible = useFileDropZone(dropAreaRef, handleFiles);

  return {
    pickFile,
    handlePaste,
    dropZoneVisible,
  };
};
