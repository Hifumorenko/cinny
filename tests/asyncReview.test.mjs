import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
const result = await build({
  stdin: {
    contents:
      "export { queuePreparedBatch } from './src/app/utils/queuePreparedBatch.ts'; export { createSerialTaskQueue } from './src/app/utils/serialTasks.ts'; export { createShortcutBindings } from './src/app/utils/shortcutBindings.ts'; export { uploadFilename } from './src/app/utils/uploadFilename.ts'; export { getAudioMsgContent, getFileMsgContent } from './src/app/features/room/msgContent.ts'; export { getImageFilename, getImageCaption, editImageCaption } from './src/app/utils/imageCaption.ts';",
    resolveDir: process.cwd(),
    sourcefile: 'async-review-test.ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const {
  queuePreparedBatch,
  createSerialTaskQueue,
  createShortcutBindings,
  uploadFilename,
  getAudioMsgContent,
  getFileMsgContent,
  getImageFilename,
  getImageCaption,
  editImageCaption,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64')
);
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
};
const flush = () => new Promise((resolve) => setImmediate(resolve));
test('encryption/preparation failure queues no uploads and retains their caption', async () => {
  const queued = [];
  const committed = [];
  let caption = 'caption';
  await assert.rejects(
    queuePreparedBatch(
      ['image', 'file'],
      async (item) => {
        if (item === 'file') throw new Error('encryption failed');
        return item;
      },
      async (item) => queued.push(item),
      (item) => {
        committed.push(item);
        caption = '';
      },
      () => {}
    ),
    /encryption failed/
  );
  assert.deepEqual(queued, []);
  assert.deepEqual(committed, []);
  assert.equal(caption, 'caption');
});
test('attachment changes during preparation abort before any outbox commit', async () => {
  let queued = 0;
  await assert.rejects(
    queuePreparedBatch(
      ['image'],
      async (item) => item,
      async () => {
        queued++;
      },
      () => {},
      () => {
        throw new Error('attachments changed');
      }
    ),
    /attachments changed/
  );
  assert.equal(queued, 0);
});
test('partial queue failure commits only successful files and consumes an already-sent caption', async () => {
  const remaining = ['image', 'file'];
  let caption = 'caption';
  const queued = [];
  await assert.rejects(
    queuePreparedBatch(
      [...remaining],
      async (item) => item,
      async (item) => {
        if (item === 'file') throw new Error('outbox unavailable');
        queued.push(item);
      },
      (item) => {
        remaining.splice(remaining.indexOf(item), 1);
        if (item === 'image') caption = '';
      },
      () => {}
    ),
    /outbox unavailable/
  );
  assert.deepEqual(remaining, ['file']);
  assert.equal(caption, '');
  await queuePreparedBatch(
    [...remaining],
    async (item) => item,
    async (item) => queued.push(item),
    (item) => remaining.splice(remaining.indexOf(item), 1),
    () => {}
  );
  assert.deepEqual(queued, ['image', 'file']);
  assert.deepEqual(remaining, []);
});
test('per-key work remains ordered while independent keys run and failures allow retries', async () => {
  const enqueue = createSerialTaskQueue();
  const gate = deferred();
  const calls = [];
  const first = enqueue('room', async () => {
    calls.push('first');
    await gate.promise;
    throw new Error('failed');
  });
  const failure = assert.rejects(first, /failed/);
  const second = enqueue('room', async () => calls.push('second'));
  await enqueue('other', async () => calls.push('other'));
  assert.deepEqual(calls, ['first', 'other']);
  gate.resolve();
  await failure;
  await second;
  assert.deepEqual(calls, ['first', 'other', 'second']);
});
test('shortcut cleanup waits for pending registration before a new owner registers', async () => {
  const gate = deferred();
  const calls = [];
  const handlers = [];
  let active = 0;
  const bind = createShortcutBindings(
    async (key, handler) => {
      calls.push('register:' + key);
      handlers.push(handler);
      if (handlers.length === 1) await gate.promise;
    },
    async (key) => {
      calls.push('unregister:' + key);
    },
    (error) => {
      throw error;
    }
  );
  const releaseOld = bind('Shift+A', () => {
    active += 1;
  });
  await flush();
  releaseOld();
  const releaseNew = bind('Shift+A', () => {
    active += 10;
  });
  handlers[0]({});
  assert.equal(active, 0);
  gate.resolve();
  await flush();
  await flush();
  assert.deepEqual(calls, ['register:Shift+A', 'unregister:Shift+A', 'register:Shift+A']);
  handlers[1]({});
  assert.equal(active, 10);
  releaseNew();
  await flush();
  assert.equal(calls.at(-1), 'unregister:Shift+A');
});
test('filename choices use the current toggle while preserving originals and extensions', () => {
  const original = new File(['x'], 'holiday.photo.JPG', { type: 'image/jpeg' });
  const uploaded = new File(['x'], 'opaque-id.JPG', { type: 'image/jpeg' });
  assert.equal(uploadFilename(original, uploaded, false), 'holiday.photo.JPG');
  assert.equal(uploadFilename(original, uploaded, true), 'opaque-id.JPG');
  const randomized = uploadFilename(original, original, true);
  assert.notEqual(randomized, original.name);
  assert.ok(randomized.endsWith('.JPG'));
});

test('audio and file contents honor an explicit name without losing their attachment', () => {
  const original = new File(['x'], 'original.mp3', { type: 'audio/mpeg' });
  const file = new File(['x'], 'transport.mp3', { type: 'audio/mpeg' });
  const item = { file, originalFile: original, metadata: { markedAsSpoiler: false } };
  for (const createContent of [getAudioMsgContent, getFileMsgContent]) {
    const content = createContent(item, 'mxc://example.test/media', 'selected.mp3');
    assert.equal(content.filename, 'selected.mp3');
    assert.equal(content.body, 'selected.mp3');
    assert.equal(content.url, 'mxc://example.test/media');
    assert.equal(createContent(item, 'mxc://example.test/media').filename, 'original.mp3');
  }
});

test('caption edits normalize older images without filename while preserving their attachment', () => {
  const source = {
    msgtype: 'm.image',
    body: 'original.png',
    url: 'mxc://example.test/image',
    info: { mimetype: 'image/png', w: 200, h: 100 },
  };
  assert.equal(getImageCaption(source), '');
  const edited = editImageCaption(source, 'A new caption');
  assert.equal(edited.filename, 'original.png');
  assert.equal(edited.body, 'A new caption');
  assert.equal(getImageCaption(edited), 'A new caption');
  assert.equal(getImageFilename(edited), 'original.png');
  assert.equal(edited.url, source.url);
  assert.deepEqual(edited.info, source.info);
  assert.equal(source.filename, undefined);
  assert.equal(source.body, 'original.png');
});

test('removing an encrypted image caption retains its filename and decryption metadata', () => {
  const source = {
    msgtype: 'm.image',
    filename: 'original.jpg',
    body: 'Existing caption',
    file: {
      url: 'mxc://example.test/encrypted',
      key: { k: 'test-key' },
      iv: 'test-iv',
      hashes: { sha256: 'test-hash' },
      v: 'v2',
    },
    info: { mimetype: 'image/jpeg' },
  };
  const cleared = editImageCaption(source, '');
  assert.equal(cleared.body, 'original.jpg');
  assert.equal(getImageCaption(cleared), '');
  assert.equal(getImageFilename(cleared), 'original.jpg');
  assert.deepEqual(cleared.file, source.file);
  assert.deepEqual(cleared.info, source.info);
  assert.equal(source.body, 'Existing caption');
});
