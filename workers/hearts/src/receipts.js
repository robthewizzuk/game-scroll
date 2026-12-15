// Clients retry an immutable batch for up to one day. Retain its random
// key for two days plus the time until daily maintenance next runs.
import { b64u, sha256 } from './util.js';

export const validBatchId = id => id === undefined || typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);

export async function recordReport(db, writes, channel, source, t) {
  if (source?.batch === undefined) {
    // Older clients send independent increments, including identical ones.
    if (writes.length) await db.batch(writes);
    return;
  }
  const id = channel + ':' + source.batch;
  // Fingerprint the original fields. A retried crash can fall on the other
  // side of midnight, or the catalogue may have changed since the first POST.
  // Exclude the rate-limit device key entirely.
  const digest = b64u(await sha256(JSON.stringify([id, source.games, source.info, source.errors])));
  const receipt = db.prepare('INSERT INTO report_receipts (id, digest, at) VALUES (?1, ?2, ?3)')
    .bind(id, digest, Math.floor(t / 1000));
  try {
    // D1 commits the batch atomically. A duplicate key stops all the
    // increments, and a failed increment rolls back the key as well.
    await db.batch([receipt, ...writes]);
  } catch (err) {
    const previous = await db.prepare('SELECT digest FROM report_receipts WHERE id = ?1').bind(id).first();
    if (!previous) throw err;
    return previous.digest === digest ? 'duplicate' : 'conflict';
  }
}

export const pruneReceipts = (db, t = Date.now()) =>
  db.prepare('DELETE FROM report_receipts WHERE at <= ?1').bind(Math.floor(t / 1000) - 2 * 86400).run();
