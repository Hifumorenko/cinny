import { MessageContent, MsgType } from '../../types/matrix/common';

/** Older image messages store their filename only in body. */
export const getImageFilename = (source: object): string => {
  const content = source as { filename?: unknown; body?: unknown };
  if (typeof content.filename === 'string' && content.filename) return content.filename;
  return typeof content.body === 'string' && content.body ? content.body : 'Image';
};

export const getImageCaption = (source: object): string => {
  const content = source as { filename?: unknown; body?: unknown };
  if (!content.filename || content.body === content.filename) return '';
  return typeof content.body === 'string' ? content.body : '';
};

export const editImageCaption = (
  source: object,
  caption: string
): MessageContent & { filename: string } => {
  const filename = getImageFilename(source);
  return { ...source, msgtype: MsgType.Image, filename, body: caption || filename };
};
