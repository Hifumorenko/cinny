import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/app/hooks/useAsyncCallback.ts'],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [
    {
      name: 'async-hook-dependencies',
      setup(builder) {
        builder.onResolve({ filter: /^(react|react-dom|\.\/useAlive)$/ }, ({ path }) => ({
          path,
          namespace: 'test',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'test' }, ({ path }) => ({
          contents:
            path === './useAlive'
              ? 'export const useAlive = () => () => true;'
              : path === 'react-dom'
              ? 'export const flushSync = (callback) => callback();'
              : `export const useState = (...args) => globalThis.asyncHookReview.useState(...args);
               export const useEffect = (...args) => globalThis.asyncHookReview.useEffect(...args);
               export const useCallback = (callback) => callback;
               export const useRef = (value) => ({ current: value });`,
        }));
      },
    },
  ],
});
const { useAsyncCallbackValue } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
);
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('automatic preview load failures become error state without an unhandled rejection', async (t) => {
  const effects = [];
  const states = [];
  const error = new Error('preview unavailable');
  globalThis.asyncHookReview = {
    useState: (initial) => [initial, (state) => states.push(state)],
    useEffect: (effect) => effects.push(effect),
  };
  t.after(() => {
    delete globalThis.asyncHookReview;
  });
  const [, retry] = useAsyncCallbackValue(async () => {
    throw error;
  });
  effects.forEach((effect) => effect());
  await flush();
  assert.deepEqual(
    states.map((state) => state.status),
    ['loading', 'error']
  );
  assert.equal(states.at(-1).error, error);
  // Explicit callers retain the promise rejection needed for retry/error UI.
  await assert.rejects(retry(), (cause) => cause === error);
  await flush();
  assert.equal(states.at(-1).status, 'error');
});

test('successful automatic preview loads still publish their result', async (t) => {
  const effects = [];
  const states = [];
  globalThis.asyncHookReview = {
    useState: (initial) => [initial, (state) => states.push(state)],
    useEffect: (effect) => effects.push(effect),
  };
  t.after(() => {
    delete globalThis.asyncHookReview;
  });
  const preview = { 'og:title': 'Preview' };
  useAsyncCallbackValue(async () => preview);
  effects.forEach((effect) => effect());
  await flush();
  assert.deepEqual(states.at(-1), { status: 'success', data: preview });
});
