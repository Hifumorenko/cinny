import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rememberDetachedDraft, clearDetachedDraft } from '../src/app/utils/detachedDraft.ts';
import { queuePreparedBatch } from '../src/app/utils/queuePreparedBatch.ts';

test('a late successful send consumes only its own detached composer draft', () => {
  const editor = {};
  const source = [{ text: 'sending' }];
  const saved = structuredClone(source);
  let draft = saved;
  rememberDetachedDraft(editor, source, saved);
  clearDetachedDraft(editor, source, (update) => {
    draft = update(draft);
  });
  assert.equal(draft, undefined);
  assert.equal(source[0].text, 'sending');
});

test('a successful older send preserves later edits and newer saved draft instances', () => {
  const editor = {};
  const sending = [{ text: 'sending' }];
  const edited = [{ text: 'new draft' }];
  const saved = structuredClone(edited);
  let draft = saved;
  const setDraft = (update) => {
    draft = update(draft);
  };
  rememberDetachedDraft(editor, edited, saved);
  clearDetachedDraft(editor, sending, setDraft);
  assert.equal(draft, saved);
  clearDetachedDraft(editor, edited, setDraft);
  assert.equal(draft, undefined);
  const oldSaved = structuredClone(sending);
  rememberDetachedDraft(editor, sending, oldSaved);
  const newerSaved = structuredClone(sending);
  draft = newerSaved;
  clearDetachedDraft(editor, sending, setDraft);
  assert.equal(draft, newerSaved);
});

test('a failed preparation leaves the detached draft intact for retry', async () => {
  const editor = {};
  const source = [{ text: 'retry me' }];
  const saved = structuredClone(source);
  rememberDetachedDraft(editor, source, saved);
  let draft = saved;
  const setDraft = (update) => {
    draft = update(draft);
  };
  const committed = (snapshot) => clearDetachedDraft(editor, snapshot, setDraft);
  await assert.rejects(
    queuePreparedBatch(
      [source],
      async () => {
        throw new Error('preparation failed');
      },
      async () => {},
      committed,
      () => {}
    ),
    /preparation failed/
  );
  assert.equal(draft, saved);
  clearDetachedDraft({}, source, () => assert.fail('an unrelated editor cannot own this draft'));
  await queuePreparedBatch(
    [source],
    async (snapshot) => snapshot,
    async () => {},
    committed,
    () => {}
  );
  assert.equal(draft, undefined);
});
