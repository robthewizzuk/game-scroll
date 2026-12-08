// What the app and its kits started a moment ago, for the feed's hitch log (src/hitches.js): when a frame of the feed
// comes late, the log lists what was noted here in the frames before it (the graphics device made, shaders made ahead,
// kept shader texts read, a card made or let go...). Notes only: nothing here waits or decides anything.
const ring = [], MOST = 60;
/** Notes that `what` starts (or happened) now. Returns a function to call when it is done, which notes how long it took. */
export function hitchNote(what) {
  const t = typeof performance !== 'undefined' ? performance.now() : 0, e = [t, String(what), 0];
  ring.push(e); if (ring.length > MOST) ring.shift();
  return () => { e[2] = (typeof performance !== 'undefined' ? performance.now() : t) - t; };
}
/** The notes from `from` to `to` (performance.now() times), oldest first: [at, what, ms it took (0: not said)]. */
export const hitchNotes = (from, to) => ring.filter(e => e[0] >= from && e[0] <= to || e[2] > 0 && e[0] < from && e[0] + e[2] >= from);
