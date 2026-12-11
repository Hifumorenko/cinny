import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldNotifyMessage } from '../src/app/utils/messageNotifications.ts';
const context = { userId: '@me:example.test', displayName: 'Me', memberCount: 2, senderPower: 100 };
const event = (type = 'm.room.message', content = { body: 'Hello', msgtype: 'm.text' }) => ({
  type,
  content,
  sender: '@other:example.test',
  room_id: '!room:example.test',
});
const rule = (id, actions, conditions = []) => ({
  rule_id: id,
  enabled: true,
  default: false,
  actions,
  conditions,
});
const defaults = {
  global: {
    underride: [
      rule(
        '.m.rule.message',
        ['notify'],
        [{ kind: 'event_match', key: 'type', pattern: 'm.room.message' }]
      ),
    ],
  },
};
test('all message types and otherwise unmatched stickers notify without mutating the event', () => {
  for (const msgtype of [
    'm.text',
    'm.image',
    'm.file',
    'm.audio',
    'm.video',
    'm.emote',
    'custom.message',
  ])
    assert.equal(shouldNotifyMessage(defaults, event(undefined, { msgtype }), context), true);
  const sticker = event('m.sticker', { body: 'A sticker', url: 'mxc://example.test/sticker' });
  const before = structuredClone(sticker);
  assert.equal(shouldNotifyMessage(defaults, sticker, context), true);
  assert.deepEqual(sticker, before);
});
test('an explicit sticker suppression rule is preserved', () => {
  const rules = {
    global: {
      ...defaults.global,
      override: [
        rule(
          'no-stickers',
          ['dont_notify'],
          [{ kind: 'event_match', key: 'type', pattern: 'm.sticker' }]
        ),
      ],
    },
  };
  assert.equal(shouldNotifyMessage(rules, event('m.sticker'), context), false);
});
test('muted rooms and ignored senders take precedence over sticker fallback', () => {
  const sticker = event('m.sticker');
  for (const global of [
    { ...defaults.global, room: [rule(sticker.room_id, ['dont_notify'])] },
    { ...defaults.global, sender: [rule(sticker.sender, ['dont_notify'])] },
  ])
    assert.equal(shouldNotifyMessage({ global }, sticker, context), false);
});
test('room and sender rules and disabled rules follow Matrix priority', () => {
  const message = event();
  const rules = {
    global: {
      ...defaults.global,
      override: [{ ...rule('disabled', ['dont_notify']), enabled: false }],
      room: [rule(message.room_id, ['notify'])],
      sender: [rule(message.sender, ['dont_notify'])],
    },
  };
  assert.equal(shouldNotifyMessage(rules, message, context), true);
});
test('mentions-only rooms preserve explicit m.mentions and suppress ordinary stickers', () => {
  const mention = rule(
    'mentions',
    ['notify'],
    [
      {
        kind: 'event_property_contains',
        key: 'content.m\\.mentions.user_ids',
        value: context.userId,
      },
    ]
  );
  const rules = { global: { override: [mention], room: [rule(event().room_id, ['dont_notify'])] } };
  assert.equal(shouldNotifyMessage(rules, event('m.sticker'), context), false);
  assert.equal(
    shouldNotifyMessage(
      rules,
      event('m.sticker', { 'm.mentions': { user_ids: [context.userId] } }),
      context
    ),
    true
  );
});
test('content globs, display names, member counts and power conditions match', () => {
  for (const conditions of [
    [{ kind: 'event_match', key: 'content.body', pattern: 'h?llo*' }],
    [{ kind: 'contains_display_name' }],
    [{ kind: 'room_member_count', is: '<=2' }],
    [{ kind: 'sender_notification_permission', key: 'room' }],
  ])
    assert.equal(
      shouldNotifyMessage(
        { global: { override: [rule('test', ['notify'], conditions)] } },
        event(undefined, { body: 'Hello Me!' }),
        context
      ),
      true
    );
});
test('unsupported conditions fail closed and own messages never notify', () => {
  assert.equal(
    shouldNotifyMessage(
      { global: { override: [rule('unknown', ['notify'], [{ kind: 'custom.condition' }])] } },
      event(),
      context
    ),
    false
  );
  assert.equal(
    shouldNotifyMessage(defaults, { ...event(), sender: context.userId }, context),
    false
  );
});

