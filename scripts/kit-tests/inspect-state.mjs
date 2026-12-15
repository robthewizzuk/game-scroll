import assert from 'node:assert/strict';
import { contacts, failingCase, inspectCard, summary } from '../../src/inspect-state.js';

const guarded = [];
let calls = 0;
Object.defineProperty(guarded, 0, { get() { calls++; } });
const model = { guarded, get computed(){ calls++; }, x:1.123456, label:'a'.repeat(4096) };
model.loop = model;
model.terrain = Array.from({length:100},() => Array(400).fill(12345));
const result = summary(model);
assert.equal(result.x,1.123);
assert.equal(result.label.length,160);
assert(!('computed' in result));
assert.equal(calls,0,'inspection never runs custom getters');
assert(JSON.stringify(result).length<2500,'cycles and large maps are bounded');
model.x=0;
assert.equal(result.x,1.123,'snapshot keeps no live reference');

const card = { def:{id:'fixture'}, state:'playing', w:200,h:400, game:{ inspect() { throw Error('bad observation'); } },
  input:{ pointers:new Set([1]), keys:new Map([['A', new Set(['pad'])]]) } };
const s = inspectCard(card);
assert.equal(s.scene.error,'bad observation');
assert.deepEqual(s.input,{pointers:[1],keys:{A:['pad']},actions:Object.create(null)});

const a={ tag:'ball',collider:{} }, b={kind:3,collider:{}}, wall={tag:'plank',collider:{},fixed:true};
const hit=thing=>({thing,x:1,y:2,nx:1,ny:0,force:.656321});
const pairs=contacts({things:[a,b,wall],contacts:o=>o===a?[hit(b)]:[hit(a),hit(wall)]});
assert.equal(pairs.pairs.length,2);
assert.equal(pairs.pairs[0].b,'body #1');
assert.equal(pairs.pairs[0].force,.656);
a.touching=()=>[b,wall]; b.touching=()=>[a];
const world = { bodies:[a,b,wall],contact:(x,y)=>y===wall.collider?null:{at:{x:1,y:2,z:3},normal:{x:0,y:1,z:0}} };
const all=contacts(world);
assert.equal(all.dimensions,3);
assert.equal(all.pairs.length,1,'ignore near pairs that have no solver contacts');
assert.deepEqual(all.pairs[0].at,[1,2,3]);

const tape={ticks:4,seed:5,rate:0,dts:[.01,.02,.03,.04],knobs:{speed:1},
 inputs:[[1,'a'],[2,'b'],[3,'c']], checks:[[0,{t:0}],[2,{t:2}],[3,{t:3}]],
 knobChanges:[[0,0,{speed:1.1,size:3}],[1,0,{speed:1.2}],[3,0,{size:4}]] };
const edited=failingCase(tape,2,{speed:2});
assert.deepEqual(edited,{ticks:3,seed:5,rate:0,dts:[.01,.02,.03],knobs:{speed:2},
 inputs:[[1,'a'],[2,'b']], checks:[[0,{t:0}],[2,{t:2}]], knobChanges:[[0,0,{size:3}]]});
assert.equal(tape.knobChanges.length,3);
assert.equal(tape.knobs.speed,1);
assert.equal(tape.ticks,4);
