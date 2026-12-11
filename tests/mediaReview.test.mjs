import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { stripTwitterUrlQueries } from '../src/app/plugins/fixupx.ts';

const bundle = await build({
  stdin: {
    contents:
      "export { usePan } from './src/app/hooks/usePan.ts'; export { useBoardResize } from './src/app/hooks/useBoardResize.ts'; export { useMediaGalleryNav } from './src/app/hooks/useMediaGalleryNav.ts';",
    resolveDir: process.cwd(),
    sourcefile: 'media-review.ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [
    {
      name: 'hook-lifecycle',
      setup(builder) {
        builder.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'test' }));
        builder.onResolve({ filter: /styles\/Modal\.css$/ }, () => ({
          path: 'modal',
          namespace: 'test-css',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'test-css' }, () => ({
          contents:
            "export const ModalMedia = 'modal'; export const OverlayBackdropNoAnimation = 'backdrop';",
        }));
        builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
          contents: `
            export const useState = (...args) => globalThis.panTestHooks.useState(...args);
            export const useRef = (...args) => globalThis.panTestHooks.useRef(...args);
            export const useEffect = (...args) => globalThis.panTestHooks.useEffect(...args);
            export const useCallback = (...args) => globalThis.panTestHooks.useCallback(...args);
            export const useId = () => globalThis.panTestHooks.useId();
          `,
        }));
      },
    },
  ],
});
const { usePan, useBoardResize, useMediaGalleryNav } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
);

class ListenerTarget extends EventTarget {
  listeners = new Map();
  addEventListener(type, handler, options) {
    const handlers = this.listeners.get(type) ?? new Set();
    handlers.add(handler);
    this.listeners.set(type, handlers);
    super.addEventListener(type, handler, options);
  }
  removeEventListener(type, handler, options) {
    this.listeners.get(type)?.delete(handler);
    super.removeEventListener(type, handler, options);
  }
  get count() {
    return [...this.listeners.values()].reduce((total, handlers) => total + handlers.size, 0);
  }
}

test('panning releases document listeners on close, blur, and repeated drag starts', (t) => {
  const savedDocument = globalThis.document;
  const savedWindow = globalThis.window;
  const cleanups = [];
  const effects = [];
  const states = [];
  globalThis.document = new ListenerTarget();
  globalThis.window = new ListenerTarget();
  globalThis.panTestHooks = {
    useRef: () => ({ current: undefined }),
    useEffect: (effect) => effects.push(effect),
    useState(initial) {
      const state = { value: initial };
      states.push(state);
      return [
        initial,
        (value) => {
          state.value = typeof value === 'function' ? value(state.value) : value;
        },
      ];
    },
  };
  t.after(() => {
    cleanups.forEach((cleanup) => cleanup());
    globalThis.document = savedDocument;
    globalThis.window = savedWindow;
    delete globalThis.panTestHooks;
  });
  const { onMouseDown } = usePan(true, 2);
  effects.forEach((effect) => {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  });
  const start = (button = 0) => onMouseDown({ button, preventDefault() {} });
  start(1);
  start(2);
  assert.equal(document.count, 0);
  start();
  start();
  assert.equal(document.count, 2);
  assert.equal(window.count, 1);
  document.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 10, movementY: -6 }));
  assert.deepEqual(states[0].value, { translateX: 5, translateY: -3 });
  window.dispatchEvent(new Event('blur'));
  assert.equal(document.count, 0);
  assert.equal(window.count, 0);
  start();
  cleanups.forEach((cleanup) => cleanup());
  assert.equal(document.count, 0);
  assert.equal(window.count, 0);
});