test('event matches escape literal dots and match event properties case-insensitively', () => {
  const rules = {
    global: {
      override: [
        rule(
          'exact',
          ['notify'],
          [{ kind: 'event_match', key: 'type', pattern: 'm.room.message' }]
        ),
      ],
    },
  };
  assert.equal(shouldNotifyMessage(rules, event('mXroomXmessage'), context), false);
  assert.equal(shouldNotifyMessage(rules, event('M.ROOM.MESSAGE'), context), true);
});
test('display names containing wildcard characters are matched literally', () => {
  const rules = {
    global: { override: [rule('name', ['notify'], [{ kind: 'contains_display_name' }])] },
  };
  assert.equal(
    shouldNotifyMessage(rules, event(undefined, { body: 'Hello Me?' }), {
      ...context,
      displayName: 'Me?',
    }),
    true
  );
  assert.equal(
    shouldNotifyMessage(rules, event(undefined, { body: 'Hello Me!' }), {
      ...context,
      displayName: 'Me?',
    }),
    false
  );
});

test('explicit empty mentions suppress legacy name and room rules while legacy events still match', () => {
  const rules = {
    global: {
      override: [
        rule('.m.rule.contains_display_name', ['notify'], [{ kind: 'contains_display_name' }]),
      ],
      content: [{ ...rule('.m.rule.contains_user_name', ['notify']), pattern: 'Me' }],
      room: [rule(event().room_id, ['dont_notify'])],
    },
  };
  assert.equal(
    shouldNotifyMessage(rules, event(undefined, { body: 'Hello Me', 'm.mentions': {} }), context),
    false
  );
  assert.equal(shouldNotifyMessage(rules, event(undefined, { body: 'Hello Me' }), context), true);
});
test('new mentions in edits are evaluated before the default edit-suppression rule', () => {
  const rules = {
    global: {
      override: [
        rule(
          '.m.rule.is_user_mention',
          ['notify'],
          [
            {
              kind: 'event_property_contains',
              key: 'content.m\\.mentions.user_ids',
              value: context.userId,
            },
          ]
        ),
        rule(
          '.m.rule.suppress_edits',
          [],
          [
            {
              kind: 'event_property_is',
              key: 'content.m\\.relates_to.rel_type',
              value: 'm.replace',
            },
          ]
        ),
      ],
      ...defaults.global,
    },
  };
  const content = {
    body: '* edited',
    'm.relates_to': { rel_type: 'm.replace', event_id: '$original' },
  };
  assert.equal(shouldNotifyMessage(rules, event(undefined, content), context), false);
  assert.equal(
    shouldNotifyMessage(
      rules,
      event(undefined, { ...content, 'm.mentions': { user_ids: [context.userId] } }),
      context
    ),
    true
  );
});
test('body globs match line breaks and creator power permits room mentions', () => {
  const rules = {
    global: {
      override: [
        rule(
          'multiline',
          ['notify'],
          [{ kind: 'event_match', key: 'content.body', pattern: 'first*last' }]
        ),
        rule(
          'room mention',
          ['notify'],
          [
            { kind: 'event_property_is', key: 'content.m\\.mentions.room', value: true },
            { kind: 'sender_notification_permission', key: 'room' },
          ]
        ),
      ],
    },
  };
  assert.equal(
    shouldNotifyMessage(rules, event(undefined, { body: 'first\nlast' }), context),
    true
  );
  assert.equal(
    shouldNotifyMessage(rules, event(undefined, { 'm.mentions': { room: true } }), {
      ...context,
      senderPower: Infinity,
    }),
    true
  );
});
