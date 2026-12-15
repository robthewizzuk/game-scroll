// Bridge to Apple Game Center (iOS) and Google Play Games Services (Android) through the
// local GameServices Capacitor plugin in plugins/game-services. On the web, or before the
// store accounts are set up, progress stays local.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { progress } from './progress.js';
import { TROPHIES, BOARDS, gameBoardId } from './trophies.js';
import { platformId } from './platform-ids.js';

const platform = Capacitor.getPlatform();               // 'ios' | 'android' | 'web'
const native = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('GameServices');
const GS = native ? registerPlugin('GameServices') : null;
/** The native plugin (null on the web); src/hearts.js uses its integrity() call. */
export const nativePlugin = GS;

let cloud, starting, pushed = false, games = [];
let initial = { state: native ? 'signed-out' : 'unavailable', pending: false, bytes: 0, acknowledgedBytes: 0, acknowledgedAt: 0, error: null };
const subs = new Set();
const tell = () => subs.forEach(f => { try { f(services); } catch (e) { console.warn('[game-services] listener', e); } });
const quiet = p => p.catch(e => {
  if (e?.code === 'ACCOUNT_CHANGED' && cloud?.connected) cloud.accountChanged();
  console.warn('[game-services]', e?.message || e);
  return null;
});

async function unlockRemote(trophyId) {
  const id = cloud?.connected && platformId(platform, 'achievement', trophyId);
  if (id) await quiet(GS.unlockAchievement({ id, account: cloud.account }));
}
async function submitRemote(boardId, score) {
  const id = cloud?.connected && platformId(platform, 'leaderboard', boardId);
  if (id && score > 0) await quiet(GS.submitScore({ leaderboardId: id, score: Math.floor(score), account: cloud.account }));
}

/** Push boards after the first complete merge. A slow leaderboard must never delay a save. */
async function pushBoards() {
  if (pushed) return;
  pushed = true;
  for (const t of TROPHIES) if (progress.hasTrophy(t.id)) await unlockRemote(t.id);
  for (const b of BOARDS) await submitRemote(b.id, b.value());
  for (const g of games) if (g.board) await submitRemote(gameBoardId(g.id), progress.best(g.id));
}

async function start(interactive = false) {
  if (!native) return;
  if (!cloud) {
    if (!starting) {
      const mark = progress.mark();   // protect edits even while the native-only module is loading
      starting = import('./cloud-sync.js').then(({ createCloudSync }) => {
        cloud = createCloudSync(GS, tell, () => quiet(pushBoards()), mark);
        if (platform === 'ios') quiet(GS.addListener('signInChange', () => { pushed = false; cloud.accountChanged(); }));
      }).catch(() => {
        starting = null;
        initial = { ...initial, state: 'failed', pending: true, error: 'bridge' };
        tell();
      });
    }
    await starting;
  }
  return cloud?.retry(interactive);
}

export const services = {
  platform,
  get available() { return native; },
  get signedIn() { return cloud?.signedIn || false; },
  get player() { return cloud?.player || null; },
  get sync() { return cloud?.status || initial; },
  retry: () => start(),
  /** Display name of the store's game service, for buttons. */
  get name() { return platform === 'ios' ? 'Game Center' : platform === 'android' ? 'Play Games' : 'Game services'; },
  on(f) { subs.add(f); return () => subs.delete(f); },

  /** Signs in (silently where the platform allows) and syncs. Safe to call more than once. */
  init(list) { games = list; if (!starting) return start(); },
  unlock: unlockRemote,
  /** Reports a finished run: feed-wide boards always, the game's own board if it has one. */
  async reportRun(def) {
    if (!cloud?.connected) return;
    for (const b of BOARDS) await submitRemote(b.id, b.value());
    if (def.board) await submitRemote(gameBoardId(def.id), progress.best(def.id));
  },
  showAchievements() { return cloud?.signedIn ? quiet(GS.showAchievements()) : null; },
  showLeaderboards() { return cloud?.signedIn ? quiet(GS.showLeaderboards()) : null; },
  signIn(list) { games = list; return start(true); },
};
