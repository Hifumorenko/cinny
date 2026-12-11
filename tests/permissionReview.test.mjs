import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/app/hooks/usePermission.ts'],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [
    {
      name: 'permission-dependencies',
      setup(builder) {
        builder.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'test' }));
        builder.onResolve({ filter: /utils\/systemNotifications$/ }, () => ({
          path: 'permission',
          namespace: 'test',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({
          contents:
            path === 'react'
              ? `export const useState = (...args) => globalThis.permissionReview.useState(...args); export const useEffect = (...args) => globalThis.permissionReview.useEffect(...args);`
              : `export const getSystemNotificationPermission = () => globalThis.permissionReview.request();`,
        }));
      },
    },
  ],
});
const { useNotificationPermission } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
);
const flush = () => new Promise((resolve) => setImmediate(resolve));

for (const outcome of ['old response', 'old failure']) {
  test(`notification permissions ignore an ${outcome} after a newer refresh`, async (t) => {
    const savedWindow = globalThis.window;
    const requests = [];
    let effect;
    let permission = 'prompt';
    const updates = [];
    globalThis.window = new EventTarget();
    globalThis.permissionReview = {
      useState: () => [
        'prompt',
        (value) => {
          permission = value;
          updates.push(value);
        },
      ],
      useEffect: (callback) => {
        effect = callback;
      },
      request: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
    };
    useNotificationPermission();
    const cleanup = effect();
    t.after(() => {
      cleanup();
      globalThis.window = savedWindow;
      delete globalThis.permissionReview;
    });
    assert.equal(requests.length, 1);
    window.dispatchEvent(new Event('notification-permission-change'));
    assert.equal(requests.length, 2);
    requests[1].resolve('granted');
    await flush();
    assert.equal(permission, 'granted');
    if (outcome === 'old response') requests[0].resolve('denied');
    else requests[0].reject(new Error('stale IPC failure'));
    await flush();
    assert.deepEqual(updates, ['granted']);
    assert.equal(permission, 'granted');
    window.dispatchEvent(new Event('focus'));
    assert.equal(requests.length, 3);
    cleanup();
    requests[2].resolve('denied');
    await flush();
    window.dispatchEvent(new Event('focus'));
    assert.equal(requests.length, 3);
    assert.equal(permission, 'granted');
  });
}
