# The word map for gs.models.generate (src/kit/models/gen-words.js): about twenty thousand English nouns the network
# never saw ('kiwi', 'beagle', 'kayak', 'saxophone'), each to the nearest thing it knows by name ('apple', 'dog',
# 'boat', 'trumpet') and, when the word says one, a colour ('flamingo' is pink). generate() puts the known name in place
# of the unknown word before the network reads the prompt.
#
# How: WordNet's "is a kind of" chain from the word up (a beagle is a hound is a dog), the nearest name on it; failing that
# the nearest name by GloVe word vectors (words used alike). A colour: a colour word in WordNet's definition of it, else
# one GloVe puts clearly nearest. Only nouns for real things (WordNet's physical entities), the 120,000 commonest words.
#
# Needs: pip install nltk gensim; WordNet 3.0 (nltk's 'wordnet', Princeton licence); GloVe 6B 300d (Stanford NLP, Public
# Domain Dedication and License; as gensim's 'glove-wiki-gigaword-300', e.g. huggingface.co/fse/glove-wiki-gigaword-300)
# and the dataset's meta.json (build-dataset.mjs, for the names). Both are only read here: neither ships with the app.
#   NLTK_DATA=<nltk dir> python3 scripts/gen3d-model/word-map.py <glove .model file> [dataDir]
import json, os, re, sys
from nltk.corpus import wordnet as wn
from gensim.models import KeyedVectors

HERE = os.path.dirname(os.path.abspath(__file__))
GLOVE = sys.argv[1]
DATA = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, 'data')
OUT = os.path.join(HERE, '..', '..', 'src', 'kit', 'models', 'gen-words.js')
TOP = 120000

kv = KeyedVectors.load(GLOVE)
meta = json.load(open(os.path.join(DATA, 'meta.json')))
KNOWN = {n: i for n, i in meta['names']}
VOCAB = set(meta['vocab'])
if os.path.exists(os.path.join(HERE, 'data', 'meta.json')): VOCAB |= set(json.load(open(os.path.join(HERE, 'data', 'meta.json')))['vocab'])
# names too general to stand for a thing reached up a chain (a gemstone sculpt is also 'artifact', a prop 'container')
BLOCK = {'artifact', 'container', 'object', 'thing', 'structure', 'device', 'instrument', 'equipment', 'implement', 'covering',
         'commodity', 'matter', 'substance', 'material', 'food', 'dish', 'sweet', 'vine', 'unit', 'item', 'article', 'creation',
         'product', 'plant', 'organism', 'animal', 'whole', 'relic', 'memorial', 'post', 'signal', 'switch', 'charm', 'screen',
         'monitor', 'cable', 'reel', 'skip', 'mesh', 'cone', 'pipe', 'drum', 'well', 'sign', 'post', 'arch', 'spire', 'pot',
         'timer', 'ice', 'peak', 'world planet', 'library', 'idea', 'treasure', 'gold', 'loot', 'riches', 'prize', 'award',
         'monster', 'giant', 'beast', 'shell', 'bug', 'jelly', 'slime', 'blob', 'glass', 'milk', 'lens', 'marble', 'rod', 'stick'}
