import type { MessageEventWithoutRoomId } from 'neurone/lib/api/types';

/** Group only the rendered window, keeping a visible representative for every run. */
export function getCollapsedEventRuns(
  events: MessageEventWithoutRoomId[],
  indices: number[],
  redacted: Set<string>,
  ignored: Set<string>,
  markerTs?: number
): { suppressed: Set<number>; counts: Map<number, number> } {
  const suppressed = new Set<number>();
  const counts = new Map<number, number>();
  let previous:
    | { index: number; key: string; event: MessageEventWithoutRoomId; count: number }
    | undefined;
  indices.forEach((index) => {
    const event = events[index];
    if (!event || ignored.has(event.sender)) {
      previous = undefined;
      return;
    }
    let key: string | undefined;
    if (redacted.has(event.event_id)) key = 'redacted';
    else if ('state_key' in event) key = `${event.type}:${event.sender}:${event.state_key}`;
    if (!key) {
      previous = undefined;
      return;
    }
    let count = 1;
    if (
      previous &&
      previous.index + 1 === index &&
      previous.key === key &&
      new Date(previous.event.origin_server_ts).toDateString() ===
        new Date(event.origin_server_ts).toDateString() &&
      !(
        markerTs !== undefined &&
        previous.event.origin_server_ts <= markerTs &&
        event.origin_server_ts > markerTs
      )
    ) {
      count = previous.count + 1;
      suppressed.add(previous.index);
      counts.delete(previous.index);
      counts.set(index, count);
    }
    previous = { index, key, event, count };
  });
  return { suppressed, counts };
}
