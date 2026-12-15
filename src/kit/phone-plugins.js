// Each native bridge has more than one consumer. Register once, lazily on the first import
// of a consumer, including in builds where only one of the two features is present.
import { Capacitor, registerPlugin } from '@capacitor/core';

const bridges = new Map();
export function phonePlugin(name) {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable(name)) return null;
  if (!bridges.has(name)) bridges.set(name, registerPlugin(name));
  return bridges.get(name);
}

// A listener can finish registering after its owner is gone. Keep the stop synchronous,
// then remove the actual handle as soon as it becomes available.
export function unsubscribe(handles) {
  if (!handles) return;
  for (const handle of handles) Promise.resolve(handle).then(h => h.remove()).catch(() => {});
}
