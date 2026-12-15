// App-only coordination of Game Center and Play Games. Every write needs a complete,
// account-bound read or the revision acknowledged by a previous write. Never infer an
// empty save from a rejected call, an old bridge's response or a missing conflict copy.
import { progress, writeProgress, profileIssue, requireProfile } from './progress.js';

const KEY = 'gs_cloud', name = 'progress';
const id = x => typeof x === 'string' && x.length > 0;
const empty = { acknowledgedBytes: 0, acknowledgedAt: 0 };
const stop = reason => { throw Object.assign(Error(reason), { reason }); };

function readReceipt() {
  const raw = localStorage.getItem(KEY);
  if (raw == null) return null;
  const r = JSON.parse(raw);
  if (!id(r?.account) || ('ack' in r && (!id(r.ack?.revision) || r.ack.revision === 'empty'
    || !Number.isSafeInteger(r.ack.bytes) || r.ack.bytes <= 0 || !Number.isSafeInteger(r.ack.at)))) stop('local');
  return r;
}

function decode(result) {
  const { state, revision, count, all } = result;
  if (!Array.isArray(all) || count !== all.length || !id(revision)
    || ('pending' in result && typeof result.pending !== 'boolean')) stop('incomplete');
  if (state === 'empty' && count === 0 && revision === 'empty' && result.data == null && !result.pending) return [];
  if (state !== 'loaded' || !count || revision === 'empty' || ('data' in result && result.data !== all[0])) stop('incomplete');
  return Array.from(all, text => {
    if (!id(text)) stop('incomplete');
    const copy = JSON.parse(text);
    if (!progress.valid(copy)) stop('corrupt');
    return copy;
  });
}

