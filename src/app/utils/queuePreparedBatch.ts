/** Prepare and validate the entire batch before making any item visible in the outbox. */
export async function queuePreparedBatch<T, P>(
  items: T[],
  prepare: (item: T) => Promise<P>,
  queue: (prepared: P) => Promise<unknown>,
  committed: (item: T, index: number) => void,
  validate: () => void
): Promise<void> {
  const prepared: P[] = [];
  for (let index = 0; index < items.length; index += 1) {
    // Crypto preparation for a room shares the outbound encryption session.
    // eslint-disable-next-line no-await-in-loop
    prepared.push(await prepare(items[index]));
  }
  validate();
  for (let index = 0; index < prepared.length; index += 1) {
    // Keep commits ordered so a retry contains only items that were not queued.
    // eslint-disable-next-line no-await-in-loop
    await queue(prepared[index]);
    committed(items[index], index);
  }
}
