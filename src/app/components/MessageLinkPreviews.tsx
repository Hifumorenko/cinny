import React from 'react';
import { useMessageMedia } from './MessageMediaContext';
import {
  PixivPreviewCard,
  InstagramPreviewCard,
  TikTokPreviewCard,
  RedditPreviewCard,
  TweetPreviewCard,
  UrlPreviewCard,
  UrlPreviewHolder,
  YouTubePreviewCard,
} from './url-preview';
import { GifAttachment } from './message/GifAttachment';
import { testMatrixTo } from '../plugins/matrix-to';
import { stripMarkdownCode } from '../plugins/markdown';
import { parseTwitterStatusUrl, testTwitterStatusUrl } from '../plugins/fixupx';
import { parsePixivArtworkUrl, testPixivArtworkUrl } from '../plugins/phixiv';
import { parseYouTubeUrl, testYouTubeUrl } from '../plugins/youtube';
import { parseInstagramPostUrl, testInstagramPostUrl } from '../plugins/instagram';
import { parseTikTokUrl, testTikTokUrl } from '../plugins/tiktok';
import { parseRedditPostUrl, testRedditPostUrl } from '../plugins/reddit';
import { MAX_GIF_EMBEDS, testGifUrl } from '../plugins/gif';
import { getSpoiledUrls } from '../utils/dom';
import { URL_REG } from '../utils/regex';

export function MessageLinkPreviews({
  body,
  formattedBody,
  ts,
}: {
  body: string;
  formattedBody?: string;
  ts: number;
}) {
  const media = useMessageMedia();
  // Links inside markdown code — fenced blocks or inline code spans — are code,
  // not links to expand, so they are kept out of the preview list.
  const urls = [...new Set(stripMarkdownCode(body).match(URL_REG) ?? [])].slice(0, 6);
  const filteredUrls = urls.filter((url) => !testMatrixTo(url));
  if (filteredUrls.length === 0) return undefined;

  // Status links and video links get their own block level embed, so they are
  // kept out of the horizontally scrolling holder the homeserver backed
  // previews live in.
  const statusUrls = filteredUrls.filter(testTwitterStatusUrl);
  const youtubeUrls = filteredUrls.filter(testYouTubeUrl);
  const pixivUrls = filteredUrls.filter(testPixivArtworkUrl);
  const instagramUrls = filteredUrls.filter(testInstagramPostUrl);
  const tikTokUrls = filteredUrls.filter(testTikTokUrl);
  const redditUrls = filteredUrls.filter(testRedditPostUrl);
  // A message stuffed with gif links falls back to a normal preview for all
  // of them instead of embedding any, so the timeline is not flooded.
  const gifUrls = filteredUrls.filter(testGifUrl);
  const embedGifUrls = gifUrls.length <= MAX_GIF_EMBEDS ? gifUrls : [];
  const otherUrls = filteredUrls.filter(
    (url) =>
      !testTwitterStatusUrl(url) &&
      !testYouTubeUrl(url) &&
      !testPixivArtworkUrl(url) &&
      !testInstagramPostUrl(url) &&
      !testTikTokUrl(url) &&
      !testRedditPostUrl(url) &&
      !embedGifUrls.includes(url)
  );

  // An embed stays covered when the sender spoiled the link it came from.
  // Matched on status/video id, because the url regex swallows the trailing
  // spoiler delimiters and so does not match the link text inside the span
  // verbatim.
  const spoiledUrls = getSpoiledUrls(typeof formattedBody === 'string' ? formattedBody : undefined);
  const spoiledStatusIds = new Set(
    Array.from(spoiledUrls, (spoiledUrl) => parseTwitterStatusUrl(spoiledUrl)?.id).filter(
      (id) => id !== undefined
    )
  );
  const spoiledYouTubeIds = new Set(
    Array.from(spoiledUrls, (spoiledUrl) => parseYouTubeUrl(spoiledUrl)?.id).filter(
      (id) => id !== undefined
    )
  );
  const spoiledPixivIds = new Set(
    Array.from(spoiledUrls, (spoiledUrl) => parsePixivArtworkUrl(spoiledUrl)?.id).filter(
      (id) => id !== undefined
    )
  );
  const spoiledInstagramIds = new Set(
    Array.from(spoiledUrls, (spoiledUrl) => parseInstagramPostUrl(spoiledUrl)?.id).filter(
      (id) => id !== undefined
    )
  );
  const spoiledTikTokIds = new Set(
    Array.from(spoiledUrls, (spoiledUrl) => parseTikTokUrl(spoiledUrl)?.id).filter(
      (id) => id !== undefined
    )
  );
  const spoiledRedditIds = new Set(
    Array.from(spoiledUrls, (spoiledUrl) => parseRedditPostUrl(spoiledUrl)?.id).filter(
      (id) => id !== undefined
    )
  );

  return (
    <>
      {statusUrls.map((url) => (
        <TweetPreviewCard
          key={url}
          url={url}
          spoiler={spoiledStatusIds.has(parseTwitterStatusUrl(url)?.id ?? '')}
        />
      ))}
      {youtubeUrls.map((url) => (
        <YouTubePreviewCard
          key={url}
          url={url}
          spoiler={spoiledYouTubeIds.has(parseYouTubeUrl(url)?.id ?? '')}
        />
      ))}
      {pixivUrls.map((url) => (
        <PixivPreviewCard
          key={url}
          url={url}
          ts={ts}
          spoiler={spoiledPixivIds.has(parsePixivArtworkUrl(url)?.id ?? '')}
        />
      ))}
      {instagramUrls.map((url) => (
        <InstagramPreviewCard
          key={url}
          url={url}
          ts={ts}
          spoiler={spoiledInstagramIds.has(parseInstagramPostUrl(url)?.id ?? '')}
        />
      ))}
      {tikTokUrls.map((url) => (
        <TikTokPreviewCard
          key={url}
          url={url}
          ts={ts}
          spoiler={spoiledTikTokIds.has(parseTikTokUrl(url)?.id ?? '')}
        />
      ))}
      {redditUrls.map((url) => (
        <RedditPreviewCard
          key={url}
          url={url}
          ts={ts}
          spoiler={spoiledRedditIds.has(parseRedditPostUrl(url)?.id ?? '')}
        />
      ))}
      {/* A gif has no id to canonicalize onto, so its own url is matched verbatim. */}
      {embedGifUrls.map((url) => (
        <GifAttachment
          {...media}
          key={url}
          url={url}
          spoiler={spoiledUrls.has(url)}
          timestamp={ts}
        />
      ))}
      {otherUrls.length > 0 && (
        <UrlPreviewHolder>
          {otherUrls.map((url) => (
            <UrlPreviewCard key={url} url={url} ts={ts} />
          ))}
        </UrlPreviewHolder>
      )}
    </>
  );
}