export function createCloudSync(plugin, notify, onSignedIn, mark = progress.mark()) {
  let status = { state: 'signed-out', pending: false, bytes: 0, ...empty, error: null };
  let player = null, signedIn = false, account = null, revision = null, connected = false, session = 0;
  let edits = 0, timer = 0, running = null, refresh = false, reconnected = false;
  const retryable = () => status.state === 'failed' || status.state === 'queued';
  const report = (state, extra) => {
    status = Object.freeze({ ...status, state, error: null, pending: state !== 'synced' && state !== 'signed-out', ...extra });
    notify();
  };

  let step;
  function verifyBinding() {
    requireProfile();
    const receipt = readReceipt();
    if (!receipt) stop('local');
    if (receipt.account !== account) stop('account');
  }
  async function attempt(reload, interactive) {
    const current = session;
    let remote;
    if (reload || !revision) {
      revision = null; connected = false;
      step = 'sign-in';
      report('signing-in');
      const auth = await plugin.signIn({ interactive, withAccount: true });
      if (session !== current) stop('account');
      signedIn = auth?.signedIn === true;
      player = signedIn ? auth.playerName || null : null;
      if (!signedIn) { report('signed-out', { ...empty, bytes: 0 }); return; }

      // Older Android bridges resolved conflicts during loadGame itself. Never call one
      // without a verified identity, even for a read. Bind before the first provider read
      // so an outage and a restart cannot reassign this profile to the next account.
      if (!id(auth.account)) stop('bridge');
      step = 'local';
      requireProfile();
      const receipt = readReceipt();
      if ((account && auth.account !== account) || (receipt && receipt.account !== auth.account)) stop('account');
      account = auth.account;
      if (!receipt) writeProgress(KEY, JSON.stringify({ account }));
      const ack = receipt?.ack;
      report('loading', ack ? { acknowledgedBytes: ack.bytes, acknowledgedAt: ack.at } : empty);
      verifyBinding();
      step = 'read';
      remote = await plugin.loadGame({ name, account: auth.account });
      if (session !== current || (remote?.account && remote.account !== account)) stop('account');
      if (!id(remote?.account)) stop('incomplete');
      step = 'corrupt';
      const copies = decode(remote);   // validate every section in every copy before mutating anything
      step = 'local';
      verifyBinding();
      if (copies.length) progress.serialize();   // an unreadable local section also bars the merge
      for (const copy of copies) progress.merge(copy, mark);
      revision = remote.revision;
      connected = true;
      onSignedIn();
    }

    step = 'local';
    verifyBinding();
    const sent = edits, sentMark = progress.mark();
    const data = progress.serialize(), bytes = new TextEncoder().encode(data).byteLength;
    let queued = remote?.pending === true;
    if (remote?.all.length !== 1 || remote.all[0] !== data) {
      report('saving', { bytes });
      verifyBinding();
      step = 'write';
      const result = await plugin.saveGame({
        name, data, account, revision,
        description: `${progress.credits} credits · ${progress.gamesWon()} games won`,
      });
      if (session !== current || (result?.account && result.account !== account)) stop('account');
      queued = result?.pending === true && result.acknowledged === false;
      if (result?.account !== account || ('pending' in result && typeof result.pending !== 'boolean')
        || (!queued && (result.acknowledged !== true || result.pending === true)) || result.bytes !== bytes
        || !id(result.revision) || result.revision === 'empty') stop('ack');
      revision = result.revision;
    }
    step = 'local';
    verifyBinding();
    // On Android a local commit can complete before Play Games uploads it. Keep the last
    // confirmed receipt until a subsequent read reports that the upload has settled.
    if (queued) { report(edits === sent ? 'queued' : 'pending', { bytes: edits === sent ? bytes : null }); return; }
    // A successful read of the exact same bytes also confirms the current revision.
    // An older acknowledgement must never clear an edit made while the request was in flight.
    const at = Date.now();
    writeProgress(KEY, JSON.stringify({ account, ack: { revision, bytes, at } }));
    mark = sentMark;
    report(edits === sent ? 'synced' : 'pending', { bytes: edits === sent ? bytes : null, acknowledgedBytes: bytes, acknowledgedAt: at });
  }

  function schedule() {
    if (!timer && !running && status.state === 'pending') timer = setTimeout(() => run(), 4000);
  }
  function run(reload = false, interactive = false) {
    clearTimeout(timer); timer = 0;
    if (running) return running;
    // Claim the queue before calling out to the bridge or any listeners.
    running = Promise.resolve().then(async () => {
      let retried = false;
      do {
        refresh = false;
        try { await attempt(reload, interactive); }
        catch (e) {
          revision = null;            // no further write until another complete read
          const error = ({ ACCOUNT_CHANGED: 'account', CLOUD_CHANGED: 'changed', TOO_LARGE: 'size' })[e?.code] || e?.reason || step;
          const blocked = ['account', 'corrupt', 'incomplete', 'local', 'bridge'].includes(error);
          if (blocked) connected = false;
          if (step === 'sign-in') { signedIn = false; player = null; }
          report(blocked ? 'blocked' : 'failed', { error, ...(error === 'account' ? empty : {}) });
        }
        // A connection can return before the bridge reports the loss. Join
        // simultaneous online events, and never retry a success or a block.
        if (!retried && reconnected && retryable()) { refresh = true; retried = true; }
        reconnected = false;
        reload = refresh; interactive = false;
      } while (refresh || (status.state === 'pending' && document.hidden));
    }).finally(() => { running = null; schedule(); });
    return running;
  }
  progress.onDirty(() => {
    edits++;
    if (status.state === 'synced' || status.state === 'queued') report('pending', { bytes: null });
    schedule();
  });
  const resume = () => { if (running) refresh = true; else run(true); };
  const flush = () => { if (status.state === 'pending') run(); };
  document.addEventListener('visibilitychange', () => document.hidden ? flush() : resume());
  globalThis.addEventListener?.('pagehide', flush);
  globalThis.addEventListener?.('storage', event => {
    if (event.key !== null && event.key !== KEY && event.key !== 'gs_device') return;
    const error = profileIssue();
    if (!error) return;
    session++; connected = false; revision = null;
    clearTimeout(timer); timer = 0;
    report('blocked', { error, ...empty });
  });
  globalThis.addEventListener?.('online', () => {
    if (running) reconnected = true;
    else if (retryable()) resume();
  });

  return {
    get status() { return status; },
    get signedIn() { return signedIn; },
    get player() { return player; },
    get connected() { return connected && !profileIssue(); },
    get account() { return connected && !profileIssue() ? account : null; },
    accountChanged() { session++; connected = false; resume(); },
    retry: (interactive = false) => run(true, interactive),
  };
}
