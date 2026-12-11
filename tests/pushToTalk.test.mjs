import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
const result = await build({
  stdin: {
    contents:
      "export { CallControl } from './src/app/plugins/call/CallControl.ts'; export { CallControlState } from './src/app/plugins/call/CallControlState.ts';",
    resolveDir: process.cwd(),
    sourcefile: 'ptt-test.ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { CallControl, CallControlState } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64')
);
function setup() {
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  const audio = { muted: false };
  const sent = [];
  const control = new CallControl(
    new CallControlState(true, false, true, false, false),
    {
      transport: {
        send: async (_type, payload) => {
          sent.push(payload);
          return {};
        },
      },
    },
    { contentDocument: { querySelectorAll: () => [audio] } }
  );
  return { control, sent, audio };
}
test('push-to-talk gates the outgoing microphone while preserving participant audio', async () => {
  const { control, sent, audio } = setup();
  control.setPushToTalk(true);
  assert.equal(sent.at(-1).audio_enabled, false);
  control.applySound();
  assert.equal(audio.muted, false);
  control.setPushToTalkKeyPressed(true);
  assert.equal(sent.at(-1).audio_enabled, true);
  assert.equal(control.state.read.pushToTalkKeyActive, true);
  await Promise.resolve();
  control.onMediaState({ detail: { data: { audio_enabled: false } } });
  assert.equal(sent.at(-1).audio_enabled, true);
  assert.equal(control.microphone, true);
  assert.equal(control.sound, true);
  control.setPushToTalkKeyPressed(false);
  assert.equal(sent.at(-1).audio_enabled, false);
  assert.equal(control.microphone, true);
  control.dispose();
});
test('arming and disarming PTT while the key is released resolves without a widget echo', async () => {
  const { control, sent } = setup();
  control.setPushToTalk(true);
  const count = sent.length;
  await control.toggleMicrophone();
  assert.equal(control.microphone, false);
  await control.toggleMicrophone();
  assert.equal(control.microphone, true);
  assert.equal(sent.length, count);
  control.dispose();
});