# kinds of things with no name of their own here, and what stands for them
ANCHOR = {
  'edible_fruit.n.01': 'apple', 'fruit.n.01': 'apple', 'berry.n.01': 'cherry', 'citrus.n.01': 'orange', 'drupe.n.01': 'peach',
  'vegetable.n.01': 'carrot', 'root_vegetable.n.01': 'carrot', 'cruciferous_vegetable.n.01': 'broccoli', 'squash.n.02': 'pumpkin',
  'edible_nut.n.01': 'nut', 'nut.n.01': 'nut', 'legume.n.03': 'nut', 'baked_goods.n.01': 'bread', 'cake.n.03': 'cake', 'cookie.n.01': 'cookie',
  'candy.n.01': 'candy', 'sandwich.n.01': 'sandwich', 'beverage.n.01': 'cup', 'alcohol.n.01': 'bottle',
  'bird.n.01': 'bird', 'fish.n.01': 'fish', 'insect.n.01': 'beetle', 'reptile.n.01': 'lizard', 'snake.n.01': 'snake', 'amphibian.n.03': 'frog',
  'rodent.n.01': 'mouse', 'canine.n.02': 'dog', 'feline.n.01': 'cat', 'bovid.n.01': 'cow', 'equine.n.01': 'horse', 'deer.n.01': 'deer',
  'bear.n.01': 'bear', 'swine.n.01': 'pig', 'primate.n.02': 'monkey', 'marsupial.n.01': 'rabbit', 'cetacean.n.01': 'whale',
  'crustacean.n.01': 'crab', 'mollusk.n.01': 'snail', 'arachnid.n.01': 'spider', 'mammal.n.01': 'dog',
  'tree.n.01': 'tree', 'flower.n.01': 'flower', 'shrub.n.01': 'bush', 'herb.n.01': 'potted plant', 'fungus.n.01': 'mushroom',
  'motor_vehicle.n.01': 'car', 'car.n.01': 'car', 'truck.n.01': 'truck', 'boat.n.01': 'boat', 'ship.n.01': 'ship', 'aircraft.n.01': 'plane',
  'bicycle.n.01': 'bike', 'train.n.01': 'train', 'wheeled_vehicle.n.01': 'car', 'vehicle.n.01': 'car', 'craft.n.02': 'boat', 'spacecraft.n.01': 'rocket',
  'firearm.n.01': 'gun', 'gun.n.01': 'gun', 'sword.n.01': 'sword', 'knife.n.01': 'knife', 'weapon.n.01': 'sword', 'bomb.n.01': 'bomb',
  'musical_instrument.n.01': 'guitar', 'wind_instrument.n.01': 'trumpet', 'stringed_instrument.n.01': 'guitar', 'percussion_instrument.n.01': 'drums',
  'keyboard_instrument.n.01': 'piano', 'clothing.n.01': 't-shirt', 'garment.n.01': 't-shirt', 'headdress.n.01': 'hat', 'hat.n.01': 'hat',
  'footwear.n.02': 'shoe', 'footwear.n.01': 'shoe', 'jewelry.n.01': 'ring', 'bag.n.01': 'backpack', 'bag.n.04': 'backpack', 'toy.n.01': 'teddy bear',
  'ball.n.01': 'ball', 'game_equipment.n.01': 'ball', 'sports_equipment.n.01': 'ball', 'furniture.n.01': 'table', 'seat.n.03': 'chair',
  'table.n.02': 'table', 'bed.n.01': 'bed', 'lamp.n.02': 'lamp', 'source_of_illumination.n.01': 'lamp', 'clock.n.01': 'clock', 'timepiece.n.01': 'clock',
  'kitchen_utensil.n.01': 'saucepan', 'cutlery.n.02': 'fork', 'crockery.n.01': 'plate', 'tableware.n.01': 'plate', 'vessel.n.03': 'jar', 'bottle.n.01': 'bottle',
  'box.n.01': 'box', 'chest.n.02': 'chest', 'hand_tool.n.01': 'hammer', 'tool.n.01': 'hammer', 'edge_tool.n.01': 'battle axe', 'power_tool.n.01': 'screwdriver',
  'home_appliance.n.01': 'fridge', 'electronic_equipment.n.01': 'radio', 'computer.n.01': 'laptop', 'telephone.n.01': 'phone',
  'building.n.01': 'house', 'house.n.01': 'house', 'dwelling.n.01': 'house', 'tower.n.01': 'tower', 'fortification.n.01': 'castle',
  'place_of_worship.n.01': 'castle', 'shelter.n.01': 'tent', 'bridge.n.01': 'bridge', 'rock.n.01': 'rock', 'stone.n.02': 'rock',
  'geological_formation.n.01': 'rock', 'natural_elevation.n.01': 'mountain', 'gem.n.02': 'gem', 'crystal.n.01': 'crystal', 'coin.n.01': 'coin', 'celestial_body.n.01': 'planet', 'star.n.03': 'star', 'mountain.n.01': 'mountain',
  'body_of_water.n.01': 'fountain', 'cloud.n.02': 'cloud', 'statue.n.01': 'statue', 'sculpture.n.01': 'statue', 'figure.n.04': 'statue',
  'proboscidean.n.01': 'elephant', 'rhinoceros.n.01': 'rhino', 'hippopotamus.n.01': 'hippo', 'giant_panda.n.01': 'bear', 'big_cat.n.01': 'lion',
  'robot.n.01': 'robot', 'ghost.n.01': 'blob', 'imaginary_being.n.01': 'monster', 'mythical_monster.n.01': 'dragon',
}
COLOURS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'black', 'white', 'grey']
SAY = {'gray': 'grey', 'scarlet': 'red', 'crimson': 'red', 'violet': 'purple', 'golden': 'yellow', 'tawny': 'brown', 'reddish': 'red',
       'greenish': 'green', 'bluish': 'blue', 'yellowish': 'yellow', 'brownish': 'brown', 'blackish': 'black', 'whitish': 'white'}
