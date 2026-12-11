import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getCollapsedEventRuns } from '../src/app/utils/collapsedEvents.ts';
import {
  addGifFavorite,
  removeGifFavorite,
  getGifFavorites,
  isGifFavorite,
  toggleGifFavorite,
} from '../src/app/plugins/gif-favorites.ts';
const gif = (id) => ({
  id,
  sendUrl: 'https://example.test/' + id + '.gif',
  previewUrl: 'https://example.test/' + id + '.gif',
  title: id,
  previewWidth: 100,
  previewHeight: 100,
});
test('GIF favorites preserve legacy order while migrating to chunked account data', async () => {
  const data = new Map([['in.cinny.gif_favorites', { favorites: [gif('new'), gif('old')] }]]);
  const store = {
    readContent: (type) => data.get(type),
    writeContent: async (type, content) => {
      data.set(type, content);
    },
  };
  assert.deepEqual(
    getGifFavorites(store).map((g) => g.id),
    ['new', 'old']
  );
  await addGifFavorite(store, gif('latest'));
  assert.equal(data.get('in.cinny.gif_favorites').version, 2);
  assert.deepEqual(
    getGifFavorites(store).map((g) => g.id),
    ['latest', 'new', 'old']
  );
  await removeGifFavorite(store, 'new');
  assert.deepEqual(
    getGifFavorites(store).map((g) => g.id),
    ['latest', 'old']
  );
});
test('GIF favorites remain packed and deduplicated across chunk boundaries', async () => {
  const data = new Map();
  const store = {
    readContent: (type) => data.get(type),
    writeContent: async (type, content) => {
      data.set(type, content);
    },
  };
  for (let i = 0; i < 102; i++) await addGifFavorite(store, gif(String(i)));
  await addGifFavorite(store, gif('101'));
  await removeGifFavorite(store, '5');
  assert.equal(getGifFavorites(store).length, 101);
  assert.equal(data.get('in.cinny.gif_favorites.0').items.length, 100);
  assert.equal(data.get('in.cinny.gif_favorites.1').items.length, 1);
});

test('GIF picker and message embeds share favorites even when their IDs differ', async () => {
  const data = new Map();
  const store = {
    readContent: (type) => data.get(type),
    writeContent: async (type, content) => {
      data.set(type, content);
    },
  };
  const pickerGif = gif('provider-123');
  const embedGif = { ...pickerGif, id: pickerGif.sendUrl };
  await addGifFavorite(store, pickerGif);
  assert.equal(isGifFavorite(store, embedGif.id), true);
  await addGifFavorite(store, embedGif);
  assert.equal(getGifFavorites(store).length, 1);
  await toggleGifFavorite(store, embedGif);
  assert.deepEqual(getGifFavorites(store), []);
  await addGifFavorite(store, embedGif);
  await toggleGifFavorite(store, pickerGif);
  assert.deepEqual(getGifFavorites(store), []);
});

test('legacy GIF duplicates display once and are all removed when unstarred', async () => {
  const older = gif('provider-123');
  const newer = { ...older, id: older.sendUrl };
  const data = new Map([['in.cinny.gif_favorites', { favorites: [newer, older] }]]);
  const store = {
    readContent: (type) => data.get(type),
    writeContent: async (type, content) => {
      data.set(type, content);
    },
  };
  assert.deepEqual(getGifFavorites(store), [newer]);
  await removeGifFavorite(store, newer.id);
  assert.deepEqual(getGifFavorites(store), []);
});
const events = Array.from({ length: 4 }, (_, i) => ({
  event_id: '$' + i,
  sender: '@a:example.test',
  type: 'm.room.message',
  content: {},
  origin_server_ts: 100000 + i * 1000,
}));
test('collapsed events keep a representative inside the rendered window', () => {
  const result = getCollapsedEventRuns(
    events,
    [1, 2],
    new Set(events.map((e) => e.event_id)),
    new Set()
  );
  assert.deepEqual([...result.suppressed], [1]);
  assert.equal(result.counts.get(2), 2);
});
test('collapsed events never swallow unread markers or ignored-user boundaries', () => {
  const ids = new Set(events.map((e) => e.event_id));
  assert.equal(getCollapsedEventRuns(events, [0, 1, 2], ids, new Set(), 100500).counts.get(2), 2);
  assert.deepEqual([...getCollapsedEventRuns(events, [0, 2], ids, new Set()).suppressed], []);
  assert.equal(
    getCollapsedEventRuns(events, [0, 1], ids, new Set(['@a:example.test'])).counts.size,
    0
  );
});

test('attachment replies retain explicit reply targets, mentions and thread roots', async () => {
  const { withComposerRelations } = await import('../src/app/utils/composerRelations.ts');
  const content = {
    msgtype: 'm.image',
    url: 'mxc://example.test/image',
    'm.mentions': { user_ids: ['@existing:example.test'] },
  };
  const reply = { userId: '@sender:example.test', eventId: '$reply', ping: true };
  const result = withComposerRelations(content, '@me:example.test', reply, '$thread');
  assert.equal(result['m.relates_to']['m.in_reply_to'].event_id, '$reply');
  assert.equal(result['m.relates_to'].event_id, '$thread');
  assert.equal(result['m.relates_to'].is_falling_back, false);
  assert.deepEqual(result['m.mentions'].user_ids, [
    '@existing:example.test',
    '@sender:example.test',
  ]);
  assert.equal(content['m.relates_to'], undefined);
  assert.equal(
    withComposerRelations({}, '@me:example.test', undefined, '$thread')['m.relates_to']
      .is_falling_back,
    true
  );
  assert.deepEqual(withComposerRelations({}, reply.userId, reply)['m.mentions'], {});
  assert.deepEqual(
    withComposerRelations({}, '@me:example.test', { ...reply, ping: false })['m.mentions'],
    {}
  );
});

test('GIF text hiding obeys spoiler wrappers, embed limits, and the preview window', async () => {
  const { hideEmbeddedGifUrl } = await import('../src/app/plugins/gif.ts');
  const url = 'https://example.test/a.gif';
  assert.equal(hideEmbeddedGifUrl('||' + url + '||').body, '');
  assert.equal(hideEmbeddedGifUrl('Hello ' + url).body, 'Hello');
  const many = Array.from({ length: 6 }, (_, index) => 'https://example.test/' + index + '.gif');
  assert.equal(hideEmbeddedGifUrl(many.join(' ')).body, many.join(' '));
  assert.equal(hideEmbeddedGifUrl(url, undefined, ['https://example.test/article']).body, url);
});