for (const outcome of ['close', 'timeout'])
  test(`gallery preload ${outcome} releases navigation without retaining the key shield`, async (t) => {
    const savedDocument = globalThis.document;
    const savedImage = globalThis.Image;
    const savedFrame = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (callback) => queueMicrotask(callback);
    const effects = [];
    const attributes = new Set();
    let clicked = 0;
    let preloaded = 0;
    let source;
    let target;
    const root = {
      querySelectorAll: () => [source, target],
      setAttribute: (name) => attributes.add(name),
      removeAttribute: (name) => attributes.delete(name),
    };
    source = { getAttribute: () => 'owner:0', closest: () => root };
    target = {
      getAttribute: () => 'target:0',
      querySelector: () => ({ src: 'https://example.test/slow.gif' }),
      click: () => {
        clicked += 1;
      },
    };
    globalThis.document = new ListenerTarget();
    document.querySelectorAll = (selector) =>
      selector === '[data-media-nav]' ? [source, target] : [];
    document.querySelector = () => null;
    globalThis.Image = class {
      complete = false;
      set src(_value) {
        preloaded += 1;
      }
    };
    globalThis.panTestHooks = {
      useState: () => [true, () => {}],
      useId: () => 'owner',
      useEffect: (effect) => effects.push(effect),
      useCallback: (callback) => callback,
    };
    const gallery = useMediaGalleryNav(0, () =>
      assert.fail('a cancelled preload must not close another viewer')
    );
    const cleanups = effects.map((effect) => effect()).filter(Boolean);
    t.after(() => {
      cleanups.forEach((cleanup) => cleanup());
      globalThis.document = savedDocument;
      globalThis.Image = savedImage;
      globalThis.requestAnimationFrame = savedFrame;
      delete globalThis.panTestHooks;
    });
    const navigation = gallery.onNext();
    assert.equal(preloaded, 1);
    assert.equal(document.count, 1);
    if (outcome === 'close') cleanups.forEach((cleanup) => cleanup());
    await navigation;
    assert.equal(clicked, outcome === 'close' ? 0 : 1);
    assert.equal(document.count, 0);
    assert.equal(attributes.size, 0);
    const previousEffects = effects.length;
    useMediaGalleryNav(undefined, () => {});
    effects.slice(previousEffects).forEach((effect) => effect()?.());
  });

test('stripping Twitter queries preserves spoiler delimiters and surrounding HTML', () => {
  const url = 'https://x.com/author/status/123';
  assert.equal(stripTwitterUrlQueries(`||${url}?s=20&t=tracking||`), `||${url}||`);
  assert.equal(
    stripTwitterUrlQueries(`<span data-mx-spoiler><a href="${url}?s=20">${url}?s=20</a></span>`),
    `<span data-mx-spoiler><a href="${url}">${url}</a></span>`
  );
  assert.equal(stripTwitterUrlQueries(`Read ${url}?s=20.\nNext line`), `Read ${url}.\nNext line`);
  assert.equal(
    stripTwitterUrlQueries('https://example.test/?keep=yes'),
    'https://example.test/?keep=yes'
  );
});

test('picker resizing restores selection and listeners on close, blur, cancellation, and release', (t) => {
  const savedDocument = globalThis.document;
  const savedWindow = globalThis.window;
  const effects = [];
  globalThis.document = { body: { style: { userSelect: 'text' } } };
  globalThis.window = new ListenerTarget();
  globalThis.panTestHooks = {
    useRef: () => ({ current: undefined }),
    useEffect: (effect) => effects.push(effect),
    useCallback: (callback) => callback,
  };
  const wrapper = {
    offsetWidth: 432,
    offsetHeight: 450,
    style: { width: '432px', height: '450px' },
  };
  let remembered;
  const start = useBoardResize({ current: wrapper }, (size) => {
    remembered = size;
  });
  const cleanups = effects.map((effect) => effect()).filter(Boolean);
  t.after(() => {
    cleanups.forEach((cleanup) => cleanup());
    globalThis.document = savedDocument;
    globalThis.window = savedWindow;
    delete globalThis.panTestHooks;
  });
  const down = () =>
    start({ x: true, y: true })({
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 100,
      preventDefault() {},
    });
  const pointer = (type, pointerId, clientX = 0, clientY = 0) =>
    window.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX, clientY }));
  for (const end of ['pointerup', 'pointercancel', 'blur', 'close']) {
    down();
    down(); // A second drag must clean up the previous one first.
    assert.equal(window.count, 4);
    assert.equal(document.body.style.userSelect, 'none');
    pointer('pointermove', 2, 50, 25);
    const oldWidth = wrapper.style.width;
    pointer('pointerup', 2);
    assert.equal(window.count, 4);
    pointer('pointermove', 1, 50, 25);
    assert.equal(wrapper.style.width, '482px');
    assert.equal(wrapper.style.height, '525px');
    if (end === 'close') cleanups.forEach((cleanup) => cleanup());
    else if (end === 'blur') window.dispatchEvent(new Event('blur'));
    else pointer(end, 1);
    assert.equal(window.count, 0);
    assert.equal(document.body.style.userSelect, 'text');
    assert.deepEqual(remembered, { width: '482px', height: '525px' });
    if (end === 'pointerup') assert.equal(oldWidth, '432px');
  }
});
