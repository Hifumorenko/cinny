import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const result = await build({
  stdin: {
    contents:
      "export { stripMarkdownCode } from './src/app/plugins/markdown/utils.ts'; export { URL_REG } from './src/app/utils/regex.ts'; export { hideEmbeddedGifUrl } from './src/app/plugins/gif.ts';",
    resolveDir: process.cwd(),
    sourcefile: 'markdown-code-test.ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { stripMarkdownCode, URL_REG, hideEmbeddedGifUrl } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64')
);

// The urls a message body would offer up for link previews.
const previewUrls = (body) => stripMarkdownCode(body).match(URL_REG) ?? [];
// The matches MsgTypeRenderers hands hideEmbeddedGifUrl, mirroring the component.
const gifHideMatches = (body) =>
  Array.from(new Set(stripMarkdownCode(body).match(URL_REG) ?? [])).slice(0, 6);

test('urls inside a fenced code block are not previewed', () => {
  const body = 'look at this:\n```\nhttps://example.com/secret\n```\ncool right';
  assert.deepEqual(previewUrls(body), []);
});

test('only urls outside fenced code blocks are previewed', () => {
  const body = [
    'https://outside.example.com/a',
    '```js',
    'const u = "https://inside.example.com/b";',
    '```',
    'https://outside.example.com/c',
  ].join('\n');
  assert.deepEqual(previewUrls(body), [
    'https://outside.example.com/a',
    'https://outside.example.com/c',
  ]);
});

test('multiple fenced code blocks are all stripped', () => {
  const body = [
    '```\nhttps://a.example.com/1\n```',
    'middle https://a.example.com/2',
    '```\nhttps://a.example.com/3\n```',
  ].join('\n');
  assert.deepEqual(previewUrls(body), ['https://a.example.com/2']);
});

test('an unclosed fence treats the rest of the message as code', () => {
  const body = '```\nhttps://example.com/a\nstill code https://example.com/b';
  assert.deepEqual(previewUrls(body), []);
});

test('a closing fence longer than the opening one closes the block', () => {
  const body = '```\nhttps://a.example.com/1\n````\nhttps://a.example.com/2';
  assert.deepEqual(previewUrls(body), ['https://a.example.com/2']);
});

test('a shorter run cannot close a longer opening fence', () => {
  const body = '````\nhttps://a.example.com/1\n```\nhttps://a.example.com/2';
  assert.deepEqual(previewUrls(body), []);
});

test('urls inside inline code spans are not previewed', () => {
  const body = 'run `curl https://example.com/api` now';
  assert.deepEqual(previewUrls(body), []);
});

test('inline code does not hide plain urls around it', () => {
  const body = '`https://coded.example.com/x` then https://plain.example.com/y';
  assert.deepEqual(previewUrls(body), ['https://plain.example.com/y']);
});

test('stripped inline code does not glue surrounding urls together', () => {
  const body = 'https://a.example.com/1`x`https://b.example.com/2';
  assert.deepEqual(previewUrls(body), ['https://a.example.com/1', 'https://b.example.com/2']);
});

test('inline code spans of double backticks are stripped', () => {
  const body = 'see ``https://a.example.com/1`` here https://a.example.com/2';
  assert.deepEqual(previewUrls(body), ['https://a.example.com/2']);
});

test('unpaired backticks leave the text alone', () => {
  const body = 'a ` b https://example.com/c';
  assert.deepEqual(previewUrls(body), ['https://example.com/c']);
  assert.equal(stripMarkdownCode(body), body);
});

test('text without backticks is unchanged', () => {
  const body = 'plain https://a.example.com/1 text';
  assert.equal(stripMarkdownCode(body), body);
});

test('fenced blocks with CRLF line endings are stripped', () => {
  const body = 'look:\r\n```\r\nhttps://example.com/secret\r\n```\r\ncool';
  assert.deepEqual(previewUrls(body), []);
});

test('a gif url only inside code is left in the body, since no embed replaces it', () => {
  const body = '```\nhttps://example.com/cat.gif\n```';
  assert.deepEqual(gifHideMatches(body), []);
  const visible = hideEmbeddedGifUrl(body, undefined, gifHideMatches(body));
  assert.equal(visible.body, body);
  assert.equal(visible.customBody, undefined);
});

test('an inline-code gif url is left in the body too', () => {
  const body = 'look `https://example.com/cat.gif` now';
  assert.deepEqual(gifHideMatches(body), []);
  const visible = hideEmbeddedGifUrl(body, undefined, gifHideMatches(body));
  assert.equal(visible.body, body);
});

test('a gif url outside code is still hidden from the body', () => {
  const body = 'https://example.com/cat.gif see you';
  const visible = hideEmbeddedGifUrl(body, undefined, gifHideMatches(body));
  assert.equal(visible.body, 'see you');
});

test('only the gif url outside code is hidden, the one in code stays', () => {
  const body = 'https://example.com/out.gif\n```\nhttps://example.com/in.gif\n```';
  assert.deepEqual(gifHideMatches(body), ['https://example.com/out.gif']);
  const visible = hideEmbeddedGifUrl(body, undefined, gifHideMatches(body));
  assert.equal(visible.body, '```\nhttps://example.com/in.gif\n```');
});
