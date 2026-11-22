// Kit test part "rpg": node scripts/kit-test.mjs rpg   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.rpg: a hero who grows (levels, attributes, skill tree, gear) and a world that remembers (reputation)
{
  const { Stats } = await import('../../src/kit/stats.js');
  const { Inventory } = await import('../../src/kit/items.js');
  const { Growth, Reputation, xpTo } = await import('../../src/kit/rpg.js');
  const hero = new Stats({ damage: 4, armour: 0, speed: 5, hp: { max: 60 } });
  const TREE = { cleave: { ranks: 3, perk: { mul: { damage: 1.1 } } }, whirl: { needs: ['cleave:2'], level: 4 }, ward: { perk: { add: { armour: 5 } }, excludes: ['frenzy'] }, frenzy: { perk: { mul: { speed: 1.2 } }, excludes: ['ward'] } };
  const g = new Growth(hero, { attributes: { might: 5, grace: 5 }, tree: TREE, derive: { damage: a => a.might, 'hp.max': a => 8 * a.might, speed: a => .1 * a.grace } });
  assert.equal(hero.get('damage'), 9); assert.equal(hero.max('hp'), 100); assert.equal(hero.get('hp'), 60);
  let lv = []; g.on('level', l => lv.push(l));
  assert.equal(xpTo(2), 100); assert.equal(g.gain(99), 0); assert.ok(Math.abs(g.part - .99) < 1e-9);
  assert.equal(g.gain(300), 2); assert.deepEqual(lv, [2, 3]); assert.equal(hero.get('hp'), 100, 'filled on level');
  assert.equal(g.points, 6); assert.equal(g.skillPoints, 2);
  assert.ok(g.raise('might', 2)); assert.equal(hero.get('damage'), 11); assert.equal(hero.max('hp'), 116);
  assert.equal(g.can('whirl').why, 'level'); assert.ok(g.learn('cleave')); assert.ok(Math.abs(hero.get('damage') - 12.1) < 1e-9);
  assert.ok(g.learn('ward')); assert.equal(g.can('frenzy').why, 'ranks' === 0 ? '' : 'excluded'); assert.equal(hero.get('armour'), 5);
  g.gain(1000); assert.equal(g.level, 6); assert.equal(g.can('whirl').why, 'needs'); assert.deepEqual(g.can('whirl').needs, ['cleave:2']);
  assert.ok(g.learn('cleave')); assert.ok(g.learn('whirl')); assert.ok(g.has('whirl'));
  assert.ok(Math.abs(hero.get('damage') - 11 * 1.21) < 1e-9);
  const inv = new Inventory({ sword: { stack: 1, kind: 'hand', stats: { add: { damage: 3 } } }, ring: { stack: 1, kind: 'ring', stats: { mul: { speed: 1.5 } } } }, { slots: 4, extra: { hand: 'hand', ring: 'ring' } });
  g.wear(inv); inv.add('sword'); assert.ok(inv.move(0, 'hand')); assert.ok(Math.abs(hero.get('damage') - 14 * 1.21) < 1e-9, 'sword counts ' + hero.get('damage'));
  assert.ok(inv.move('hand', 0)); assert.ok(Math.abs(hero.get('damage') - 11 * 1.21) < 1e-9, 'sword off');
  const p = g.pack(); const h2 = new Stats({ damage: 4, armour: 0, speed: 5, hp: { max: 60 } }); const g2 = new Growth(h2, { attributes: { might: 5, grace: 5 }, tree: TREE, derive: { damage: a => a.might, 'hp.max': a => 8 * a.might, speed: a => .1 * a.grace } }).unpack(JSON.parse(JSON.stringify(p)));
  assert.equal(h2.get('damage'), hero.get('damage')); assert.equal(g2.level, 6);
  g.respec(); assert.equal(g.rank('cleave'), 0); assert.equal(g.attr('might'), 5); assert.equal(g.points, 15); assert.equal(g.skillPoints, 5); assert.equal(hero.get('damage'), 9);
  // standalone
  const s = new Growth(null, { attributes: { might: 3 }, derive: { damage: a => a.might } }); assert.equal(s.value('damage', 1), 4);
  // reputation
  const r = new Reputation({ factions: { town: {}, guard: { law: true, allies: ['town'] }, bandits: { start: -20, rivals: ['town'], fights: true } },
    deeds: { rescue: { good: 15, fame: 10, town: 20 }, steal: { good: -5, town: -15, crime: 50 } }, titles: [{ name: 'the Bright', good: [40, 100] }] });
  assert.equal(r.mood('town'), 'ignore');
  let out = r.did('rescue'); assert.equal(out.town, 20); assert.equal(out.bandits, -10); assert.equal(r.with('guard'), 10, 'ally moves with town');
  assert.equal(r.rank('town'), 'liked'); r.did('rescue'); r.did('rescue'); assert.equal(r.with('town'), 60); assert.equal(r.rank('town'), 'loved'); assert.equal(r.mood('town'), 'bow');
  assert.equal(r.title(), 'the Bright'); assert.equal(r.price(100, 'town'), 85); assert.equal(r.price(100, 'town', { sell: true }), 57);
  out = r.did('steal', { seen: false }); assert.deepEqual(out, { good: -5 }); assert.equal(r.bounty('guard'), 0);
  out = r.did('steal', { seen: ['guard'] }); assert.equal(r.bounty('guard'), 50); assert.equal(r.mood('guard'), 'arrest'); assert.equal(r.with('town'), 60, 'town did not see');
  r.pay('guard'); assert.equal(r.bounty('guard'), 0); assert.equal(r.done('steal'), 2);
  assert.equal(r.mood('bandits'), 'avoid'); r.move('bandits', -20); assert.equal(r.mood('bandits'), 'attack');
  const r2 = new Reputation({ factions: { town: {}, guard: { law: true }, bandits: { start: -20, rivals: ['town'], fights: true } }, deeds: {} }).unpack(JSON.parse(JSON.stringify(r.pack())));
  assert.equal(r2.with('town'), r.with('town')); assert.equal(r2.get('fame'), 30); assert.equal(r.vars().town_rank, 'loved', 'vars for a conversation');
  assert.throws(() => new Reputation({ deeds: { x: { nope: 1 } } }));
  console.log('gs.rpg: levels on a curve, attributes into stats, skill tree needs/excludes/ranks, gear from equip slots, respec, saving; reputation deeds seen and unseen, rivals and allies, bounties, moods, prices, titles ok');
}

