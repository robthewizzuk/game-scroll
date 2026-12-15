// The same save status appears in the credits panel and Settings. Never show a provider's
// error message, an account identifier or the names of the affected games here.
import { profileIssue, progress } from './progress.js';
import { services } from './services.js';
import { saveStatus, onSaveStatus, retrySaves } from '../saves.js';

const size = n => n.toLocaleString() + ' bytes';

function cloudNote(s) {
  switch (s.state) {
    case 'unavailable': return 'Cloud saves are available in the iOS and Android apps.';
    case 'signed-out': return `Sign in to ${services.name} to sync progress.`;
    case 'signing-in': return `Checking ${services.name}…`;
    case 'loading': return 'Checking cloud progress…';
    case 'pending': return 'Changes are waiting to sync.';
    case 'saving': return `Syncing ${size(s.bytes)}…`;
    case 'queued': return `Play Games has queued ${size(s.bytes)} for upload.`;
    case 'synced': return `${services.name} confirmed ${size(s.acknowledgedBytes)} at ${new Date(s.acknowledgedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;
  }
  switch (s.error) {
    case 'account': return 'Sync paused. Switch back to the original game and cloud accounts, then retry.';
    case 'corrupt': case 'incomplete': return 'Couldn’t read every cloud copy. The originals are protected.';
    case 'local': return 'Sync paused until this device can read and keep your progress.';
    case 'changed': return 'The cloud save changed during sync. Retry to merge the latest progress.';
    case 'read': return 'Couldn’t read cloud progress. No upload was attempted.';
    case 'size': return `The save is too large to upload (${size(s.bytes)}).`;
    case 'write': case 'ack': return 'Upload unconfirmed. Changes are waiting to sync.';
    default: return 'Cloud saves are unavailable right now.';
  }
}

export const saveControls = settings => `<p class="${settings ? 'qa-help' : 'w-note'}" data-save-note role="status"></p>
  <div class="${settings ? 'qa-actions' : 'w-svc'}" data-save-retry><button>Retry saves</button></div>`;

let retrying = false;
// A retry belongs to both panels. The one that began it can close while
// Game Center or Play Games is still checking the save.
const retryListeners = new Set();
function setRetrying(value) {
  retrying = value;
  for (const redraw of retryListeners) redraw();
}
export function drawSaveStatus(panel) {
  const actions = panel.querySelector('[data-save-retry]'), button = actions.querySelector('button');
  const note = panel.querySelector('[data-save-note]');
  if (profileIssue() === 'account') {
    note.textContent = 'Your save profile changed in another window. This page can’t save changes. Reopen the app to continue.';
    actions.style.display = 'none';
    button.disabled = true;
    button.onclick = null;
    return;
  }
  const slots = saveStatus(), sync = services.sync;
  const states = [slots.local, slots.save, progress.storage];
  const blocked = states.includes('blocked'), pending = states.includes('pending');
  const notes = [];
  if (slots.rejected) notes.push('A game sent a save that was invalid or too large. That change wasn’t saved. Only the game can save it again.');
  if (slots.isolated) notes.push('Some phone saves belong to another installation. Restore the original browser or app data to access them.');
  else if (blocked) notes.push('A save on this device is protected. It may need a newer game or another read.');
  if (pending) notes.push('Some changes haven’t been saved on this device. Retry before closing the app.');
  notes.push(cloudNote(sync));
  note.textContent = notes.join(' ');
  const retryCloud = ['failed', 'blocked', 'queued'].includes(sync.state);
  actions.style.display = retryCloud || blocked || pending || retrying ? '' : 'none';
  button.disabled = retrying;
  button.textContent = retrying ? 'Retrying…' : 'Retry saves';
  button.onclick = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      progress.retry();
      await retrySaves();
      if (services.available && (retryCloud || services.signedIn)) await services.retry();
    } finally {
      setRetrying(false);
    }
  };
}

export function watchSaveStatus(panel) {
  const redraw = () => { if (panel.open) drawSaveStatus(panel); };
  retryListeners.add(redraw);
  const listeners = [progress.on(redraw), services.on(redraw), onSaveStatus(redraw)];
  return () => { retryListeners.delete(redraw); listeners.forEach(off => off()); };
}