PHYS = wn.synset('physical_entity.n.01')
# what people mean by a word asked to be made: an animal or a food, then a made thing, then a plant or a natural one (a
# beaver is the animal, not the hat or the fur; a mole the animal, not the breakwater)
# a word first meaning one of these is not asked for as a thing ('two', 'knee', 'hold', 'classic', 'stuff')
NOT_THINGS = {'noun.quantity', 'noun.body', 'noun.act', 'noun.communication', 'noun.attribute', 'noun.cognition', 'noun.state',
              'noun.time', 'noun.relation', 'noun.substance', 'noun.event', 'noun.feeling', 'noun.process', 'noun.phenomenon'}
KIND_FIRST = {'noun.animal': 0, 'noun.food': 0, 'noun.artifact': 0, 'noun.plant': 1, 'noun.object': 1}
known = lambda n: n in KNOWN and n not in BLOCK
# the family of a thing (fix 3 of the 10,000-thing review: nachos made a saxophone, a condor a t rex): the first of these on
# its "is a kind of" chain. A near name from another family is not taken; when none of its own family is near, the
# family's stand-in is, marked as one ('~'), so a game can say it made a stand-in (food stays food, a bird a bird)
FAMILY = [('bird.n.01', 'bird'), ('fish.n.01', 'fish'), ('insect.n.01', 'beetle'), ('arachnid.n.01', 'spider'), ('reptile.n.01', 'lizard'),
          ('amphibian.n.03', 'frog'), ('crustacean.n.01', 'crab'), ('mollusk.n.01', 'snail'), ('mammal.n.01', 'dog'), ('animal.n.01', None),
          ('food.n.01', 'bread'), ('food.n.02', 'bread'), ('nutriment.n.01', 'bread'), ('plant_part.n.01', 'potted plant'), ('plant.n.02', 'potted plant'),
          ('clothing.n.01', 't-shirt'), ('footwear.n.02', 'shoe'), ('headdress.n.01', 'hat'), ('jewelry.n.01', 'ring'), ('furniture.n.01', 'table'),
          ('furnishing.n.02', 'table'), ('vehicle.n.01', 'car'), ('craft.n.02', 'boat'), ('musical_instrument.n.01', 'guitar'), ('weapon.n.01', 'sword'),
          ('building.n.01', 'house'), ('toy.n.01', 'teddy bear'), ('natural_object.n.01', 'rock'), ('bedclothes.n.01', 'pillow'),
          ('stairway.n.01', 'stairs'), ('movable_barrier.n.01', 'door'), ('window.n.01', 'window'), ('seat.n.03', 'stool'), ('handle.n.01', 'lever'),
          ('floor_cover.n.01', 'rug'), ('blind.n.03', 'curtain')]
# which families may stand for each other: an animal's are its own (a condor is no lizard); food and plants go together (a
# carrot is both), as do clothes, vehicles and boats; 'an animal' alone fits any animal
GROUP = {'bird': 'bird', 'fish': 'fish', 'beetle': 'bug', 'spider': 'bug', 'lizard': 'reptile', 'frog': 'frog', 'crab': 'shellfish', 'snail': 'shellfish',
         'dog': 'mammal', 'bread': 'eat', 'potted plant': 'eat', 't-shirt': 'wear', 'shoe': 'wear', 'hat': 'wear', 'ring': 'wear', 'table': 'furniture',
         'car': 'vehicle', 'boat': 'vehicle', 'guitar': 'music', 'sword': 'weapon', 'house': 'building', 'teddy bear': 'toy', 'rock': 'rock',
         'pillow': 'furniture', 'stairs': 'building', 'door': 'building', 'window': 'building', 'stool': 'furniture', 'lever': 'tool', 'rug': 'furniture',
         'curtain': 'furniture'}
