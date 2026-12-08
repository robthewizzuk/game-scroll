// Pattern words in a prompt (gs.models.generate): 'a camo tank', 'a polka dot mug', 'a checkered vase', 'a tartan scarf',
// 'a leopard print hat', 'a zebra striped sofa', 'a rainbow umbrella', 'a glittery crown', 'a gingham shirt'. The words are
// kept from the network (gen-change.js strips them: it reads 'a mug'), and the thing's main material becomes the
// `pattern` recipe (recipes.js) in the pattern's colours. A colour named goes where that pattern leads with it ('a pink
// camo car' is pink camo, 'a red gingham shirt' red checks on white); a second colour named is the other ('a blue and
// white polka dot mug'). An animal keeps its own coat, a tree its leaves. Kit use only.

// the patterns: their words (two words first), the recipe's kind, its colours, and which colour a named one takes
// (lead: 'colour' the ground, 'a' the pattern's own)
const KINDS = {
  camo: { kind: 0, count: 4, lead: 'colour', matt: true, look: { colour: '#5d6b3a', a: '#3a4428', b: '#8a7a52', c: '#1f2218' } },
  dots: { kind: 1, count: 6, lead: 'colour', own: true, look: { colour: '#c8302e', a: '#f6f2e8' } },
  checks: { kind: 2, count: 6, lead: 'a', look: { colour: '#f4f2ea', a: '#1a1a1e' } },
  tartan: { kind: 3, count: 3, lead: 'colour', cloth: true, look: { colour: '#b8202a', a: '#1e4a2c', b: '#1a2238', c: '#e8c840' } },
  leopard: { kind: 4, count: 4, lead: 'colour', look: { colour: '#d8a860', a: '#2a1c12', b: '#8a5a2a' } },
  zebra: { kind: 5, count: 5, lead: 'a', look: { colour: '#f2f0ea', a: '#1a1a1c' } },
  tiger: { kind: 6, count: 6, lead: 'colour', look: { colour: '#e08a2a', a: '#1a1410' } },
  rainbow: { kind: 7, count: 1, lead: 'colour', look: { colour: '#d8302e' } },
  glitter: { kind: 8, count: 4, lead: 'colour', own: true, look: { colour: '#c8a8e0' } },
  gingham: { kind: 9, count: 6, lead: 'a', cloth: true, look: { colour: '#f6f4ee', a: '#c8302e' } },
};
// camo's other grounds: desert, snow, urban (woodland the default)
const CAMO = {
  desert: { colour: '#c8b08a', a: '#a08660', b: '#e0cfa8', c: '#7a6448' }, sand: { colour: '#c8b08a', a: '#a08660', b: '#e0cfa8', c: '#7a6448' },
  snow: { colour: '#e8ecee', a: '#b8c0c4', b: '#8a949a', c: '#5a6268' }, arctic: { colour: '#e8ecee', a: '#b8c0c4', b: '#8a949a', c: '#5a6268' },
  winter: { colour: '#e8ecee', a: '#b8c0c4', b: '#8a949a', c: '#5a6268' }, urban: { colour: '#8a8c90', a: '#5a5c60', b: '#c0c2c4', c: '#2a2c30' },
  city: { colour: '#8a8c90', a: '#5a5c60', b: '#c0c2c4', c: '#2a2c30' }, woodland: null, jungle: null, forest: null,
};
const PHRASES = [
  [/\b(?:(desert|sand|snow|arctic|winter|urban|city|woodland|jungle|forest)\s+)?(?:camo|camouflage|camouflaged)(?:\s+(?:print|pattern|patterned|painted))?\b/, 'camo'],
  [/\b(?:(?:with|in|covered in)\s+)?(?:polka[\s-]?dots?(?:ted)?|polkadots?|spotty|dotty|dotted)(?:\s+(?:print|pattern|patterned))?\b/, 'dots'],
  [/\b(?:checkered|chequered|checked|checkerboard|chequerboard|checkered|chequer|checker)(?:\s+(?:print|pattern|patterned))?\b/, 'checks'],
  [/\b(?:tartan|plaid)(?:\s+(?:print|pattern|patterned))?\b/, 'tartan'],
  [/\b(?:leopard|cheetah|jaguar|animal)\s+(?:print|printed|spotted|spots|skin|pattern|patterned)\b/, 'leopard'],
  [/\b(?:zebra)\s+(?:print|printed|striped|stripes|stripe|stripy|skin|pattern|patterned)\b/, 'zebra'],
  [/\b(?:tiger)\s+(?:print|printed|striped|stripes|stripe|stripy|skin|pattern|patterned)\b/, 'tiger'],
  [/\b(?:rainbow)(?:\s+(?:coloured|colored|striped|stripes|print|pattern|patterned))?\b(?!$)/, 'rainbow'],
  [/\b(?:glitter|glittery|glittering|glittered|sequinned|sequined|sequin)\b/, 'glitter'],
  [/\b(?:gingham)(?:\s+(?:print|pattern|patterned))?\b/, 'gingham'],
];
/** Every pattern phrase, for gen-change.js to keep from the network ('a polka dot mug' reads 'a mug'). */
export const PATTERN_PHRASE = new RegExp(PHRASES.map(([re]) => re.source).join('|'), 'g');
/** Whether a word is one of a pattern's (for the words a thing is said with, generate.js plainOf). */
export const PATTERN_WORD = /^(camo|camouflage|camouflaged|polka|dot|dots|dotted|dotty|spotty|polkadot|polkadots|checkered|chequered|checkerboard|chequerboard|tartan|plaid|gingham|glitter|glittery|glittering|glittered|sequinned|sequined|sequin|print|printed|pattern|patterned)$/;

