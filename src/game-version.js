// Replay identity belongs to the code the player actually ran. A catalogue
// refresh can publish another version while an older slide is still alive.
// The signed file digest used for downloading is separate from this source
// digest, shared with the unbundled game and the maker's CLI.
const versions = new WeakMap();
export function versionGame(def, source, file, copy) {
  if (typeof def?.make === 'function') {
    const key = /^[a-f0-9]{64}$/.test(source) ? source : file ? 'file:' + file : '';
    versions.set(def.make, { key, copy });
  }
  return def;
}
export const gameVersion = def => versions.get(def?.make)?.key || '';

// Keep the factory and hash together. A catalogue or hot reload can change
// the factory for this ID while a recording of an older card is in flight.
export function freshReplay(def) {
  const copy = versions.get(def?.make)?.copy;
  if (typeof copy !== 'function') return def;
  const next = copy();
  if (next?.id !== def.id || typeof next.make !== 'function') throw Error('Invalid replay game copy');
  return next;
}
