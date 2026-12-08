// Talking while it listens: the game's own sound played through the browser's echo canceller, so the microphone can
// hear the player while a character speaks (gs.hear talkOver(); Conversation turns it on by itself).
//
// The microphone is opened with echoCancellation, but in Chromium browsers (Chrome, Edge, Android Chrome) the echo
// canceller only knows about sound played through WebRTC: the page's Web Audio (a character's voice, the game's sounds)
// reaches the mic as if someone in the room were talking. So a phone had to stop listening while its character spoke,
// and a laptop's mic heard the character say "wait" and took it for the player.
//
// The fix is the well known loopback: the page's whole sound goes into a MediaStream, is sent from one RTCPeerConnection
// to a second one in the same page (nothing leaves the device: the two only talk over the local loop), and plays from
// the second as a call would. The echo canceller then has the game's sound as its reference and takes it out of the
// mic, so what is left is the player. It adds a few tens of milliseconds to the sound, and is only switched on once it
// is seen to carry sound; if it ever stops, the sound goes straight to the speakers again. stopTalkOver() (and the
// end of a round) puts the sound back on the speakers.
//
// Safari (and every iPhone browser) is left alone: it runs the microphone through the system's voice processing, and
// a loopback there has been seen to make the sound quieter and to break playback after a call.
import { audio } from '../sfx.js';

const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
const IOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
const CHROMIUM = /(Chrome|Chromium|Edg|EdgA)\//.test(ua) && !IOS;
const PARAM = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('echo') : null;   // ?echo=off, ?echo=on (for trying it)

/** live: the game's sound plays through the loopback (the mic's echo canceller knows it). why: what happened, for a debug line. */
export const echo = { live: false, why: 'not started' };

let pcs = null, el = null, dest = null, a = null, starting = null, watchT = null;

/** Opus as clean as it goes (a character's voice is the point of it), in short packets so it adds as little delay as it can. */
function hiFi(sdp) {
  const m = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp); if (!m) return sdp;
  const pt = m[1], want = 'maxaveragebitrate=128000;stereo=1;sprop-stereo=1;usedtx=0;useinbandfec=0;maxplaybackrate=48000;minptime=10';
  const fmtp = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
  sdp = fmtp.test(sdp) ? sdp.replace(fmtp, (_, p) => `a=fmtp:${pt} ${p.split(';').filter(x => !/^(maxaveragebitrate|stereo|sprop-stereo|usedtx|useinbandfec|maxplaybackrate|minptime)=/.test(x)).concat(want).join(';')}`)
    : sdp.replace(m[0], `${m[0]}\r\na=fmtp:${pt} ${want}`);
  return /a=ptime:/.test(sdp) ? sdp : sdp.replace(/(m=audio[^\r\n]*\r\n)/, '$1a=ptime:10\r\n');
}

const timeout = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(what)), ms))]);

/** Bytes the second connection has had so far (to see sound really goes through). */
async function received() {
  let n = 0;
  try { (await pcs[1].getStats()).forEach(s => { if (s.type === 'inbound-rtp' && s.kind === 'audio') n += s.bytesReceived || 0; }); } catch { /* closed */ }
  return n;
}

/** The sound goes straight to the speakers again (the loopback is torn down). */
function direct(why) {
  clearInterval(watchT); watchT = null;
  if (echo.live && a) { try { a.end.disconnect(dest); } catch { /* not joined */ } try { a.end.connect(a.ctx.destination); } catch { /* gone */ } }
  echo.live = false; echo.why = why;
  try { el?.pause(); } catch { /* gone */ } if (el) el.srcObject = null; el = null;
  for (const pc of pcs || []) try { pc.close(); } catch { /* closed */ }
  pcs = null; dest = null;
  console.info(`[gs.hear] own voice: straight to the speakers (${why})`);
}

/** The game's sound goes straight to the speakers again. */
export function stopTalkOver() { if (pcs || echo.live) direct('stopped'); starting = null; }

/**
 * Starts the loopback. Call from a tap (the audio element has to be allowed to play). Resolves to echo.live.
 * Safe to call again: it starts once.
 */
export function talkOver() {
  if (starting) return starting;
  return starting = (async () => {
    if (PARAM === 'off') { echo.why = 'off (?echo=off)'; return false; }
    if (!CHROMIUM && PARAM !== 'on') { echo.why = IOS ? 'iPhone or iPad: the system cancels it' : 'not a Chromium browser'; return false; }
    if (typeof RTCPeerConnection === 'undefined') { echo.why = 'no WebRTC'; return false; }
    a = audio(); if (!a?.ctx?.createMediaStreamDestination || !a.end) { echo.why = 'no Web Audio'; return false; }
    try {
      dest = a.ctx.createMediaStreamDestination();
      const one = new RTCPeerConnection(), two = new RTCPeerConnection(); pcs = [one, two];
      one.onicecandidate = e => { if (e.candidate) two.addIceCandidate(e.candidate).catch(() => {}); };
      two.onicecandidate = e => { if (e.candidate) one.addIceCandidate(e.candidate).catch(() => {}); };
      const track = dest.stream.getAudioTracks()[0];
      one.addTrack(track, dest.stream);
      const got = new Promise(r => { two.ontrack = e => r(e.streams[0] || new MediaStream([e.track])); });
      const offer = await one.createOffer(); offer.sdp = hiFi(offer.sdp);
      await one.setLocalDescription(offer); await two.setRemoteDescription(offer);
      const answer = await two.createAnswer(); answer.sdp = hiFi(answer.sdp);
      await two.setLocalDescription(answer); await one.setRemoteDescription(answer);
      const stream = await timeout(got, 3000, 'no track');
      for (const r of two.getReceivers()) { try { r.jitterBufferTarget = 0; } catch { /* older */ } try { r.playoutDelayHint = 0; } catch { /* older */ } }
      el = new Audio(); el.autoplay = true; el.muted = true; el.srcObject = stream;   // (silent while it is checked: else that moment's sound is heard twice)
      await timeout(el.play(), 3000, 'the audio element would not play');
      await timeout(new Promise((ok, no) => {
        const look = () => { const s = one.connectionState; if (s === 'connected') ok(); else if (s === 'failed' || s === 'closed') no(new Error('loop ' + s)); };
        one.onconnectionstatechange = look; look();
      }), 4000, 'the loop did not connect');
      // sound into the loop and see it come out the other side, before the speakers are moved over to it
      a.end.connect(dest);
      const b0 = await received(); await new Promise(r => setTimeout(r, 400));
      if (await received() <= b0) { try { a.end.disconnect(dest); } catch { /* ok */ } throw new Error('no sound came through'); }
      el.muted = false; try { a.end.disconnect(a.ctx.destination); } catch { /* ok */ }
      echo.live = true; echo.why = 'on';
      console.info('[gs.hear] own voice: plays through the echo canceller (it can listen while it talks)');
      // if the loop ever fails (a device change, the tab put to sleep), the sound goes straight out again
      let last = await received(), still = 0;
      watchT = setInterval(async () => {
        if (!echo.live) return;
        const s = one.connectionState;
        if (s === 'failed' || s === 'closed' || s === 'disconnected') return direct('the loop ' + s);
        if (a.ctx.state !== 'running') { still = 0; return; }
        const n = await received(); still = n > last ? 0 : still + 1; last = n;
        if (still >= 3) direct('no sound through the loop');
      }, 2000);
      return true;
    } catch (e) {
      direct(e?.message || String(e));
      return false;
    }
  })();
}