FAMILY_AT = {n: i for i, (n, _) in enumerate(FAMILY)}
for _, n in FAMILY: assert n is None or n in KNOWN, f'family stand-in {n}: not a name the network knows'
def family(syn):
  """the index in FAMILY of the nearest family up a sense's chain (the finest when two are as near), or None"""
  frontier, seen, best = [(syn, 0)], set(), None
  while frontier:
    s, d = frontier.pop(0)
    if s in seen or d > 14: continue
    seen.add(s)
    i = FAMILY_AT.get(s.name())
    if i is not None and (best is None or (d, i) < best): best = (d, i)
    frontier += [(h, d + 1) for h in s.hypernyms() + s.instance_hypernyms()]
  return None if best is None else best[1]
ITEM_NAMES = {}
for n, i in meta['names']: ITEM_NAMES.setdefault(i, []).append(n)
def one_family(m):
  syns = [x for x in wn.synsets(m.replace(' ', '_'), 'n') if x.lexname() in KIND_FIRST and physical(x)] or [x for x in wn.synsets(head(m), 'n')[:2] if x.lexname() in KIND_FIRST and physical(x)]
  return family(syns[0]) if syns else None
def name_family(n, fam_cache={}):
  """the family of what a known name makes, by most of the names of the thing it makes ('raptor' makes the t rex, which is
  also 't rex', 'tyrannosaurus' and 'dinosaur': a lizard's), or None if WordNet knows none of them"""
  if n in fam_cache: return fam_cache[n]
  fams = [f for f in (one_family(m) for m in ITEM_NAMES.get(KNOWN.get(n), [n])) if f is not None and group(f)]
  out = max(fams, key=lambda f: (sum(group(g) == group(f) for g in fams), -fams.index(f))) if fams else None
  fam_cache[n] = out
  return out
ANIMALS = {'bird', 'fish', 'bug', 'reptile', 'frog', 'shellfish', 'mammal'}
def group(f): return None if f is None else 'animal' if FAMILY[f][0] == 'animal.n.01' else GROUP.get(FAMILY[f][1])
def same(fw, fn):
  """a name's family fits a word's: the same group, 'an animal' and any animal, or one of them not known"""
  a, b = group(fw), group(fn)
  if a is None or b is None: return True
  if 'animal' in (a, b): return a in ANIMALS | {'animal'} and b in ANIMALS | {'animal'}
  return a == b
for a, n in ANCHOR.items(): assert n in KNOWN, f'anchor {a} -> {n}: not a name the network knows'
sim = lambda a, b: float(kv.similarity(a, b)) if a in kv and b in kv else 0.0
def head(n): return n.split(' ')[-1]

def physical(syn):
  return any(PHYS in path for path in syn.hypernym_paths())

