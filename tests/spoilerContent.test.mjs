import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const result = await build({
  stdin: {
    contents:
      "export { getMatrixSpoilerContent, MATRIX_SPOILER_PROPERTY_NAME } from './src/types/matrix/common.ts';",
    resolveDir: process.cwd(),
    sourcefile: 'spoiler-content-test.ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { getMatrixSpoilerContent, MATRIX_SPOILER_PROPERTY_NAME } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64')
);

// Media content is assembled by spreading the helper's props, mirroring msgContent.ts.
const sentKeys = (marked) =>
  Object.keys({ msgtype: 'm.image', ...getMatrixSpoilerContent(marked) });

test('media without a spoiler does not carry the msc4193 key', () => {
  assert.deepEqual(sentKeys(false), ['msgtype']);
  assert.equal(MATRIX_SPOILER_PROPERTY_NAME in getMatrixSpoilerContent(false), false);
});

test('spoiler media carries the msc4193 key set to true', () => {
  assert.deepEqual(sentKeys(true), ['msgtype', MATRIX_SPOILER_PROPERTY_NAME]);
  assert.equal(getMatrixSpoilerContent(true)[MATRIX_SPOILER_PROPERTY_NAME], true);
});

// Presence-checking clients (final MSC4193) treat any value as a spoiler,
// so only `true` may ever be sent.
test('the key is never sent with a falsy value', () => {
  for (const marked of [false, undefined, null]) {
    const props = getMatrixSpoilerContent(!!marked);
    assert.equal(
      MATRIX_SPOILER_PROPERTY_NAME in props,
      !!marked,
      `markedAsSpoiler=${marked} must ${marked ? '' : 'not '}produce the key`
    );
  }
});
