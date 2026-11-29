// Kit test part "hear-turns": node scripts/kit-test.mjs hear-turns   (every part: npm run kit-test)
// Taking turns with a character (turns.js, conversation.js): talking over it, "mm-hm", when the player has finished,
// its own voice coming back through the mic, and the Conversation loop with a made-up Voice.
import assert from 'node:assert/strict';

const { OwnWords, isBargeIn, isBackchannel, isPureHush, settleDelay, sameWords } = await import('../../src/kit/turns.js');
{
  let t = 0; const own = new OwnWords({ now: () => t });
  own.saying('Wait a moment, the dragon is red and very magical');
  assert.ok(!isBargeIn('wait', own.yours('wait')), 'its own "wait" coming back through the mic is not the player');
  assert.ok(!isBargeIn('the dragon is', own.yours('the dragon is')), 'its own words are not the player');
  assert.ok(!isBargeIn('the magic dragon', own.yours('the magic dragon')), 'its own words misheard (magical / magic) are not the player');
  assert.ok(isBargeIn('make a castle now', own.yours('make a castle now')), 'new words of the player talk over it');
  assert.ok(isBargeIn('hey pip stop', own.yours('hey pip stop'), { names: ['Pip'] }), 'its name stops it');
  assert.ok(isBargeIn('hang on', null), 'with no echo check a stop word counts');
  own.said(); t += 5000;
  assert.deepEqual(own.yours('the dragon').yours, ['the', 'dragon'].filter(w => w.length > 2), 'its words count as its own only for a while after');
  assert.ok(isBackchannel('mm-hm') && isBackchannel('oh wow') && isBackchannel('uh huh') && isBackchannel('ha ha'), 'backchannels');
  assert.ok(!isBackchannel('yeah but') && !isBackchannel('no') && !isBackchannel('i think so'), 'not backchannels');
  assert.ok(isPureHush('never mind') && isPureHush("that's enough") && isPureHush('Pip, quiet!', { names: 'pip' }), 'hushes');
  assert.ok(!isPureHush('stop the music'), '"stop the music" asks for something');
  assert.equal(settleDelay('yes'), 320); assert.equal(settleDelay('b4', { quick: ['b4'] }), 320);
  assert.equal(settleDelay('I want a red and'), 1100); assert.equal(settleDelay('hello there'), 420); assert.equal(settleDelay('make me a big castle'), 580);
  assert.ok(sameWords('i want two', 'i want to') && !sameWords('i want', 'i want more'), 'sameWords');
}

// the loop, with a Voice made up of what a recogniser would give
{
  const { Conversation } = await import('../../src/kit/conversation.js');
  let t = 0;
  const voice = { listening: true, want: true, text: '', early: '', speakingNow: false, q: [], talkingNow: false,
    talking(on) { this.talkingNow = on; }, settle(ms, now) { if (this.text && this.text !== this.early && now - this.at >= ms) { this.q.push({ text: this.text, more: !!this.early, at: this.at }); this.early = this.text; return true; } return false; },
    turn() { return this.q.shift() || null; }, start: async () => true, stop() {} };
  const say = (text, at = t) => { voice.text = text; voice.at = at; voice.speakingNow = !!text; };
  const talk = new Conversation({ voice, names: ['Pip'], echo: false, now: () => t });
  const step = (o, s = .1) => { t += s * 1000; return talk.update(s, o); };
  // their turn ends at a pause that sounds finished
  say('make me a castle');
  let e = step({}); assert.equal(e.state, 'hearing'); assert.equal(e.take, null);
  const takes = []; for (let i = 0; i < 6; i++) { e = step({}); if (e.take) takes.push(e.take.text); }
  assert.deepEqual(takes, ['make me a castle'], 'a finished-sounding pause ends their turn, once');
  // a pause after "and" waits longer
  voice.early = ''; say('a red one and'); e = step({});
  for (let i = 0; i < 6; i++) { e = step({}); assert.equal(e.take, null, 'after "and" it waits'); }
  // while it talks: "mm-hm" is a nod, new words stop it, its own voice is not the player
  voice.early = ''; voice.q = []; say('');
  talk.saying('Here is your castle with a moat and a drawbridge');
  say('mm-hm'); e = step({ speaking: true });
  assert.ok(e.nod && !e.stop, '"mm-hm" while it talks is a nod');
  assert.equal(voice.talkingNow, true, 'the voice is told its own voice is playing');
  say('castle with a moat'); e = step({ speaking: true });
  assert.ok(!e.stop, 'its own words coming back do not stop it');
  say('no make it blue'); e = step({ speaking: true });
  assert.ok(/talked over/.test(e.stop || ''), 'the player talking over it stops it: ' + e.stop);
  say('hey'); voice.speakingNow = true; e = step({ speaking: true });
  assert.ok(e.duck, 'its voice dips the moment they talk over it');
  // a "yeah" said as it asks something answers it
  say(''); voice.speakingNow = false; talk.said(); talk.saying('Shall I make it bigger?');
  voice.q.push({ text: 'yeah', more: false, at: t }); e = step({ speaking: true });
  assert.equal(e.take, null, 'held while it talks');
  e = step({}); assert.equal(e.take?.text, 'yeah', 'a "yeah" as it asked something answers it');
  // "stop" while it thinks: hushed, nothing to answer
  voice.q.push({ text: 'stop', more: false, at: t }); e = step({ thinking: true });
  assert.ok(/hushed/.test(e.stop || '') && !e.take, '"stop" while it thinks hushes it');
  console.log('hear-turns: own voice, talking over, backchannels, hushes, pauses, the loop ok');
}
