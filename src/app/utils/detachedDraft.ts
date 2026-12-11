const detachedDrafts = new WeakMap<object, { source: readonly unknown[]; saved: unknown[] }>();

/** Record which editor snapshot produced the draft saved when a composer closes. */
export function rememberDetachedDraft<T>(editor: object, source: readonly T[], saved: T[]) {
  detachedDrafts.set(editor, { source, saved });
}

/** Consume only the saved draft owned by this successful send, preserving later drafts. */
export function clearDetachedDraft<T>(
  editor: object,
  source: readonly T[],
  setDraft: (update: (current: T[] | undefined) => T[] | undefined) => void
) {
  const detached = detachedDrafts.get(editor);
  if (!detached || detached.source !== source) return;
  detachedDrafts.delete(editor);
  setDraft((current) => (current === detached.saved ? undefined : current));
}