def target(w, senses):
  """(name, hops, sense, likeness, by anchor, stand-in) of the name nearest a word, or None"""
  best, fam = None, family(senses[0])
  for si, s0 in enumerate(senses[:4]):
    if senses[0].lexname() == 'noun.artifact' and s0.lexname() == 'noun.animal': continue   # (a nutcracker is the tool, not the bird of its rarer sense)
    frontier, seen = [(s0, 0)], set()
    while frontier:
      s, d = frontier.pop(0)
      if s in seen or d > 6: continue
      seen.add(s)
      hits = [l.lower().replace('_', ' ') for l in s.lemma_names()]
      # (a name met as another word's synonym must be used like the word: arugula is also 'rocket', a blimp a 'sausage')
      hits = [(h, False) for h in hits if h != w and known(h) and sim(w, head(h)) >= .12] + ([(ANCHOR[s.name()], True)] if s.name() in ANCHOR else [])
      for h, anchor in hits:
        if not anchor and not same(fam, name_family(h)): continue   # (a condor is no 'raptor': that makes the t rex; an anchor is its own family's)
        score = d + 2 * si - 3 * sim(w, head(h))   # (near it, the commoner sense, and a name used like the word)
        if best is None or score < best[0]: best = (score, h, d, si, sim(w, head(h)), anchor)
      frontier += [(h, d + 1) for h in s.hypernyms() + s.instance_hypernyms()]
  if best: return best[1:] + (False,)
  near = max(((sim(w, n), n) for n in SINGLE if same(fam, name_family(n))), default=(0, None))
  if near[0] >= .45 and (fam is None or name_family(near[1]) is not None): return (near[1], None, None, near[0], False, False)   # (a word of a known family takes a name of one)
  # nothing near enough: the nearest of its own family (said to be a stand-in), else the family's own stand-in
  if fam is not None and FAMILY[fam][1] is not None:
    kin = max(((sim(w, n), n) for n in SINGLE if name_family(n) is not None and group(name_family(n)) == group(fam)), default=(0, None))
    return (kin[1], None, None, kin[0], False, True) if kin[0] >= .4 else (FAMILY[fam][1], None, None, 0.0, True, True)
  return None

def colour(w, senses):
  for s in senses[:1]:
    for t in re.findall(r'[a-z]+', s.definition().lower())[:8]:   # (what it looks like comes first: 'large pink to scarlet...')
      t = SAY.get(t, t)
      if t in COLOURS: return t
  cs = sorted(((sim(w, c), c) for c in COLOURS), reverse=True)
  return cs[0][1] if cs[0][0] >= .3 and cs[0][0] - cs[1][0] >= .04 else None

SINGLE = [n for n in KNOWN if ' ' not in n and n in kv and n not in BLOCK]
# a word the network read only inside a longer name ('lion' of 'lion beast') is mapped too, but not a name's last word
# ('axe' of 'battle axe': the network knows it), nor a word for what a thing is made of or looks like ('brick', 'royal');
# the longer names it is in are listed, so generate() leaves them as they are
HEADS = {n.split(' ')[-1] for n in KNOWN}
LOOKS = set(re.findall(r'[a-z]+', open(os.path.join(HERE, '..', '..', 'src', 'kit', 'models', 'generate.js')).read().split('const PLAIN')[0].split('const NAMED_COLOUR')[1]))
LOOKS |= {'brick', 'stone', 'iron', 'steel', 'bronze', 'wood', 'wool', 'wicker', 'timber', 'maple', 'ebony', 'moss', 'oil', 'paint', 'water', 'honey', 'jam',
          'cream', 'masonry', 'emblem', 'stripe', 'stripes', 'reptile', 'metallic', 'royal', 'grand', 'deep', 'electric', 'round', 'upright', 'hanging', 'six',
          'red', 'blue', 'violet', 'sea', 'light', 'pocket', 'video', 'shot', 'piece', 'hobby', 'colouring', 'grain', 'ray', 'kit', 'acoustic', 'pad', 'pin', 'ping'}
phrases, rows = [], []
DEBUG = open(os.environ['WORDMAP_DEBUG'], 'w') if os.environ.get('WORDMAP_DEBUG') else None
# words whose nearest name would be wrong, said here: a gem's name is a gem in its colour (ruby came out maracas)
FORCE = {'ruby': ('gem', 'red'), 'rubies': ('gem', 'red'), 'emerald': ('gem', 'green'), 'emeralds': ('gem', 'green'), 'sapphire': ('gem', 'blue'),
         'sapphires': ('gem', 'blue'), 'amethyst': ('gem', 'purple'), 'topaz': ('gem', 'yellow'), 'jade': ('gem', 'green'),
         'opal': ('gem', 'white'), 'garnet': ('gem', 'red'), 'locomotive': ('train', None), 'phoenix': ('bird', 'red')}
