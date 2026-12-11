import { getPreviewUrl } from 'neurone/lib/api/matrix/client/v1/media';
import { parseMatrixResp, printMatrixError } from 'neurone/lib/matrix-request';
import { ClientContext } from '../../client/context';
import { mxcToHttp, parseMxcUrl } from '../../client/mxcToHttp';

export type LinkPreview = {
  'og:image'?: string;
  'og:image:width'?: number;
  'og:image:height'?: number;
  'og:title'?: string;
  'og:description'?: string;
  'og:site_name'?: string;
  [key: string]: unknown;
};

export async function fetchLinkPreview(
  ct: ClientContext,
  url: string,
  ts: number
): Promise<LinkPreview> {
  const response = await ct.requestAuthJSON(getPreviewUrl({ searchParams: { url, ts } }));
  const [error, preview] = await parseMatrixResp<LinkPreview>(response);
  if (error) throw new Error(printMatrixError(error));
  return preview;
}

export function previewMediaUrl(
  ct: ClientContext,
  mxc: string,
  authenticated: boolean,
  width?: number,
  height?: number,
  method: 'scale' | 'crop' = 'scale',
  allowDirectLinks = false
): string | undefined {
  if (!parseMxcUrl(mxc)) return allowDirectLinks && /^https?:\/\//i.test(mxc) ? mxc : undefined;
  const media = mxcToHttp(ct.session.baseUrl, mxc, authenticated);
  return width && height ? media.thumbnail({ width, height, method }) : media.url();
}