/**
 * The pattern a prompt names: { name, look } (look: the `pattern` recipe's), or null. `colours`: the colours named, in
 * order (generate.js reads them); `own`: the thing's own main colour, which dots and glitter go on when none is named.
 * The last word naming a thing is that thing, not a pattern ('a rainbow' is the rainbow).
 */
export function patternOf(text, colours = [], own) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim() + ' ';
  let found = null;
  for (const [re, name] of PHRASES) { const m = t.trimEnd().match(re); if (m && (!found || m.index < found.at)) found = { name, at: m.index, ground: m[1] }; }
  if (!found) return null;
  const P = KINDS[found.name], look = { ...P.look, kind: P.kind, count: P.count };
  if (found.name === 'camo' && found.ground && CAMO[found.ground]) Object.assign(look, CAMO[found.ground]);
  const [first, second] = colours;
  if (first) {
    look[P.lead] = first;
    if (found.name === 'camo') { look.a = shade(first, .62); look.b = shade(first, 1.35); look.c = shade(first, .3); }   // ('pink camo': its blotches pinks too)
    if (found.name === 'tartan') look.a = shade(first, .45);
    if (found.name === 'leopard') look.b = shade(first, .6);
  } else if (P.own && own) look.colour = own;
  if (second) look[P.lead === 'colour' ? 'a' : 'colour'] = second;
  return { name: found.name, cloth: !!P.cloth, matt: !!P.matt, look };
}
// a colour lighter or darker (k above 1 lighter, toward white; under 1 darker)
function shade(hex, k) {
  const n = parseInt(String(hex).replace('#', ''), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255];
  const out = c.map(v => Math.round(k >= 1 ? v + (255 - v) * Math.min(1, k - 1) : v * k));
  return '#' + out.map(v => v.toString(16).padStart(2, '0')).join('');
}

// how glossy a pattern is on the stuff it goes on: cloth matt, glazed and painted things shiny
const GLOSS = { fabric: .1, leather: .25, tarp: .15, plastic: .7, paint: .7, hull: .55, brushed: .6, metal: .5, crystal: .8, wood: .35, planks: .3 };

/**
 * A spec with its pattern on: the main material (a sculpt's first, a builder's main) the `pattern` recipe, its colour
 * gone (the pattern is its colour), spec.pattern its name. An animal or a tree as it was. `colours`: the colours named.
 */
export function patterned(spec, said, colours = []) {
  if (!spec || spec.domain === 'creature' || spec.domain === 'tree') return spec;
  const m0 = Array.isArray(spec.materials) ? spec.materials[0] : spec.materials?.main;
  const ownCol = (Array.isArray(m0) ? m0[1]?.colour : undefined) ?? (spec.domain === 'sculpt' ? spec.colour : undefined);
  const p = patternOf(said, colours, ownCol);
  if (!p) return spec;
  const was = Array.isArray(m0) ? m0[0] : null, look = { ...p.look, gloss: p.cloth ? .1 : p.matt ? .2 : GLOSS[was] ?? .45 };
  const out = { ...spec, pattern: p.name };
  if (Array.isArray(spec.materials) && spec.materials.length) out.materials = [['pattern', look], ...spec.materials.slice(1)];
  else out.materials = { ...(spec.materials && !Array.isArray(spec.materials) ? spec.materials : {}), main: ['pattern', look] };
  delete out.colour;
  if (out.options?.colour) { out.options = { ...out.options }; delete out.options.colour; }
  return out;
}
