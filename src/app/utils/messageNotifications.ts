import type { PushRule, PushRules, PushRuleCondition } from 'neurone/lib/api/types';

export type NotificationEvent = { type: string; sender: string; room_id: string; content: object };
export type PushContext = {
  userId: string;
  displayName?: string;
  memberCount?: number;
  senderPower?: number;
  notificationPower?: Record<string, number>;
};
const property = (object: unknown, key: string): unknown => {
  const parts = key.match(/(?:\\.|[^.])+/g) ?? [];
  return parts.reduce<unknown>(
    (value, part) =>
      value && typeof value === 'object'
        ? (value as Record<string, unknown>)[part.replace(/\\(.)/g, '$1')]
        : undefined,
    object
  );
};
const escapeLiteral = (text: string): string => text.replace(/[.*+?^$|{}()[\]\\]/g, '\\$&');
const glob = (value: unknown, pattern: string, word = false): boolean => {
  if (typeof value !== 'string') return false;
  let escaped = false;
  let source = '';
  Array.from(pattern).forEach((character) => {
    if (escaped) {
      source += escapeLiteral(character);
      escaped = false;
    } else if (character === '\\') escaped = true;
    else if (character === '*') source += '.*';
    else if (character === '?') source += '.';
    else source += escapeLiteral(character);
  });
  if (escaped) source += '\\\\';
  try {
    return new RegExp(word ? `(?:^|\\W)${source}(?:$|\\W)` : `^${source}$`, 'is').test(value);
  } catch {
    return false;
  }
};
const conditionMatches = (
  condition: PushRuleCondition,
  event: NotificationEvent,
  context: PushContext
): boolean => {
  const value = condition.key ? property(event, condition.key) : undefined;
  switch (condition.kind) {
    case 'event_match':
      return glob(value, condition.pattern ?? '', condition.key === 'content.body');
    case 'event_property_is':
      return value === condition.value;
    case 'event_property_contains':
      return Array.isArray(value) && value.includes(condition.value);
    case 'contains_display_name':
      return (
        !!context.displayName &&
        new RegExp(`(?:^|\\W)${escapeLiteral(context.displayName)}(?:$|\\W)`, 'i').test(
          typeof property(event, 'content.body') === 'string'
            ? (property(event, 'content.body') as string)
            : ''
        )
      );
    case 'room_member_count': {
      const match = /^(==|<=|>=|<|>)?(\d+)$/.exec(condition.is ?? '');
      if (!match || context.memberCount === undefined) return false;
      const count = Number(match[2]);
      switch (match[1]) {
        case '<':
          return context.memberCount < count;
        case '>':
          return context.memberCount > count;
        case '<=':
          return context.memberCount <= count;
        case '>=':
          return context.memberCount >= count;
        default:
          return context.memberCount === count;
      }
    }
    case 'sender_notification_permission':
      return (
        (context.senderPower ?? 0) >= (context.notificationPower?.[condition.key ?? 'room'] ?? 50)
      );
    default:
      return false;
  }
};
const matchRule = (
  rules: PushRules | undefined,
  event: NotificationEvent,
  context: PushContext
): PushRule | undefined =>
  (['override', 'content', 'room', 'sender', 'underride'] as const)
    .flatMap((kind) => (rules?.global?.[kind] ?? []).map((rule) => ({ kind, rule })))
    .find(({ kind, rule }) => {
      if (!rule.enabled) return false;
      // Explicit mentions supersede the legacy body-matching mention rules.
      // https://spec.matrix.org/latest/client-server-api/#user-and-room-mentions
      if (
        'm.mentions' in event.content &&
        [
          '.m.rule.contains_display_name',
          '.m.rule.contains_user_name',
          '.m.rule.roomnotif',
        ].includes(rule.rule_id)
      )
        return false;
      if (kind === 'room' && rule.rule_id !== event.room_id) return false;
      if (kind === 'sender' && rule.rule_id !== event.sender) return false;
      if (
        kind === 'content' &&
        (!rule.pattern || !glob(property(event, 'content.body'), rule.pattern, true))
      )
        return false;
      return (rule.conditions ?? []).every((condition) =>
        conditionMatches(condition, event, context)
      );
    })?.rule;
export function shouldNotifyMessage(
  rules: PushRules | undefined,
  event: NotificationEvent,
  context: PushContext
): boolean {
  if (event.sender === context.userId) return false;
  const rule = matchRule(rules, event, context);
  if (rule) return rule.actions.includes('notify');
  if (event.type !== 'm.sticker') return false;
  return (
    matchRule(
      rules,
      { ...event, type: 'm.room.message', content: { ...event.content, msgtype: 'm.image' } },
      context
    )?.actions.includes('notify') ?? false
  );
}
