import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
const result = await build({
  stdin: {
    contents:
      "export { MessageRange } from './src/client/room/messages/MessageRange.ts'; export { ObservableValue } from 'neurone/lib/utils/observable';",
    resolveDir: process.cwd(),
    sourcefile: 'message-range-test.ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { MessageRange, ObservableValue } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64')
);
const batch = (size, dir = 'f') => ({ size, next: { end: true }, change: { type: 'Grow', dir } });
test('new messages retain mounted media while the first rendered item is still visible', () => {
  const source = new ObservableValue(batch(80), 'test');
  const range = new MessageRange(source);
  range.setKeepStart(() => true);
  source.publish('test', batch(81));
  assert.deepEqual(range.info.read, { start: 0, end: 81 });
  range.setKeepStart(() => false);
  source.publish('test', batch(82));
  assert.deepEqual(range.info.read, { start: 1, end: 82 });
  range.dispose();
  source.dispose();
});
test('backward pagination preserves range positions and cleanup removes subscriptions', () => {
  const source = new ObservableValue(batch(80), 'test');
  const range = new MessageRange(source);
  source.publish('test', batch(90, 'b'));
  assert.deepEqual(range.info.read, { start: 10, end: 90 });
  range.dispose();
  source.dispose();
});

test('a forward batch cannot skip over media still visible inside the old range', () => {
  const source = new ObservableValue(batch(100), 'test');
  const range = new MessageRange(source);
  assert.deepEqual(range.info.read, { start: 20, end: 100 });
  range.setKeepStart((index) => index === 25);
  source.publish('test', batch(140));
  assert.deepEqual(range.info.read, { start: 25, end: 140 });
  range.dispose();
  source.dispose();
});

test('a forward batch without visible retained items still advances by the full batch size', () => {
  const source = new ObservableValue(batch(100), 'test');
  const range = new MessageRange(source);
  const checked = [];
  range.setKeepStart((index) => {
    checked.push(index);
    return false;
  });
  source.publish('test', batch(300));
  assert.deepEqual(range.info.read, { start: 220, end: 300 });
  assert.ok(checked.length <= 80);
  assert.ok(checked.every((index) => index >= 20 && index < 100));
  range.dispose();
  source.dispose();
});
