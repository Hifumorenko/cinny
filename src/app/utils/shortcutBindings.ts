import { createSerialTaskQueue } from './serialTasks';

/** Registration and cleanup for a shortcut must finish before its next owner registers it. */
export function createShortcutBindings<E>(
  register: (shortcut: string, handler: (event: E) => void) => Promise<void>,
  unregister: (shortcut: string) => Promise<void>,
  onError: (error: unknown) => void
) {
  const enqueue = createSerialTaskQueue<string>();
  return (shortcut: string, handler: (event: E) => void) => {
    let active = true;
    let registered = false;
    enqueue(shortcut, async () => {
      if (!active) return;
      await register(shortcut, (event) => {
        if (active) handler(event);
      });
      registered = true;
    }).catch(onError);
    return () => {
      active = false;
      enqueue(shortcut, async () => {
        if (registered) {
          await unregister(shortcut);
          registered = false;
        }
      }).catch(onError);
    };
  };
}
