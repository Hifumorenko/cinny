export type ComposerReply = { userId: string; eventId: string; ping: boolean };
type RelatedContent = {
  'm.relates_to'?: {
    event_id?: string;
    rel_type?: string;
    'm.in_reply_to'?: { event_id?: string };
    is_falling_back?: boolean;
  };
  'm.mentions'?: { user_ids?: string[]; room?: boolean };
};

/** Use the same reply and thread rules for GIFs, stickers, and file uploads. */
export function withComposerRelations<T extends object>(
  content: T & RelatedContent,
  userId: string,
  replyTo?: ComposerReply,
  threadId?: string
): T & RelatedContent {
  const result = { ...content, 'm.mentions': { ...content['m.mentions'] } };
  if (replyTo) result['m.relates_to'] = { 'm.in_reply_to': { event_id: replyTo.eventId } };
  if (threadId)
    result['m.relates_to'] = {
      event_id: threadId,
      rel_type: 'm.thread',
      'm.in_reply_to': { event_id: replyTo?.eventId ?? threadId },
      is_falling_back: !replyTo,
    };
  if (replyTo?.ping && replyTo.userId !== userId)
    result['m.mentions'] = {
      ...result['m.mentions'],
      user_ids: [...new Set([...(result['m.mentions']?.user_ids ?? []), replyTo.userId])],
    };
  return result;
}
