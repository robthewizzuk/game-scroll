// The phone's own built-in AI, for flavour: a shopkeeper's greeting, a riddle, a rival's taunt that
// changes every time. It uses the language model that newer phones already have (Apple Foundation
// Models on iPhones with Apple Intelligence, Gemini Nano on Android phones with AICore, the browser's
// built-in model on the web where there is one), so the app downloads nothing and nothing leaves the
// phone. Older phones don't have one: every ask() has a written fallback, and games must work the
// same way without it. Never make play depend on what it says.
//
//   const { PhoneAI } = gs.phoneai;
//   const ai = new PhoneAI({ persona: 'a grumpy old lighthouse keeper', words: 20 });
//   reset() { ai.ask('Greet the player, who just arrived by boat.', { fallback: 'Mind the rocks.' }).then(t => greeting = t); }
//
// Guard rails, always on: the model is told it's a character in a family game (short, kind, no rude
// words, no personal questions, no real people or brands); answers are cut to `words`, anything
// with a link, an email, a number string or a word on the block list is thrown away for the
// fallback; one ask at a time, at most one every 2 seconds per game, and each answer gives up after
// `timeout` seconds. Answers to the same prompt are kept for the round (so asking every frame is cheap).

import { passLifetime, currentLifetime, roundLifetime, register } from './cleanup.js';
import { phonePlugin } from './phone-plugins.js';

const plugin = phonePlugin('PhoneAI');

const RULES = (persona, words) => [
  `You are ${persona || 'a friendly character'} in a short, family-friendly mobile game.`,
  `Answer in at most ${words} words: one or two short sentences, plain text, no lists or emoji.`,
  'Be playful and kind. Cartoon peril is fine; no gore, no rude or scary words, nothing about real people, brands, politics or religion.',
  'Never ask the player personal questions or for any personal information. Stay in character.',
].join(' ');

// words that should never reach a family game, whatever the model says
const BLOCK = /\b(kill(ed|ing)?|blood|die[sd]?|dead|death|gun|suicide|sex\w*|naked|drugs?|beer|wine|drunk|hate|stupid|idiot|damn|hell|crap|shit\w*|fuck\w*|bitch\w*|bastard|ass(hole)?|dick|piss\w*|porn\w*|nazi\w*|racis\w*)\b/i;
const LINKY = /(https?:\/\/|www\.|\S+@\S+\.\w+|\d{4,})/i;

/** Tidies a model's answer, or null if it shouldn't be shown. */
export function tidy(text, words = 30) {
  if (typeof text !== 'string') return null;
  let t = text.replace(/[*_#`>\[\]]/g, '').replace(/\s+/g, ' ').trim().replace(/^["'“”]+|["'“”]+$/g, '');
  if (!t || BLOCK.test(t) || LINKY.test(t)) return null;
  const list = t.split(' ');
  if (list.length > words) { t = list.slice(0, words).join(' '); const end = Math.max(t.lastIndexOf('.'), t.lastIndexOf('!'), t.lastIndexOf('?')); t = end > 10 ? t.slice(0, end + 1) : t.replace(/[,;:]?$/, '…'); }
  return t.slice(0, 240);
}

let status = null, checking = null, until = 0, asking = null;
const lastAsk = new WeakMap();
/** Check availability once for callers waiting together. Never initiate a model download. */
export async function phoneAIStatus() {
  if (status && performance.now() < until) return status;
  return checking ||= (async () => {
    try {
      if (plugin) status = (await plugin.modelAvailable()).status || 'unavailable';
      else status = await globalThis.window?.LanguageModel?.availability() === 'available' ? 'available' : 'unavailable';
    } catch { status = 'unavailable'; }
    until = performance.now() + 60000;
    return status;
  })().finally(() => { checking = null; });
}

function close(request) {
  try { request.session?.destroy?.(); } catch { /* already stopped */ }
  request.session = null;
}
register('phone-ai', { stop: () => asking?.cancel() });

export class PhoneAI {
  constructor({ persona = '', words = 30, temperature = .8, timeout = 4 } = {}) {
    this.rules = RULES(persona, Math.max(5, Math.min(60, words | 0)));
    this.words = Math.max(5, Math.min(60, words | 0)); this.temperature = temperature; this.timeout = timeout;
    this.kept = new Map(); this.available = null; this.last = null;
    this.owner = passLifetime();
    this.owner?.onRelease(() => this.forget());
    this.ready();
  }
  /** Resolves to true when this phone has a built-in model ready to use. */
  async ready() {
    const ready = (await phoneAIStatus()) === 'available';
    if (this.owner && !this.owner.alive) return false;
    return this.available = ready;
  }
  /** Resolves to a checked answer or the written fallback, including on cancellation. */
  async ask(prompt, { fallback = '', words = this.words, fresh = false } = {}) {
    prompt = String(prompt || '').slice(0, 600);
    if (this.owner && !this.owner.alive) return fallback;
    if (!fresh && this.kept.has(prompt)) return this.kept.get(prompt);
    const player = this.owner?.card || this;
    if (!prompt || asking || performance.now() - (lastAsk.get(player) ?? -Infinity) < 2000) return fallback;

    // Claim the provider before awaiting availability. Only this request may release its slot.
    const scope = currentLifetime() || roundLifetime(this.owner?.card) || this.owner;
    const controller = new AbortController(), { signal } = controller;
    const request = asking = { owner: this, session: null };
    const stopped = new Promise(resolve => {
      request.cancel = () => { request.owner = null; controller.abort(); close(request); resolve(null); };
    });
    const off = scope?.onRelease(request.cancel);
    const timer = setTimeout(request.cancel, this.timeout * 1000);
    const work = (async () => {
      if (!(await this.ready()) || signal.aborted) return null;
      lastAsk.set(player, performance.now());
      if (plugin) return (await plugin.modelAsk({ prompt, instructions: this.rules, maxTokens: Math.round(words * 2.2), temperature: this.temperature })).text;
      const model = globalThis.window?.LanguageModel;
      if (!model || (await model.availability()) !== 'available' || signal.aborted) return null;
      request.session = await model.create({ initialPrompts: [{ role: 'system', content: this.rules }], signal });
      if (signal.aborted) return null;
      return request.session.prompt(prompt, { signal });
    })().catch(() => { until = 0; return null; }).finally(() => {
      close(request);
      // A native backend may keep working past our timeout. Keep it exclusive until it settles.
      if (asking === request) asking = null;
    });
    const answer = await Promise.race([work, stopped]);
    clearTimeout(timer); off?.();
    if (signal.aborted || (scope && !scope.alive)) return fallback;
    const t = tidy(answer, words);
    if (t) { this.kept.set(prompt, t); this.last = t; }
    return t || fallback;
  }
  /** Forgets the answers it kept and drops any late answer for this instance. */
  forget() {
    if (asking?.owner === this) asking.cancel();
    this.kept.clear(); this.last = null;
    return this;
  }
}