# stand-ins said here for words no family reaches: an olive is a colour word too, an ottoman first a people
STAND = {'olive': ('grape', 'green'), 'olives': ('grape', 'green'), 'ottoman': ('footstool', None), 'ottomans': ('footstool', None), 'knob': ('lever', None),
         'escalator': ('stairs', None), 'duvet': ('pillow', None), 'shutter': ('window', None), 'fryer': ('frying pan', None), 'tights': ('trousers', None),
         'nutcracker': ('statue', None)}
for w, (t, c) in STAND.items():
  assert t in KNOWN, f'{w} -> {t}: not a name the network knows'
  if t not in phrases: phrases.append(t)
  rows.append(f'{w}:{phrases.index(t)}' + ('' if c is None else f'.{COLOURS.index(c)}') + '~')
for w, (t, c) in FORCE.items():
  assert t in KNOWN, f'{w} -> {t}: not a name the network knows'
  if w in KNOWN: continue
  if t not in phrases: phrases.append(t)
  rows.append(f'{w}:{phrases.index(t)}' + ('' if c is None else f'.{COLOURS.index(c)}') + '!')   # ('!': said here, so not a guess)
done = set()
for w in kv.index_to_key[:TOP]:
  if not re.fullmatch(r'[a-z]{3,}', w): continue
  base = wn.morphy(w, wn.NOUN)
  if base and base != w and re.fullmatch(r'[a-z]{3,}', base): w = base   # (a word GloVe met mostly as its plural, 'nachos': mapped as its one, which generate reads both ways)
  if w in done: continue
  done.add(w)
  if w in KNOWN or w in HEADS or w in LOOKS or w in FORCE or w in STAND: continue
  if w in VOCAB and not any(w in n.split(' ')[:-1] for n in KNOWN): continue   # (a word it read in prompts, not in a name: 'rusty', 'giant')
  many = next((m for m in (w + 's', w + 'es') if m in KNOWN), None)
  if many:   # (one of a name it knows in the plural: 'reed' is 'reeds', not the reed of a trumpet)
    if many not in phrases: phrases.append(many)
    rows.append(f'{w}:{phrases.index(many)}'); continue
  # its senses for real things, by kind (KIND_FIRST), then the commonest (a submarine is a boat before it is a sandwich)
  all_n = wn.synsets(w, 'n')
  # only a word for a thing: its own form (generate reads plurals), one of its two commonest senses a thing (not 'hold', 'two'), and a sense
  # that is an animal, food, made thing, plant or natural object, not a place's or a person's name ('kilimanjaro', 'dictator')
  if wn.morphy(w, wn.NOUN) != w or not any(s.lexname() in KIND_FIRST for s in all_n[:2]) or (all_n[0].lexname() in NOT_THINGS and not any(s.lexname() == 'noun.animal' for s in all_n[:2])): continue   # (a tiger is first a fierce person; an otter first its fur, a sloth first the sin: still the animal)
  senses = sorted((s for s in all_n if s.lexname() in KIND_FIRST and not s.instance_hypernyms() and physical(s)),
                  key=lambda s: (KIND_FIRST[s.lexname()], -sum(l.count() for l in s.lemmas()), all_n.index(s)))
  if not senses: continue
  found = target(w, senses)
  if not found: continue
  t = found[0]
  if DEBUG: DEBUG.write(json.dumps({'w': w, 't': t, 'd': found[1], 'si': found[2], 'sim': round(found[3], 3), 'anchor': found[4], 'stand': found[5], 'lex': senses[0].lexname(), 'syn': senses[0].name()}) + '\n')
  c = colour(w, senses)
  if t not in phrases: phrases.append(t)
  rows.append(f'{w}:{phrases.index(t)}' + ('' if c is None else f'.{COLOURS.index(c)}') + ('~' if found[5] else ''))   # ('~': a stand-in of its family)
print(len(rows), 'words to', len(phrases), 'names')
body = ','.join(rows)
mapped = {r.split(':')[0] for r in rows}
KEEP = sorted(n for n in KNOWN if ' ' in n and any(t in mapped for t in n.split(' ')))

# real words that are one or two letters from a word generate() knows or maps ('skull' is not a 'scull' spelt wrong):
# spelling leaves them alone. By deletes (a word and the words it is near share a form with letters taken out).
def deletes(w, n):
  out, edge = {w}, {w}
  for _ in range(n):
    edge = {e[:i] + e[i + 1:] for e in edge for i in range(len(e))}; out |= edge
  return out