// gs.rpg Quests and Flags: quests that branch, count, fail and reward; the journal; world flags; a conversation that moves a quest on
{
  const { Growth, Reputation, Quests, Flags } = await import('../../src/kit/rpg.js');
  const { Inventory } = await import('../../src/kit/items.js');
  const { Story, Talk, loadStory } = await import('../../src/kit/story.js');
  const { together } = await import('../../src/kit/links.js');
  await loadStory();
  const TABLE = { key: { name: 'The Gate Key', needs: ['flag:met_mara'], stages: {
      ask: { text: 'Ask Mara about the gate key', at: { x: 0, z: 10 }, reach: 2, next: 'mill' },
      mill: { text: 'Find the miller', at: [20, 0, 0], when: t => t > 1, next: 'flour' },
      flour: { text: 'Bring Mara three sacks of flour', count: 3, of: 'flour', next: 'done' },
      done: { end: 'helped', text: 'Mara gave you the key.' },
      lost: { end: 'failed', text: 'Mara will never trust you now.' } },
      rewards: { helped: { xp: 150, items: { key: 1 }, deeds: ['helped'], flags: { mara_friend: true }, gold: 20 } } },
    wolves: { name: 'Wolves', stages: { hunt: { text: 'Drive off five wolves', count: 5, next: 'paid' }, paid: { end: 'done', text: 'The farmer paid you.' } } } };
  let made;
  together(() => { made = { grow: new Growth(null, { attributes: { might: 1 } }), rep: new Reputation({ factions: { town: {} }, deeds: { helped: { town: 10 } } }), inv: new Inventory({ key: { stack: 1 }, flour: { stack: 9 } }, { slots: 4 }), flags: new Flags(), quests: new Quests(TABLE) }; });
  const { grow, rep, inv, flags, quests } = made, ev = [];
  for (const e of ['start', 'stage', 'end', 'fail', 'reward']) quests.on(e, (...a) => ev.push(e + ':' + a[0] + (e === 'stage' ? ':' + a[1] : '')));
  assert.equal(quests.can('key'), false, 'needs met_mara'); assert.equal(quests.start('key'), false);
  flags.set('met_mara'); assert.ok(quests.start('key')); assert.equal(quests.stage('key'), 'ask'); assert.ok(quests.start('wolves'));
  assert.deepEqual(quests.markers.map(m => [m.quest, m.at.z]), [['key', 10]], 'a marker where the stage is');
  quests.update(.5, { x: 0, z: 5 }); assert.equal(quests.stage('key'), 'ask'); quests.update(.5, { x: 0, y: 0, z: 8.5 }); assert.equal(quests.stage('key'), 'mill', 'reaching it moves on');
  quests.update(.6); assert.equal(quests.stage('key'), 'mill'); quests.update(.6); assert.equal(quests.stage('key'), 'flour', 'when() moves on');
  assert.equal(quests.count('wolf'), 0, 'not enough yet to move on'); assert.equal(quests.progress('wolves').n, 1, 'a stage counts what it names');
  quests.count('flour', 2); assert.equal(quests.progress('key').n, 2); quests.count('flour'); assert.equal(quests.ended('key'), 'helped');
  assert.ok(grow.level >= 2 && inv.has('key') && rep.with('town') === 10 && flags.has('mara_friend'), 'rewards reached the growth, inventory, reputation and flags it found');
  assert.ok(ev.includes('reward:key') && ev.includes('end:key'));
  assert.deepEqual(quests.journal.slice(0, 2).map(j => j.text), ['Mara gave you the key.', 'Bring Mara three sacks of flour']);
  assert.deepEqual(quests.list().active.map(q => q.id), ['wolves']); assert.deepEqual(quests.list().done.map(q => q.id), ['key']);
  assert.equal(quests.start('key'), false, 'not again unless it repeats'); assert.deepEqual(quests.vars(), { quest_key: 'helped', quest_wolves: 'hunt' });
  quests.fail('wolves'); assert.ok(quests.failed('wolves') && ev.includes('fail:wolves'));
  const saved = JSON.parse(JSON.stringify(quests.pack())); assert.ok(JSON.stringify(saved).length < 400, 'small: ' + JSON.stringify(saved).length);
  const q2 = new Quests(TABLE, { link: false }).unpack(saved); assert.equal(q2.ended('key'), 'helped'); assert.equal(q2.journal[0].text, quests.journal[0].text);
  assert.throws(() => new Quests({ x: { stages: { a: { next: 'nope' } } } }), /not one of its stages/);
  // a conversation finds them all and moves a quest on
  let talk;
  together(() => {
    const f = new Flags(), q = new Quests(TABLE);
    talk = new Talk(new Story(`
  EXTERNAL quest(id, stage)
  EXTERNAL flag(name)
  VAR quest_key = ""
  VAR met_mara = false
  {quest_key == "": Hello, stranger.|Back about the key?} #who:mara
  ~ flag("met_mara")
  ~ quest("key", "ask")
  Ask me about the key, then. #who:mara
  -> END`), { cast: { mara: {} }, voices: false });
    talk.start(); assert.equal(talk.text, 'Hello, stranger.'); talk.tap(); talk.tap();
    assert.ok(f.has('met_mara') && q.is('key', 'ask'), 'the talk set a flag and started the quest it found');
    assert.equal(talk.text, 'Ask me about the key, then.');
  });
  console.log('gs.rpg Quests: stages moved on by reaching, waiting and counting, needs, rewards to the kits it found, the journal, markers, failing, saving; Flags; a Talk that sets a flag and starts a quest ok');
}