def dist(a, b):
  d = list(range(len(b) + 1))
  for i in range(1, len(a) + 1):
    p, d[0] = d[0], i
    for j in range(1, len(b) + 1):
      p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] != b[j - 1]))
  return d[-1]
targets = [t for t in (mapped | VOCAB) if len(t) >= 3]
REAL_TOP = 80000   # (how far down GloVe's list a word is taken as real: 'skunk' is 40,315th, 'sloth' 50,656th)
near = {}
for t in targets:
  for e in deletes(t, 2): near.setdefault(e, set()).add(t)
REAL = []
for w in kv.index_to_key[:REAL_TOP]:
  if not re.fullmatch(r'[a-z]{4,}', w) or w in mapped or w in VOCAB: continue
  base = wn.morphy(w) or w
  if not any(not x.instance_hypernyms() for x in wn.synsets(base)): continue   # (a word in the dictionary, not a name or a typo GloVe met)
  mx = 2 if len(w) >= 7 else 1
  cands = set().union(*(near.get(e, set()) for e in deletes(w, mx)))
  if any(abs(len(c) - len(w)) <= mx and dist(w, c) <= mx for c in cands): REAL.append(w)
# kept as a Bloom filter (1 in 100 typos taken for a real word, a sixth of the room): generate.js realWord() reads it the same way
def hashes(w):
  a, b = 0x811c9dc5, 0x01000193 ^ len(w)
  for ch in w.encode():
    a = ((a ^ ch) * 0x01000193) & 0xffffffff
    b = (((b ^ ch) * 0x5bd1e995) & 0xffffffff) ^ (b >> 15)
  return a, b | 1
def bloom(words, k=7):
  import base64, math
  m = max(64, math.ceil(-len(words) * math.log(.01) / math.log(2) ** 2 / 8) * 8)
  bits = bytearray(m // 8)
  for w in words:
    a, b = hashes(w)
    for i in range(k): j = (a + i * b) % m; bits[j >> 3] |= 1 << (j & 7)
  return {'k': k, 'm': m, 'bits': base64.b64encode(bytes(bits)).decode()}
print(len(KEEP), 'names kept whole,', len(REAL), 'real words not spelt wrong')
offs, kinds = meta['itemOffsets'], []
for d, dom in enumerate(meta['domains']): kinds += [f'{dom}.{k}' for k in (meta['sculptArchetypes'] if d == 0 else meta['domainKinds'][dom])]
assert len(kinds) == meta['thingStart'], 'the items before the everyday things are the sculpts and the builders\' kinds'
taught = {}
for n, i in meta['names']:
  if i < meta['thingStart']: taught.setdefault(kinds[i], []).append(n)
TAUGHT = ';'.join(k + ':' + '|'.join(v) for k, v in taught.items())
with open(OUT, 'w') as f:
  f.write('// Made by scripts/gen3d-model/word-map.py (do not edit): words the 3D generator never saw, each to the name it knows that\n')
  f.write('// is nearest (WordNet 3.0 (c) Princeton University; GloVe 6B, Stanford NLP, PDDL) and a colour when the word says one.\n')
  f.write('// "word:name" (the name\'s number in NAMES) and ".colour" (its number in COLOURS), "!" when it is that name, not a guess; KEEP: names it knows with a mapped word in them\n// (left whole); TAUGHT: the names it learnt for each builder\'s kind and old shape ("domain.kind:name|name;..."); REAL: real words near one it knows, not spelt wrong. Kit use only: generate.js reads it.\n')
  f.write(f'export const COLOURS = {json.dumps(COLOURS)};\n')
  f.write(f'export const NAMES = {json.dumps(phrases)};\n')
  f.write(f'export const WORDS = "{body}";\n')
  f.write(f'export const KEEP = {json.dumps(KEEP)};\n')
  f.write(f'export const REAL = {json.dumps(bloom(REAL))};\n')
  f.write(f'export const TAUGHT = "{TAUGHT}";\n')
print('wrote', OUT, os.path.getsize(OUT), 'bytes')
