// Vesperfall • Three bells, one eclipse
import gs from '../gamescroll.js';
const { HDView, Particles, pbr, sun, surface, speckle, THREE } = gs.hd;
const { Stick, Button, Keys } = gs.controls;
const { clamp, rnd } = gs.util;
const gold = '#ffe4a1', frost = '#9cecff', jade = '#91ffcd';
const gifts = ['', '+25 vitality', 'Faster stamina', '+4 blade power'];
const bit = i => 1 << (i - 1);
const count = m => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);

// Metres on a single road. North is -Z. Save IDs 1..18 are
// clearings, 19..21 are the vaults off the second clearing of each district.
const spacing=20, spur=18, lastZ=-17*spacing, threshold=11;
const side=s=>s===1 ? -1 : 1;
const gardenWidths=[16,19,17], gardenX=s=>-side(s)*gardenWidths[s];
const gardens=['The Orchard','Moonwell','Ember Garden'];
const centreX=n=>n>18 ? side(n-19)*spur : 0;
const centreZ=n=>n>18 ? -(1+(n-19)*6)*spacing : n ? -(n-1)*spacing : 0;
const nearest=z=>clamp(1+Math.round(-z/spacing),1,18);
const district=n=>n>18 ? n-19 : Math.max(0,Math.floor((n-1)/6));
function roadAt(x,z) {
  const n=nearest(z), s=district(n);
  return x*side(s)>spur*.5 && (n%6===2 || n%6===3) ? 19+s : n;
}

// One set of paths for collision and the compass. Rounded ends let a
// diagonal approach slide into a junction instead of hitting a corner.
function makeRoad() {
  const paths=[];
  function add(x,z,u,v,r,kind,area=-1) {
    const dx=u-x,dz=v-z;
    paths.push({x,z,dx,dz,r,kind,area,lo:Math.min(z,v)-r,hi:Math.max(z,v)+r,inv:1/(dx*dx+dz*dz||1)});
  }
  add(0,threshold,0,lastZ-threshold,2.3,'road');
  for(let n=1;n<=18;n++) add(0,centreZ(n),0,centreZ(n),7.5,'clearing');
  for(let s=0;s<3;s++) {
    const x=centreX(19+s), z=centreZ(19+s);
    add(0,z,x+side(s)*8,z,2.35,'fork');
    add(x,z,x,z-spacing,2.35,'fork');
    add(x,z-spacing,0,z-spacing,2.35,'fork');
    add(x,z,x,z,7.5,'vault');
    // A quiet way from the shrine to the keep, under an outer arch of
    // the aqueduct. It winds past the patrol without needing a fight.
    const hand=-side(s), g=gardenX(s), start=centreZ(s*6+4);
    let u=0, v=start;
    for(const [a,b] of [[12*hand,3],[12*hand,12],[g,20],[g,29],[10*hand,37],[0,40]]) {
      add(u,v,a,start-b,2.2,'garden',s);
      u=a; v=start-b;
    }
    add(g,start-spacing,g,start-spacing,5.3,'garden',s);
  }
  return paths;
}

function make(api) {
  const K = gs.tweak('Feel', {
    pace: [5.4, 3, 8, 'running speed'],
    tapSlop: [9, 5, 16, 'how far a tap can drift before it becomes a drag'],
    follow: [12, 6, 24, 'how quickly the camera settles'],
    look: [4.6, 2, 8, 'turn in radians for a full-width swipe'],
    slash: [.31, .24, .5, 'seconds for a light swing'],
    reach: [2.55, 2, 3.5, 'sword reach in metres'],
    roll: [9, 6, 13, 'dodge speed'],
    grace: [.29, .15, .4, 'seconds protected in a roll'],
    warning: [1, .7, 1.5, 'enemy windup multiplier'],
    damage: [1, .5, 1.5, 'enemy damage multiplier'],
    regain: [34, 20, 50, 'stamina per second'],
  });
  const world = new gs.physics3d.World3D({ gravity: 0 });
  const v = new HDView({ bg: '#877456', fog: .035, env: .48, amb: .65, fov: 53 });
  const paths=makeRoad();
  const scenery = buildWorld(v,paths);
  const shapes = new Map();
  const figures = Array.from({ length: 10 }, (_, i) => makeKnight(v, i, shapes));
  shapes.clear(); // the finished rigs own their merged buffers
  const sparks = new Particles(v, { max: 280, additive: true });
  const choir = makeChoir(), { sound } = choir;
  const music = gs.sound.score({mood:'dark',key:'D',seed:524,vol:.77});
  const juice = new gs.juice.Juice(), keys = new Keys();
  const stick = new Stick({ floating:true, r:29, color:gold });
  const blade=new Button({r:22}), evade=new Button({r:18}), flask=new Button({r:15});
  const shield=new Button({r:17}), strong=new Button({r:17}), spell=new Button({r:16});
  const buttons=[blade,evade,flask,shield,strong,spell];
  const controls=[...buttons,stick];
  // A tapered strip following the actual blade, including overhead blows.
  // One persistent vertex buffer per fighter, no per-frame geometry creation.
  function ribbon(color) {
    const vertices=new THREE.BufferAttribute(new Float32Array(8*6),3);
    vertices.setUsage(THREE.DynamicDrawUsage);
    const geometry=new THREE.BufferGeometry(), colors=[], indices=[];
    for(let i=0;i<8;i++) {
      const a=(1-i/7)**2;
      colors.push(a*2.1,a*2.1,a*2.1,a*.09,a*.09,a*.09);
      const k=i*2;
      if(i) indices.push(k-2,k-1,k,k,k-1,k+1);
    }
    geometry.setIndex(indices); geometry.setAttribute('position',vertices);
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color,transparent:true,depthWrite:false,
      side:THREE.DoubleSide,vertexColors:true,blending:THREE.AdditiveBlending}));
    mesh.frustumCulled=false; mesh.visible=false; v.scene.add(mesh);
    const tip=new THREE.Vector3(), grip=new THREE.Vector3();
    let last=-1, owner=null;
    return {mesh,draw(a,tint) {
      if(a.swing<.1 || a.swing>.91) { last=-1; return; }
      if(a.swing!==last || a!==owner) {
        const bone=a.rig.bladeTip;
        bone.getWorldPosition(tip); grip.setFromMatrixPosition(bone.parent.matrixWorld).lerp(tip,.36);
        const restart=last<0 || last>a.swing || a!==owner;
        if(!restart) vertices.array.copyWithin(6,0,42);
        vertices.setXYZ(0,tip.x,tip.y,tip.z); vertices.setXYZ(1,grip.x,grip.y,grip.z);
        if(restart) for(let i=1;i<8;i++) vertices.array.copyWithin(i*6,0,6);
        last=a.swing; owner=a; vertices.needsUpdate=true;
      }
      mesh.visible=true; mesh.material.color.set(tint);
      mesh.material.opacity=Math.min(1,(.91-a.swing)*4);
    }};
  }
  const cuts=[gold,'#ff7340','#ff7340'].map(ribbon);
  const signs=[0,1].map(()=>[ring(.973,1,'#ff522b'),ring(0,1,'#fb351c')]);
  const lockRing=ring(.93,1,gold), pulse=ring(.94,1,frost);
  const playerBody=world.capsule(null,.42,1.75,{noSpin:true});
  const bodies=[0,1].map(()=>world.capsule(null,.63,2,{noSpin:true,density:1.8}));
  const today=gs.math.daily('vesperfall');
  const dailyBoss=1+today%4;
  const fire=[3,1.3,.25], blue=[.35,2.1,3];
  const weapons=['Dawnsteel','Grave cleaver','Rime sabre'];
  const suits=['Abbey mail','Frost mantle','Cinder plate'];
  const stats=['Vitality','Endurance','Strength','Magic'];
  const zones=[[],['Saffron Way','Stag Hollow','Root Cathedral'],['Blue Ravine','Glass Stair','High Glacier'],['Coal Wharf','Cinder Row','Kiln Crown']];
  const relics=['','Grave cleaver','Rime sabre','Frost mantle','Cinder plate',
    'Glass heart','Copper thorn','Hush feather','Moon clasp','Sun seal'];
  const relicText=['','','','','','+12 maximum HP','+6 to heavy blows','Cheaper rolls','Faster runes','Stronger flasks'];
  const chronicles=[
    'The bell was cast from a pilgrim’s sword.',
    'A name is etched beneath the frost.',
    'The old guard left their cloaks behind.',
    'The last smith died at the anvil.',
    'An empty heart still keeps the beat.',
    'The Hart once guarded the abbey.',
    'Only the Weaver heard the dead.',
    'The moon was the first bell.',
    'The king traded dawn for silence.'
  ];
  const found=i=>!!(run.vaults&bit(i));
  let W=300,H=300,t,zone,mask,hero,foe,boss,mode,elapsed,duration,line;
  let stamina,fatigue,tonics,dodge,attack,heal,chain,chainTime,riposte,drinking;
  let skill,turn,recovery,title,ttl,firstFrame,guardTime,charge,heavy,hitGrace,magic,cast;
  let book,run,kind,room,section,step,foes,manual,clock,wounds,echo;
  let options,caption,sub,previous,level,breaking,held,ambient,guardBuffer,arrival;
  let pending,camTime,steerX,steerZ,saveAfter,settle,interest;
  let orbit,yaw,targetYaw,viewSin,viewCos,stickX,stickY;
  const campaign=()=>kind==='story';
  const hpMax=()=>100+(mask&1 ? 25 : 0)+run.stats[0]*14+(found(5)?12:0);
  const spMax=()=>100+run.stats[1]*9;
  const rollCost=()=>found(7) ? 15 : 20;
  const runeTime=()=>14-run.stats[3]*.7-(found(8)?2:0);
  const timeText=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
  const roomKey=()=>zone*32+room;
  const travel=()=>campaign() && zone>=1 && zone<=3 && room>0;
  const low=()=>gs.hd.HD.tier<2;
  function placeStick() { stick.place(43,H-(zone || campaign() ? 48 : 100),[0,0,W*.54,H]); }
  function layout(w,h) {
    if(W!==w || H!==h) { release(); camTime=-1; }
    W=w; H=h; placeStick();
    blade.place(W-33,H-45); evade.place(W-83,H-30); shield.place(W-80,H-75);
    strong.place(W-29,H-94); flask.place(24,H-110); spell.place(68,H-110);
  }
  function release(walking=false) {
    if(!walking) { keys.clear(); stick.release(); }
    orbit=null; targetYaw=yaw; stickX=stickY=0;
    for(const b of buttons) b.release();
    dodge=attack=heal=charge=guardTime=guardBuffer=cast=steerX=steerZ=0; pending=null;
  }
  function cancel(id) {
    if(id==null) { release(); return; }
    if(pending?.id===id) pending=null;
    if(orbit?.id===id) { orbit=null; targetYaw=yaw; }
    stick.cancel(id);
    // Drop a cancelled charge without disturbing the other thumb.
    for(const b of buttons) if(b.isDown) {
      b.cancel(id);
      if(b.isDown) continue;
      if(b===strong) charge=0;
      if(b===blade) attack=0;
      if(b===shield) guardTime=guardBuffer=0;
      if(b===evade) dodge=0;
      if(b===flask) heal=0;
      if(b===spell) cast=0;
    }
  }
  function actor(id,body,x,z,hp,scale=1) {
    const rig=figures[id];
    rig.root.visible=true; rig.root.scale.setScalar(scale);
    body.place(x,1,z).setVel(0,0,0);
    return {rig,body,x,z,px:x,pz:z,hp,max:hp,scale,yaw:id ? 0 : Math.PI,
      run:0,swing:0,span:1,combo:0,roll:0,hurt:0,wind:0,death:0,phase:0,
      stun:0,posture:0,skill:null,turn:0,recovery:.4,alert:!travel(),origin:x};
  }
  function announce(text,seconds=1.45) { title=text; ttl=seconds; }
  function stage(name,length=0,verse=-1) {
    mode=name; duration=length; elapsed=0; line=verse;
    pending=null; camTime=-1;
    if(line>=0 && !firstFrame) choir.speak(line);
    if(mode!=='play') release();
    v.cut();
  }
  function fresh(cycle=0) {
    return {cycle,vaults:0,bells:0,zone:0,room:0,checkpoint:[0,0],essence:0,stats:[0,0,0,0],
      weapon:0,armour:0,loot:0,secrets:0,weaver:false,clear:{},shrines:[0,0,0,0],
      time:0,wounds:0,grave:null,hp:null,tonics:3,finished:false,at:null,patrols:{}};
  }
  function rememberPatrol() {
    if(!travel() || !foes.length || mode==='fallen') return;
    const hp=[0,0];
    for(const a of foes) hp[bodies.indexOf(a.body)]=a.hp;
    // A wounded guard stays wounded when the player crosses the stream
    // boundary. In particular, the first of a pair cannot pay out twice.
    if(foes.some(a=>a.hp<a.max) || step===2 || step===5 || (section>0 && step===3))
      run.patrols[roomKey()]=hp;
  }
  function save() {
    run.bells=mask; run.zone=zone; run.room=room; run.time=clock; run.wounds=wounds;
    run.hp=hero.hp; run.tonics=tonics;
    if(campaign()) {
      rememberPatrol();
      // Rounding at a junction can put the save across the room boundary.
      run.at=travel() ? [roomKey(),hero.x,hero.z,yaw] : null;
      book.story=run; saveAfter=4; settle=0;
    }
    api.save(book);
  }
  function reset() {
    book=api.load({});
    if(book.legacy) {
      book.story={...fresh(),...book.legacy,checkpoint:[book.legacy.zone,0]};
      delete book.legacy;
    }
    run=fresh(); kind=''; firstFrame=true; clock=wounds=t=0;
    ambient=0; previous=false; level=-1; mask=0; juice.clear(); music.stop(); layout(W,H);
    enter(0); home();
  }
  function home() {
    const story=book.story, ng=story?.finished;
    const record=key=>book[key] ? timeText(book[key].time)+(book[key].perfect ? ' · Flawless' : '') : '';
    menu('Vesperfall','THE THREE BELLS',[
      [ng ? 'New Game +'+(story.cycle+1) : story ? 'Continue campaign' : 'Campaign',
        story && !ng ? lands[story.zone]+'  ·  '+count(story.bells)+'/3 bells' : 'Walk the roads  ·  Find the three bells',()=>begin('story')],
      ['Boss rush',record('rush')||'Four lords  ·  One run',()=>begin('rush')],
      ['Daily duel',lords[dailyBoss]+(book.day===today ? '  '+record('daily') : ''),()=>begin('daily')],
      ['Field guide','Controls & records',guide]
    ]);
  }
  function begin(which) {
    kind=which;
    const last=book.story;
    run=campaign() && last && !last.finished ? last : fresh();
    run.patrols||={};
    if(campaign() && last?.finished) {
      run.cycle=last.cycle+1; run.loot=last.loot; run.stats=last.stats;
      run.weapon=last.weapon; run.armour=last.armour;
    }
    clock=run.time; wounds=run.wounds; mask=run.bells; api.score(count(mask));
    if(kind==='daily') { enter(dailyBoss,0,true); return; }
    if(kind==='rush') { enter(0); return; }
    enter(run.zone,run.room,!!run.zone && !run.room,false,run.at);
    hero.hp=clamp(run.hp??hpMax(),1,hpMax()); tonics=run.tonics;
    if(!zone && !clock) stage('intro',3,0);
    save();
  }
  function locate(node) {
    room=node; section=district(node);
    step=node>18 ? 7 : node ? (node-1)%6+1 : 0;
    urn.position.set(step===5 ? gardenX(section) : centreX(node)+(node%2 ? 3 : -3),0,centreZ(node)+1);
    breaking=run.pots?.[roomKey()] ? 1 : 0;
  }
  // Only an actual change of realm, a respawn or fast travel needs a cut.
  function enter(i,node=0,lord=false,walking=false,at=null) {
    release(walking); resetArts(); sparks.clear();
    zone=i; boss=lord; locate(node); placeStick();
    skill=null; turn=0; recovery=.55; ttl=echo=manual=held=0;
    stamina=spMax(); fatigue=chainTime=riposte=drinking=hitGrace=0; chain=0;
    heavy=false; magic=0; foes=[]; arrival=0; foe=null; saveAfter=4; settle=interest=0;
    for(const f of figures) f.root.visible=false;
    for(let n=0;n<bodies.length;n++) bodies[n].place(60+n*2,1,0).setVel(0,0,0);
    const old=hero;
    const resume=travel() && at?.[0]===roomKey() && Number.isFinite(at[1]) && Number.isFinite(at[2]) &&
      roadAt(at[1],at[2])===room && onRoad(at[1],at[2],.02);
    yaw=targetYaw=resume && Number.isFinite(at[3]) ? at[3] : 0;
    viewSin=Math.sin(yaw); viewCos=Math.cos(yaw);
    hero=actor(0,playerBody,resume ? at[1] : centreX(node),resume ? at[2] : centreZ(node)+4,hpMax());
    tonics=campaign() ? 3 : 2;
    if(campaign() && node && old) { hero.hp=old.hp; tonics=run.tonics; }
    if(lord) {
      const base=kind==='rush' ? [0,245,265,285,480] : [0,740,790,820,1350,1060];
      const hp=kind==='daily' ? 620 : Math.round(base[i]*(1+.34*run.cycle));
      foe=actor(i===5 ? 8 : i,bodies[0],0,-3,hp,i>=4 ? 1.52 : 1.38);
      foes.push(foe); stage('intro',2.8,i===5 ? 7 : i); return;
    }
    stage('play');
    if(i) meet();
  }
  // Stream only the local cast. The road, player body, controls, effects
  // and camera stay put, including while walking backwards through a fork.
  function crossing(node) {
    rememberPatrol();
    for(const a of foes) {
      a.rig.root.visible=false;
      a.body.place(60+bodies.indexOf(a.body)*2,1,0).setVel(0,0,0);
    }
    figures[9].root.visible=false;
    foes.length=0; focus(null); resetArts(); manual=0;
    locate(node); meet(); save();
  }
  function meet() {
    const i=zone,x=centreX(room),z=centreZ(room);
    if(step===4) {
      const npc=figures[9].root;
      npc.visible=true; npc.position.set(-3.4,0,z-1); npc.rotation.y=.4;
      if(!firstFrame) choir.prepare(7+i);
    } else if(!run.clear[roomKey()]) {
      const double=step===2 || step===5 || (section>0 && step===3);
      const hp=Math.round((step===6 ? 255 : step===7 ? 225 : 140)*(1+.25*section+.28*run.cycle));
      const left=run.patrols[roomKey()];
      if(!left || left[0]) {
        const a=actor(4+i,bodies[0],x+(double ? -2 : 0),z-2,hp,step>=6 ? 1.23 : 1.04);
        if(left) a.hp=left[0];
        if((section>0 && step!==2) || step===7) a.art=['','roots','frost','eruption'][zone];
        foes.push(a);
      }
      if(double && (!left || left[1])) {
        const a=actor(5+i%3,bodies[1],x+2,z-3,Math.round(hp*.85),.98);
        if(left) a.hp=left[1];
        a.hidden=step===5 && foes.length>0;
        foes.push(a);
      }
      focus(foes[0]);
      if(step===7) {
        // Vault keepers mix two kinds of magic and change tempo at half health.
        foe.alert=true;
        foe.vault=true;
        if(foe.hp<foe.max/2) { foe.phase=1; foe.art=['','hail','loom','gore'][zone]; }
      }
      if(room===18 && !firstFrame) choir.prepare(i);
    }
    announce(roadName());
  }
  function enterRoad(i,node,walking=false) {
    rememberPatrol();
    run.tonics=tonics; sound('gate');
    enter(i,node,!!i && !node,walking);
    if(campaign()) {
      if(i && !node) run.checkpoint=[i,0];
      if(!i) run.checkpoint=[0,0];
      save();
    }
  }
  function rest() {
    run.clear={}; run.patrols={}; run.checkpoint=[zone,room]; hero.hp=hpMax(); tonics=3; stamina=spMax();
    if(zone) run.shrines[zone]=Math.max(run.shrines[zone],room);
    sound('heal'); save(); camp();
  }
  function price(n) { return 45+25*run.stats[n]; }
  function menu(name,description,items) {
    caption=name; sub=description; options=items; stage('menu');
  }
  function back() { choir.stop(); stage('play'); }
  function camp() {
    menu('Shrine of echoes',run.essence+' essence  ·  '+count(run.secrets)+'/3 shards',[
      ['Rest','Restore HP and flasks · Patrols return',rest],
      ['Temper','Spend essence & equip relics',forge],
      ['Roads','Travel to an awakened shrine',routes],
      ['Relics','Vault stories & powers',codex],
      ['Field guide','Controls & records',guide],
      ['Return','Resume your journey',back],
      ['Save & leave',timeText(clock),()=>{save(); music.stop(); api.over();}]
    ]);
  }
  function codex() {
    let index=1;
    function page() {
      menu(found(index) ? relics[index] : 'Undiscovered',lands[1+(index-1)%3]+'  ·  Vault '+(1+Math.floor((index-1)/3)),[
        [found(index) ? chronicles[index-1] : 'Follow the blue beacon on the second path',
          found(index) ? relicText[index]||'Equip at a shrine' : 'Defeat its keeper to learn the story',next],
        ['Next relic',index+' / 9',next],['Return','Shrine',camp]
      ]);
    }
    function next() { index=index%9+1; page(); }
    page();
  }
  function forge() {
    const items=stats.map((s,n)=>[s+'  '+run.stats[n],run.stats[n]>=10 ? 'Mastered' : price(n)+' essence',()=>{
      if(run.stats[n]<10 && run.essence>=price(n)) {
        run.essence-=price(n); run.stats[n]++; sound('seal');
        if(!n) hero.hp+=14;
        save(); forge();
      } else sound('wind');
    }]);
    const cycle=key=>{
      do { run[key]=(run[key]+1)%3; } while(run[key] && !(run.loot&bit(run[key]+(key==='weapon'?0:2))));
      save(); forge();
    };
    items.push([weapons[run.weapon],['Balanced blade','Slow · high posture damage','Fast · light hits'][run.weapon],()=>cycle('weapon')],
      [suits[run.armour],['Standard mail','Efficient blocks','Heavy · absorbs 20%'][run.armour],()=>cycle('armour')],
      ['Return','Find gear in vaults',camp]);
    menu('Temper',run.essence+' essence  ·  Tap gear to change',items);
  }
  function routes() {
    const list=[['Vesper Abbey','Return to the gates',()=>enterRoad(0,0)]];
    for(let i=1;i<=3;i++) if(run.shrines[i]) list.push([lands[i],zones[i][Math.floor(run.shrines[i]/6)],()=>enterRoad(i,run.shrines[i])]);
    list.push(['Return','Shrine',camp]); menu('Roads','Fast travel',list);
  }
  function guide() {
    const pages=[
      ['Swordplay','Hold Slash for a chain. Hold Heavy to charge,','then release. Strike from behind for a backstab.'],
      ['Guard','Tap Guard just before contact to parry.','Hold to block. Roll through magic circles.'],
      ['Counters','Break posture or time a roll to earn a finisher.','Tap an enemy to switch targets.'],
      ['Bells','Bosses grant healing, frost and fire powers.','Use the rune button to cast unlocked powers.'],
      ['The roads','Walk the gold road in either direction.','Blue leads to vaults, green to quiet gardens.'],
      ['Look around','Drag on the right to turn the view.','Tap the compass to face north. Keys Z / C turn.'],
      ['Shrines','Pass a shrine to bind your echo. Rest to heal.','If you fall, reclaim your essence where you fell.'],
      ['Records','Campaign: '+(book.storyBest ? timeText(book.storyBest.time) : '—')+'    Rush: '+(book.rush ? timeText(book.rush.time) : '—'),
       'Flawless victories: '+(book.perfect||0)+'    Endings: '+count(book.endings||0)+'/2']
    ];
    let n=0;
    function show() {
      const [a,b,c]=pages[n];
      menu(a,'Field guide  ·  '+(n+1)+' / '+pages.length,[[b,c,()=>{n=(n+1)%pages.length; show();}],
        ['Next','Turn page',()=>{n=(n+1)%pages.length; show();}],['Close','Return',()=>campaign()?camp():home()]]);
    }
    show();
  }
  function burst(x,y,z,col,n=20,power=5) {
    for(let i=0;i<n;i++) sparks.emit({x,y,z,vx:rnd(-power,power),vy:rnd(0,power*1.4),vz:rnd(-power,power),
      size:rnd(.045,.13), col, drag:2, grav:11, floor:.035, life:rnd(.24,.78)});
  }
  function move(a,x,z,dt) {
    const vel=a.body.vel, k=1-Math.exp(-dt*22);
    a.body.setVel(vel.x+(x-vel.x)*k,0,vel.z+(z-vel.z)*k);
    a.run+=(Math.min(1,Math.hypot(x,z)/4)-a.run)*k;
  }
  // Test the union, not each clearing in isolation. If outside, remember
  // the nearest bank so a thumb held at an angle slides along it.
  const bank={x:0,z:0};
  function onRoad(x,z,margin=0) {
    let best=Infinity;
    for(const p of paths) {
      if(z<p.lo-best-margin || z>p.hi+best+margin) continue;
      const u=clamp(((x-p.x)*p.dx+(z-p.z)*p.dz)*p.inv,0,1);
      const dx=x-p.x-p.dx*u, dz=z-p.z-p.dz*u, r=p.r+margin, d2=dx*dx+dz*dz;
      if(d2<=r*r) return true;
      if(d2>=(best+r)*(best+r)) continue;
      const d=Math.sqrt(d2);
      best=d-r; bank.x=x-dx*best/d; bank.z=z-dz*best/d;
    }
    return false;
  }
  function sync(a) {
    const p=a.body.pos;
    a.px=a.x; a.pz=a.z; a.x=p.x; a.z=p.z;
    if(a===hero && travel()) {
      if(onRoad(a.x,a.z)) return;
      a.x=bank.x; a.z=bank.z;
    } else {
      const dx=p.x-centreX(room), dz=p.z-centreZ(room), r=Math.hypot(dx,dz);
      if(r>7.5) { a.x-=dx*(1-7.5/r); a.z-=dz*(1-7.5/r); }
      if(!zone) a.z=Math.max(-3,a.z);
    }
    const nx=p.x-a.x,nz=p.z-a.z;
    if(!nx && !nz) return;
    const vel=a.body.vel,out=Math.max(0,(vel.x*nx+vel.z*nz)/(nx*nx+nz*nz));
    a.body.place(a.x,1,a.z).setVel(vel.x-out*nx,0,vel.z-out*nz);
  }
  // The first point is the lock-on marker. Satellite circles share its clock,
  // so even crossing two circles on the same beat only costs one hit.
  const dances = [
    [],
    [['rush','roots','sweep'], ['gore','roots','rush','gore','sweep']],
    [['frost','mirrors','sweep'], ['hail','mirrors','frost','rush']],
    [['rift','sweep','forge','rush'], ['forge','eruption','rift','rush']],
    [['gravity','sweep','rush'], ['spirits','rush','gravity','sweep'],
      ['eclipse','spirits','gravity','rush']],
    [['loom','rush','mirrors'], ['shroud','loom','gravity','rush']]
  ];
  // Radius, windup, power, aim at the hero, may be parried.
  const omens = {
    slash: [2.35,.74,17,false,true], lunge: [1.95,.91,19,true,true],
    sweep: [3,.78,27,false,true], rush: [2.3,.92,30,true,true],
    gore: [3.25,.86,36,true,true], roots: [1.88,1.11,27,true,false],
    frost: [2.7,.95,24,true,false], mirrors: [1.8,1.15,28,true,false],
    hail: [1.7,1.13,31,true,false], rift: [3.7,1.08,32,false,false],
    eruption: [1.96,1.03,31,true,false], forge: [2.75,.91,26,false,true],
    gravity: [3.6,1.26,33,false,false], spirits: [2,1.08,32,true,false],
    eclipse: [3.2,1.23,42,true,false], loom: [1.63,.92,30,true,false],
    shroud: [1.95,1.17,36,true,false]
  };
  const glints=['#ff9765','#ff7436','#4adfff','#ff5917','#cc81ff','#45ffd0'];
  const motes=[[3,1,.2],[3,.83,.21],[.34,2,3],[3,.42,.04],[1.6,.42,3],[.38,3,1.7]];
  const arts = (() => {
    v.wantFlashes();
    const stamp=new THREE.Object3D(), pools=[];
    function batch(geometry,capacity,opacity) {
      const mat=new THREE.MeshBasicMaterial({ transparent:true, opacity, depthWrite:false });
      const mesh=new THREE.InstancedMesh(geometry,mat,capacity);
      mesh.frustumCulled=false; mesh.visible=false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      v.scene.add(mesh); pools.push(mesh);
      return mesh;
    }
    const edging=batch(new THREE.RingGeometry(.95,1,40).rotateX(-Math.PI/2),16,.95);
    const fill=batch(new THREE.CircleGeometry(1,32).rotateX(-Math.PI/2),16,.32);
    const shards=batch(new THREE.OctahedronGeometry(),96,.82);
    // Bake spectral doubles in a single pose. No extra joints, lights or shadows.
    const twins=batch(gs.props.merge(figures[2].root).geometry,2,.47);
    const shades=batch(gs.props.merge(figures[5].root).geometry,2,.55);
    function put(mesh,x,y,z,w,h,d,yaw=0,lean=0) {
      stamp.position.set(x,y,z); stamp.scale.set(w,h,d);
      stamp.rotation.set(0,yaw,lean,'YXZ'); stamp.updateMatrix();
      mesh.setMatrixAt(mesh.count++,stamp.matrix);
    }
    return {pools,edging,fill,shards,twins,shades,put,field:null,plate:0};
  })();
  function resetArts() {
    arts.field=null; arts.plate=0;
    for(const pool of arts.pools) pool.visible=false;
  }
  function artArmour() { return arts.plate>0 ? .64 : 1; }
  function artStride() {
    const f=arts.field;
    if(!f || (f.next!=='roots' && f.next!=='frost' && f.next!=='loom')) return 1;
    for(const p of f.points) if(Math.hypot(hero.x-p.x,hero.z-p.z)<f.radius) return .54;
    return 1;
  }
  function warning(name,angle) {
    const [radius,seconds,power,aim,parry]=omens[name];
    const x=aim ? hero.x : foe.x, z=aim ? hero.z : foe.z;
    const rush=name==='rush'||name==='gore'||name==='lunge';
    const span=Math.max(.48,seconds*K.warning*(1-.085*(foe.phase||0)));
    const points=[{x,z}];
    let n=0, arc=angle, step=Math.PI, gap=radius*1.8;
    switch(name) {
      case 'mirrors': case 'spirits':
        // Near the rim the doubles flank from inside, never beyond the ledge.
        n=2;
        if(Math.hypot(x,z)>4.5) {
          arc=Math.atan2(-x,-z)-1.15-turn*.27; step=2.3;
        } else arc+=Math.PI/2;
        break;
      case 'roots': n=foe.phase ? 4 : 3; step=2*Math.PI/n; break;
      case 'hail': case 'eruption': case 'shroud': n=5; step=2*Math.PI/n; break;
      case 'loom': n=4; arc+=Math.PI/2; break;
      case 'rift': n=2; gap=4.65; break;
    }
    if(!boss) n=0;
    for(let i=0;i<n;i++) {
      const a=arc+step*i+turn*.27, r=name==='loom' && i>=2 ? 2*gap : gap;
      const px=x+Math.sin(a)*r, pz=z+Math.cos(a)*r;
      if(Math.hypot(px,pz)<7.8) points.push({x:px,z:pz});
    }
    skill={next:name,x,z,radius,points,parry,rush,power,age:0,span,
      tint:parry ? '#ff4f27' : glints[zone], angle};
    foe.combo=parry && !rush ? turn%2 : 2;
    turn++; sound('wind');
  }
  function impact(s,angle) {
    let dist=Infinity;
    for(const p of s.points) {
      dist=Math.min(dist,Math.hypot(hero.x-p.x,hero.z-p.z));
      burst(p.x,.12,p.z,motes[zone],s.points.length===1 ? 28 : 9,5);
    }
    sound('slam');
    v.flash(s.x,.95,s.z,{col:s.tint,i:boss ? 25 : 10,reach:6,life:.27});
    if(boss) {
      s.life=s.next==='frost'||s.next==='roots'||s.next==='loom' ? 2.6 :
        s.next==='rift'||s.next==='eruption' ? 1.32 : .43;
      s.left=s.life; s.aftershock=.76; arts.field=s;
      if(s.next==='forge') arts.plate=2.25;
    }
    recovery=boss ? (s.rush ? .85 : .68)-.105*(foe.phase||0) : 1;
    skill=null; foe.wind=0;
    incoming(s.power,dist,s.radius,angle,s.parry);
  }
  function enemy(dt,d,angle) {
    const phase=foe.phase||0;
    foe.hurt=Math.max(0,foe.hurt-dt*6);
    if(foe.swing) { foe.swing+=dt/.49; if(foe.swing>=1) foe.swing=0; }
    if(boss) {
      arts.plate=Math.max(0,arts.plate-dt);
      const f=arts.field;
      if(f) {
        f.left-=dt;
        // The fissure glows long enough for a second roll before lava erupts.
        if((f.next==='rift'||f.next==='eruption') && f.aftershock>0 && (f.aftershock-=dt)<=0) {
          let dist=Infinity;
          for(const p of f.points) {
            dist=Math.min(dist,Math.hypot(hero.x-p.x,hero.z-p.z));
            burst(p.x,.1,p.z,motes[3],12,6);
          }
          sound('slam');
          incoming(13,dist,f.radius*.67,angle,false);
          if(!hero.hp || foe.stun>0) return;
        }
        if(f.left<=0) arts.field=null;
      }
    }
    let speed=0,strafe=0;
    if(!skill) {
      recovery-=dt;
      foe.yaw+=gs.math.angleDiff(foe.yaw,angle)*Math.min(1,dt*10);
      const pattern=boss ? dances[zone][phase] || dances[zone][1] : null;
      const next=boss ? pattern[turn%pattern.length] : foe.art && turn%3===0 ? foe.art : turn%3===2 ? 'lunge' : 'slash';
      const spec=omens[next];
      if(recovery<=0 && d<(spec[3] ? 8.6 : spec[0]-.32)) warning(next,angle);
      else if(recovery<.22 && d>1.48) speed=boss ? 3.65+.55*phase : 3.05;
      else if(recovery>.26 && d<4) strafe=(turn%2 ? 1 : -1)*(boss ? 1.15 : .75);
    } else {
      const s=skill;
      s.age+=dt;
      const u=s.age/s.span;
      foe.wind=Math.min(1,u*1.6);
      if(s.next==='gravity' && !hero.roll && d>1.45) {
        const pull=dt*91*Math.sin(u*Math.PI);
        hero.body.push(-pull*Math.sin(angle),0,-pull*Math.cos(angle));
      }
      if(s.rush && u>.54) {
        foe.yaw=Math.atan2(s.x-foe.x,s.z-foe.z);
        speed=Math.min(23,Math.hypot(s.x-foe.x,s.z-foe.z)/Math.max(.06,s.span-s.age));
      }
      if(s.age>s.span-.2) foe.swing=.42-(s.span-s.age)/.49;
      if(u>=1) {
        move(foe,0,0,dt);
        impact(s,angle);
        return;
      }
    }
    const dx=Math.sin(foe.yaw),dz=Math.cos(foe.yaw);
    move(foe,dx*speed+dz*strafe,dz*speed-dx*strafe,dt);
  }
  function drawArts(t) {
    const {pools,put,edging,fill,shards,twins,shades,field,plate}=arts;
    for(const mesh of pools) { mesh.visible=false; mesh.count=0; }
    if(!foe || (!field && !skill && !plate)) return;
    const tau=Math.PI*2;
    // Fields that survive the strike share a batch with the next warning.
    // The floor marks and the strike all use the same world-space centres.
    for(let pass=0;pass<2;pass++) {
      const after=pass===0, s=after ? field : skill;
      if(!s) continue;
      const name=s.next, n=s.points.length, u=after ? 1 : Math.min(1,s.age/s.span);
      const fade=after ? Math.min(1,s.left*3.5) : 1;
      const lava=name==='rift'||name==='eruption';
      const frost=name==='frost'||name==='hail';
      for(let i=0;i<n;i++) {
        const p=s.points[i], x=p.x, z=p.z, r=s.radius*(after && lava ? .67 : 1);
        if(after || i) {
          const size=r*fade, fillSize=size*(after ? lava && s.aftershock>0 ? 1-s.aftershock/.76 : 1 : u);
          put(edging,x,.073,z,size,1,size);
          put(fill,x,.04,z,fillSize,1,fillSize);
        }
        if(name==='mirrors'||name==='spirits') {
          if(!i) continue;
          const yaw=Math.atan2(s.x-x,s.z-z);
          const h=(name==='mirrors' ? 1.21 : 1.1)*Math.min(1,u*3)*fade;
          const back=1.25*(1-u*u);
          put(name==='mirrors' ? twins : shades,x-back*Math.sin(yaw),.14+.1*Math.sin(6*t),z-back*Math.cos(yaw),h,h,h,yaw);
        } else if(name==='gravity'||name==='eclipse') {
          // Two revolving, inward-falling rings. Their final radius is the damage radius.
          for(let j=0;j<24;j++) {
            const a=t*2.8+tau*j/24, radius=r+(1-u)*(1+j%2)*1.6;
            const h=(.08+.48*u)*fade;
            put(shards,x+Math.sin(a)*radius,.13+h*.7,z+Math.cos(a)*radius,.08,h,.09,a,.9);
          }
          if(name==='eclipse') {
            put(edging,x,3.2,z,r*.48*fade,1,r*.48*fade);
            put(shards,x,3.15,z,.33*u,2.5*u*fade,.33*u,t);
          }
        } else if(name==='loom'||name==='shroud') {
          const count=name==='loom' ? 4 : 6;
          for(let j=0;j<count;j++) {
            const a=t*(i%2 ? -1 : 1)+tau*j/count;
            put(shards,x+Math.sin(a)*r*.5,.12+u*.58,z+Math.cos(a)*r*.5,.027,1.23*fade,.03,a+Math.PI/2,.84);
          }
        } else if(lava || frost || name==='roots') {
          // An even crown of roots, a jagged molten split, or falling facets of ice.
          for(let j=0;j<6;j++) {
            const a=tau*j/6+i*2, tx=Math.sin(a),tz=Math.cos(a);
            const spread=r*(j%2 ? .6 : .84);
            if(lava) {
              const h=after && s.aftershock<0 ? 1.22*fade : .05;
              put(shards,x+tx*r*.47,h*.67,z+tz*r*.47,.12,h,r*.62,a);
            } else if(frost) {
              const h=(j%2 ? .67 : .92)*fade;
              put(shards,x+tx*spread,after ? .18 : .45+3.8*(1-u*u),z+tz*spread,.125,h,.16,a,.29);
            } else {
              const h=after ? (.72+.22*Math.sin(t*4+j))*fade : .07+.18*u;
              put(shards,x+tx*spread,h*.65,z+tz*spread,.14,h,.14,a+Math.PI/2,.54);
            }
          }
        } else if(!after && s.rush) {
          const dx=x-foe.x,dz=z-foe.z;
          const len=Math.hypot(dx,dz);
          put(shards,x-dx*.5,.086,z-dz*.5,.075,.04,len*.5,Math.atan2(dx,dz));
        }
      }
    }
    if(plate>0) {
      for(let i=0;i<8;i++) {
        const a=t*2.1+tau*i/8;
        put(shards,foe.x+.74*Math.sin(a),1.27+.14*Math.sin(5*t+i),foe.z+.74*Math.cos(a),
          .17,.47*Math.min(1,plate*4),.09,a,.23);
      }
    }
    for(const mesh of pools) if(mesh.count) {
      mesh.visible=true; mesh.instanceMatrix.needsUpdate=true;
      mesh.material.color.set(glints[zone]).multiplyScalar(mesh===fill ? 1 : 2.7);
    }
  }

  function endFight(won) {
    resetArts(); skill=foe.skill=null; hero.swing=hero.run=hero.roll=0;
    foe.wind=foe.swing=foe.run=foe.hurt=0;
    if(!won) {
      if(campaign()) {
        // Grave offsets stay relative to their clearing, including v2 saves.
        run.grave=run.essence ? {key:roomKey(),x:hero.x-centreX(room),z:hero.z-centreZ(room),value:run.essence} : null;
        run.essence=0; run.clear={}; run.patrols={}; run.at=null; run.time=clock; run.wounds=wounds;
        [run.zone,run.room]=run.checkpoint; run.hp=null; run.tonics=3;
        api.save(book);
      }
      sound('death'); music.sting('lose'); stage('fallen',2.8,6); return;
    }
    burst(foe.x,1,foe.z,fire,48,7);
    if(!boss) {
      const value=step>=6 ? 50 : 25;
      run.essence+=value; announce('+'+value+' essence');
      foe.rig.root.visible=false; foe.body.place(60+bodies.indexOf(foe.body)*2,1,0).setVel(0,0,0);
      foes.splice(foes.indexOf(foe),1);
      focus(foes[0]||null);
      if(!foe) {
        blade.release(); charge=0; strong.release(); hero.swing=0;
        delete run.patrols[roomKey()];
        run.clear[roomKey()]=true; sound('seal');
        if(step===7 && !found(section*3+zone)) {
          run.vaults=(run.vaults||0)|bit(section*3+zone);
          run.secrets|=bit(zone);
          const item=section*3+zone;
          if(item<=4) run.loot|=bit(item);
          else run.essence+=100;
          if(item===5) { hero.max=hpMax(); hero.hp+=12; }
          announce(relics[item]+'  ·  '+count(run.secrets)+'/3 shards',3);
          music.sting('found'); sound('heal');
        }
        save();
      }
      return;
    }
    if(kind==='daily' || zone===4) {
      const key=kind==='daily' ? 'daily' : campaign() ? 'storyBest' : 'rush';
      if(kind==='daily' && book.day!==today) { book.daily=null; book.day=today; }
      const last=book[key];
      book[key]={time:Math.min(last?.time??Infinity,clock),perfect:!wounds||!!last?.perfect};
      if(!wounds) book.perfect=(book.perfect||0)+1;
      if(campaign()) { run.finished=true; book.endings=(book.endings||0)|(run.weaver ? 2 : 1); }
      api.score(4); save(); music.sting('win'); sound('win'); stage('dawn',4,run.weaver ? 11 : 5);
    } else {
      if(zone===5) run.weaver=true;
      else mask|=bit(zone);
      run.essence+=150; run.checkpoint=[0,0]; run.bells=mask; run.zone=run.room=0;
      run.hp=null; run.tonics=3; run.at=null; run.time=clock; run.wounds=wounds;
      if(campaign()) api.save(book);
      api.score(count(mask)); sound('seal'); music.sting('found'); stage('reward',2.4);
    }
  }
  function advance() {
    choir.stop();
    if(mode==='intro'||mode==='phase'||mode==='talk') {
      if(boss) choir.prepare(foe.phase===1 && zone===4 ? 17 : 11+zone);
      stage('play');
    } else if(mode==='reward') enterRoad(kind==='rush' && mask===7 ? 4 : 0,0);
    else if(mode==='fallen' && campaign()) {
      enter(run.zone,run.room,!!run.zone && !run.room);
      hero.hp=hpMax(); tonics=3; announce('Return to your echo',2);
    } else { music.stop(); api.over(); }
  }
  function focus(a) {
    foe=a; skill=a?.skill||null; turn=a?.turn||0; recovery=a?.recovery||0;
  }
  function stun(a,length) {
    a.stun=length; a.skill=null; a.posture=a.swing=a.wind=0; a.recovery=.4;
    if(a===foe) { skill=null; recovery=.4; }
    resetArts(); sound('break'); burst(a.x,1,a.z,blue,18);
  }
  function incoming(damage,dist,radius,angle,parryable=true) {
    if(hero.hp<=0 || hitGrace>0) return;
    if(hero.roll && hero.roll*.42<K.grace && dist<radius+1.6) {
      riposte=1.6; stamina=Math.min(spMax(),stamina+38); announce('Perfect roll  ·  Strike!');
      sound('perfect'); juice.freeze(.055).flash(frost,.16,.15); return;
    }
    if(dist>=radius) return;
    if(guardTime>0 && parryable) {
      if(guardTime<.22) {
        stun(foe,1.65); riposte=1.7; sound('parry'); announce('Parry  ·  Finish!');
        juice.freeze(.087).flash(gold,.23,.2); music.hit(.65); return;
      }
      const cost=damage*(run.armour===1 ? .58 : .9);
      if(stamina>=cost) {
        stamina-=cost; fatigue=.45; sound('hit'); burst(hero.x,1,hero.z,fire,8); return;
      }
      stamina=0; announce('Guard broken');
    }
    const harm=damage*K.damage*(run.armour===2 ? .8 : 1)*(1+.12*run.cycle);
    hero.hp=Math.max(0,hero.hp-Math.round(harm)); wounds++; hitGrace=.45;
    hero.hurt=1; drinking=hero.swing=charge=0;
    hero.body.push(12*Math.sin(angle),0,12*Math.cos(angle));
    juice.shake(4).freeze(.06).flash('#f32124',.34,.24); sound('hurt'); gs.device.haptic('heavy');
    if(!hero.hp) endFight(false);
  }
  function harm(power,force) {
    foe.hp=Math.max(0,foe.hp-power); foe.hurt=1; foe.alert=true;
    const [x,y]=v.toScreen(foe.x,foe.scale*1.9,foe.z);
    juice.pop(x,y,String(power),{size:power>=50 ? 17 : 12,color:power>=50 ? frost : gold,life:.54,rise:26});
    if(!foe.hp) { endFight(true); return; }
    if(foe.vault && foe.hp<foe.max/2 && !foe.phase) {
      foe.phase=1; foe.art=['','hail','loom','gore'][zone];
      burst(foe.x,1,foe.z,blue,22); announce('The vault stirs');
    }
    const phase=zone===4 ? (foe.hp<=foe.max*.33 ? 2 : foe.hp<=foe.max*.67 ? 1 : 0) : +(foe.hp<=foe.max*.5);
    if(boss && phase>foe.phase) {
      juice.clear(); foe.phase=phase; foe.hurt=foe.run=foe.posture=foe.turn=turn=foe.stun=foe.swing=hero.swing=foe.wind=0;
      foe.scale*=zone===1 ? 1.21 : 1.045; foe.rig.root.scale.setScalar(foe.scale);
      foe.skill=skill=null; foe.recovery=recovery=.45; resetArts();
      burst(foe.x,.6,foe.z,motes[zone],46,7); music.riser(1.5);
      stage('phase',2.5,phase===2 ? 17 : 11+zone);
    } else if(!foe.stun && (foe.posture+=force)>=100) {
      stun(foe,1.45); announce('Stagger  ·  Finish!');
    }
  }
  function strike() {
    const back=Math.cos(foe.yaw-hero.yaw)>.55;
    const counter=riposte>0 || foe.stun>0 || back;
    const hard=hero.combo===2;
    const base=heavy ? 37+(found(6)?6:0)+Math.round(held*42) : hard ? 33 : 19;
    const power=(base+(mask&4 ? 4 : 0)+run.stats[2]*3+(counter ? 44 : 0))*[1,1.35,.84][run.weapon];
    if(back) announce('Backstab');
    if(counter) { foe.stun=riposte=0; foe.posture=0; }
    const push=counter ? 12 : hard ? 7 : 3;
    foe.body.push(push*Math.sin(hero.yaw),0,push*Math.cos(hero.yaw));
    burst(foe.x,foe.scale,foe.z,counter ? blue : fire,hard ? 27 : 12);
    v.flash(foe.x,1,foe.z,{col:counter ? frost : gold,i:hard ? 12 : 6,reach:3,life:.15});
    juice.shake(hard ? 2 : .7).freeze(hard ? .054 : .024);
    sound('hit',hero.combo); gs.device.haptic(hard ? 'medium' : 'light');
    harm(Math.round(power*artArmour()),(heavy ? 48+held*30 : hard ? 23 : 11)*(run.weapon===1 ? 1.3 : 1));
  }
  function rune() {
    if(!mask || magic>0) return;
    magic=runeTime(); echo=.65; sound('cast');
    burst(hero.x,.5,hero.z,blue,35,7);
    if(mask&1) hero.hp=Math.min(hero.max,hero.hp+25+run.stats[3]*3);
    if(foe && (mask&2)) stun(foe,1.5);
    if(foe && (mask&4)) harm(58+run.stats[3]*7,25);
  }
  function player(dt,d,angle) {
    const k=stick.active ? stick : keys.axis();
    if(travel()) {
      targetYaw+=((keys.held('z')?1:0)-(keys.held('c')?1:0))*dt*2.65;
      yaw+=clamp((targetYaw-yaw)*(1-Math.exp(-22*dt)),-dt*7,dt*7);
      viewSin=Math.sin(yaw); viewCos=Math.cos(yaw);
    }
    stickX=k.x; stickY=k.y;
    const x=steerX=stickX*viewCos+stickY*viewSin, z=steerZ=stickY*viewCos-stickX*viewSin;
    const mag=Math.hypot(x,z);
    const moving=mag>.08, dir=moving ? Math.atan2(x,z) : hero.yaw;
    if(blade.pressed()) attack=.19;
    if(evade.pressed()) dodge=.2;
    if(flask.pressed()) heal=.2;
    if(spell.pressed()) cast=.2;
    if(shield.pressed()) guardBuffer=.18;
    guardBuffer-=dt;
    const block=guardBuffer>0 || shield.isDown || keys.held('f');
    const hold=strong.pressed() || strong.isDown || keys.held('u');
    fatigue-=dt; chainTime-=dt; riposte-=dt; hitGrace-=dt; magic-=dt; echo-=dt;
    hero.hurt=Math.max(0,hero.hurt-dt*5);
    if(fatigue<=0 && !charge) stamina=Math.min(spMax(),stamina+dt*(K.regain+(mask&2 ? 12 : 0)+run.stats[1]*2)*(block ? .42 : 1));
    if(drinking>0) {
      drinking-=dt;
      if(drinking<=0) {
        hero.hp=Math.min(hero.max,hero.hp+(found(9)?80:60)); sound('heal'); burst(hero.x,.4,hero.z,[.6,3,1],32);
      }
    }
    if(!hero.roll && drinking<=0 && dodge>0 && stamina>=rollCost() && (!hero.swing || hero.swing>.4)) {
      hero.roll=.001; hero.swing=charge=0; hero.yaw=moving ? dir : angle+Math.PI;
      stamina-=rollCost(); fatigue=.32; dodge=0; sound('roll');
    }
    guardTime=block && !hero.roll && !hero.swing && drinking<=0 ? guardTime+dt : 0;
    if(hero.roll) {
      const speed=K.roll*(1.2-.55*hero.roll);
      move(hero,Math.sin(hero.yaw)*speed,Math.cos(hero.yaw)*speed,dt);
      hero.roll+=dt/.42;
      if(hero.roll>=1) hero.roll=0;
    } else {
      if(!hero.swing && drinking<=0 && !guardTime && zone) {
        if(heal>0 && tonics && hero.hp<hero.max) { tonics--; drinking=.45; heal=charge=0; }
        else if(cast>0) { rune(); cast=0; if(mode!=='play') return; }
        else if(hold && stamina>=27) {
          if(!charge) sound('charge');
          charge=Math.min(1,charge+dt*1.3);
        } else if(charge || (stamina>=14 && (attack>0 || (stamina>=34 &&
          (blade.isDown || keys.held(' ') || keys.held('j')))))) {
          heavy=!!charge; held=charge; charge=0;
          chain=heavy ? 2 : chainTime>0 ? (chain+1)%3 : 0;
          hero.combo=chain; chainTime=.86;
          hero.swing=.001; hero.span=K.slash*(heavy ? 1.62 : chain===2 ? 1.37 : 1)*[1,1.23,.8][run.weapon];
          attack=0; stamina-=heavy ? 27 : 14; fatigue=.31; sound('slash',chain);
        }
      }
      const lock=foe && !foe.hidden && (hero.swing || guardTime || charge || d<4);
      hero.yaw+=gs.math.angleDiff(hero.yaw,lock ? angle : dir)*Math.min(1,dt*(lock ? 34 : 20));
      const speed=moving ? K.pace*artStride()*Math.min(1,mag)*(hero.swing || guardTime || charge ? .43 : drinking>0 ? .25 : 1) : 0;
      let lunge=0;
      if(hero.swing) {
        if(foe && hero.swing<.46 && d>1.5) lunge=riposte>0 ? 15 : 8;
        const prev=hero.swing; hero.swing+=dt/hero.span;
        if(prev<.42 && hero.swing>=.42) {
          smash();
          if(foe && !foe.hidden && d<K.reach+foe.scale*.3) strike();
        }
        if(hero.swing>=1) hero.swing=0;
      }
      move(hero,Math.sin(dir)*speed+Math.sin(angle)*lunge,Math.cos(dir)*speed+Math.cos(angle)*lunge,dt);
    }
    attack-=dt; dodge-=dt; heal-=dt; cast-=dt;
  }
  function ring(inner, outer, color, arc = Math.PI * 2) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 60, 1, -Math.PI/2 - arc/2, arc),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.rotation.order = 'YXZ'; mesh.rotation.x = -Math.PI / 2; v.scene.add(mesh);
    return mesh;
  }
  const beacons=[gold,frost,'#8cffab','#fb9bff'].map(color=>{
    const mesh=new THREE.Mesh(new THREE.OctahedronGeometry(.27),pbr(color,{glow:2.4}));
    v.scene.add(mesh); return mesh;
  });
  const urn=new THREE.Mesh(new THREE.LatheGeometry([[0,0],[.32,0],[.47,.48],[.38,.72],[.26,.8],[.33,.93],[.22,.94],[.18,.79],[0,.35]].map(([x,y])=>new THREE.Vector2(x,y)),12),
    pbr('#df9960',{rough:.36,metal:.55}));
  urn.castShadow=true; v.scene.add(urn);
  function smash() {
    if(!travel() || breaking || Math.hypot(hero.x-urn.position.x,hero.z-urn.position.z)>2.45) return;
    breaking=1; burst(urn.position.x,.6,urn.position.z,fire,29); sound('break');
    if(!run.pots) run.pots={};
    if(!run.pots[roomKey()]) {
      run.pots[roomKey()]=true; run.essence+=12; announce('+12 essence'); save();
    }
  }
  function roadName() {
    if(step===5 && Math.abs(hero.x)>9) return gardens[zone-1];
    return step===7 ? 'Whisper Vault' : zones[zone][section];
  }
  function hudTop() { return api.scoreArea().bottom+10; }
  function retreatY(top) { return top+22; }
  function canRetreat() { return campaign() && run.checkpoint[0] && elapsed>.55; }
  function gate(i,walking=false) {
    if(!i || i>3 || (mask&bit(i) && !campaign())) return;
    enterRoad(i,campaign()?1:0,walking);
  }
  const kingOpen=()=>campaign() && mask===7;
  const abyssOpen=()=>campaign() && run.secrets===7 && !run.weaver;
  function conversation() {
    if(step!==4 || !travel()) return '';
    const dz=hero.z-centreZ(room)+1;
    if(Math.hypot(hero.x+3.4,dz)<2.5) return 'Talk to Keeper';
    if(Math.hypot(hero.x-2.9,dz)<4.85) return 'Visit shrine';
    return '';
  }
  function visit() {
    const action=conversation();
    if(action==='Talk to Keeper') stage('talk',2.8,7+zone);
    else if(action) camp();
  }
  function journeyStep(dt) {
    const g=run.grave;
    if(g && g.key===roomKey() && Math.hypot(hero.x-centreX(room)-g.x,hero.z-centreZ(room)-g.z)<1.55) {
      run.grave=null; run.essence+=g.value; sound('seal'); announce(g.value+' essence recovered'); save();
    }
    const walking=!hero.roll && !hero.swing && !guardTime && drinking<=0 && !charge && !hero.hurt;
    const x=hero.x, z=hero.z;
    if(!zone) {
      if(!walking) return;
      if(steerZ<-.24 && z<=-2.55) {
        for(let i=1;i<=3;i++) if(Math.abs(x-(i-2)*4)<1.35) { gate(i,true); return; }
      }
      if(Math.abs(z-2.55)<1.85) {
        if(kingOpen() && x>5.85 && steerX>.3) enterRoad(4,0);
        else if(abyssOpen() && x< -5.85 && steerX<-.3) enterRoad(5,0);
      }
      return;
    }
    if(!travel()) return;
    const next=roadAt(x,z);
    if(next!==room) crossing(next);
    if(step===5 && !breaking && Math.hypot(x-urn.position.x,z-urn.position.z)<1.35) smash();
    if(step===4 && Math.hypot(x,z-centreZ(room))<5 &&
        (run.checkpoint[0]!==zone || run.checkpoint[1]!==room)) {
      run.checkpoint=[zone,room];
      run.shrines[zone]=Math.max(run.shrines[zone],room);
      announce('Shrine lit  ·  Checkpoint saved',2); sound('seal'); save();
    }
    // The Abbey is a separate doorway well beyond the first clearing.
    // A hit, roll, cancelled drag or brush past its edge cannot send us home.
    if(walking) {
      if(room===1 && z>threshold && steerZ>.3) { enterRoad(0,0,true); return; }
      if(room===18 && z<lastZ-threshold && steerZ<-.3 && !foes.length) {
        enterRoad(mask&bit(zone) ? 0 : zone,0,true); return;
      }
      if(step===7 && !foes.length && x*side(section)>spur+7.5 && steerX*side(section)>.3) {
        enterRoad(zone%3+1,section*6+3,true); return;
      }
    }
    // Persist the spot after stopping, plus occasional saves on long walks.
    // Never write a save every tick while standing or pushing against a wall.
    if(Math.abs(x-hero.px)+Math.abs(z-hero.pz)>.002) {
      settle=.55;
      if((saveAfter-=dt)<=0) save();
    } else if(settle>0 && (settle-=dt)<=0) save();
  }

  function enemies(dt) {
    const target=foe;
    for(const a of foes) {
      focus(a);
      const dx=hero.x-a.x,dz=hero.z-a.z,d=Math.hypot(dx,dz);
      if(a.hidden && (d<4.7 || foes.length===1)) { a.hidden=false; a.alert=true; announce('Ambush!'); }
      if(a.hidden) continue;
      if(d<5 || a.hurt) a.alert=true;
      if(a.stun>0) {
        a.stun-=dt; a.hurt=.75; move(a,0,0,dt);
      } else if(!a.alert) {
        const vx=2*Math.cos(clock*1.16+a.origin);
        a.yaw+=gs.math.angleDiff(a.yaw,Math.sign(vx)*Math.PI/2)*dt*7;
        move(a,vx,0,dt);
      } else enemy(dt,d,Math.atan2(dx,dz));
      a.skill=skill; a.turn=turn; a.recovery=recovery;
      if(mode!=='play') return;
    }
    focus(target);
  }
  function update(dt) {
    juice.update(dt); if(juice.frozen) return;
    t+=dt; elapsed+=dt; arrival+=dt; ttl-=dt; sparks.update(dt);
    if(firstFrame) { firstFrame=false; music.start(); }
    const mix=mode==='menu' ? .32 : mode==='dawn' ? .5 : boss ? .96 : foe ? .75 : .43;
    if(mix!==level) { music.intensity(mix,.72); level=mix; }
    const climax=!!(boss && foe?.phase && mode!=='dawn');
    if(climax!==previous) { music.final(climax); previous=climax; }
    if(!low() || Math.floor(t*60)%3===0) sparks.emit({x:hero.x+rnd(-8,8),y:zone===2 ? 6 : 0,z:hero.z+rnd(-7,7),
      vy:zone===2 ? -2 : rnd(.5,2.2),vx:.38,life:3,size:rnd(.022,.065),col:motes[zone]});
    if(mode==='menu') return;
    if(mode!=='play') {
      if(mode==='dawn' && elapsed>=1.25 && elapsed-dt<1.25) {
        juice.flash('#fff2bb',.96,.9); burst(hero.x,1,hero.z,fire,75,8); v.cut();
      }
      if(mode==='fallen') hero.death=Math.min(1,elapsed);
      if(mode==='dawn'||mode==='reward') foe.death=Math.min(1,elapsed);
      if(elapsed>=duration) advance();
      return;
    }
    clock+=dt; manual-=dt;
    if(foes.length===2 && manual<=0) {
      const other=foes[0]===foe ? foes[1] : foes[0];
      if(!other.hidden && Math.hypot(other.x-hero.x,other.z-hero.z)+.8<Math.hypot(foe.x-hero.x,foe.z-hero.z)) focus(other);
    }
    const dx=foe ? foe.x-hero.x : 0,dz=foe ? foe.z-hero.z : -1;
    player(dt,Math.hypot(dx,dz),Math.atan2(dx,dz));
    if(mode!=='play') return;
    if(foe) enemies(dt);
    if(mode!=='play') return;
    world.step(dt); sync(hero);
    for(const a of foes) sync(a);
    if(hero.run>.6 && !hero.roll && (ambient-=dt)<=0) { sound('step',zone); ambient=.32; }
    journeyStep(dt);
  }
  function pose(a,index,alpha) {
    const p=a.rig.root.position;
    p.set(a.px+(a.x-a.px)*alpha,0,a.pz+(a.z-a.pz)*alpha);
    a.rig.root.rotation.y=a.yaw;
    a.rig.pose(t,a.run,a.swing,index ? a.combo : charge ? 2 : a.combo,a.roll,a.hurt,
      index ? a.wind : Math.min(1,charge*3),a.death,index ? 0 : Math.min(1,guardTime*14),a.phase,
      index ? 0 : run.weapon,index ? 0 : run.armour);
    if(mode==='play') cuts[index].draw(a,index ? '#ff7340' : riposte>0 || run.weapon===2 ? frost : gold);
    return p;
  }
  const eye=new THREE.Vector3(), look=new THREE.Vector3(), aim=new THREE.Vector3();
  const sy=Math.sin(.49), cy=Math.cos(.49);
  const field=Math.tan(v.cam.fov*Math.PI/360);
  // Frame the whole fight, including a second guard regardless of lock-on.
  // Fit the head, feet and shoulders in camera space. A diagonal across
  // the arena needs room for the player closest to the lens on a phone.
  function frameFight(p,hudY) {
    const sx=Math.sin(yaw+.18), cx=Math.cos(yaw+.18);
    let left=p.x,right=p.x,near=p.z,far=p.z,height=1.05;
    for(const a of foes) if(!a.hidden) {
      const q=a.rig.root.position;
      left=Math.min(left,q.x); right=Math.max(right,q.x);
      far=Math.min(far,q.z); near=Math.max(near,q.z);
      height=Math.max(height,a.scale);
    }
    look.set((left+right)*.5,height,(near+far)*.5);
    // Bias the foreground fighter away from the thumb controls. Limit the
    // sideways correction as the two pass each other at the same depth.
    const dx=p.x-look.x,dz=p.z-look.z,across=dx*cx-dz*sx;
    const shift=across*clamp((dx*sx+dz*cx)/Math.max(2,Math.abs(across)),-.65,.65);
    look.x+=shift*cx; look.z-=shift*sx;
    const side=field*.9*W/H, top=field*Math.max(.3,1-2*(hudY+37)/H), bottom=field*Math.max(.3,1-156/H);
    let distance=7.25;
    for(let i=-1;i<foes.length;i++) {
      const a=i<0 ? hero : foes[i];
      if(a.hidden) continue;
      const q=a.rig.root.position, x=q.x-look.x, z=q.z-look.z;
      const along=x*sx+z*cx, depth=along*cy, head=a.scale*2.06-height;
      distance=Math.max(distance,
        depth+head*sy+(Math.abs(x*cx-z*sx)+.52*a.scale)/side,
        depth+head*sy+(head*cy-along*sy)/top,
        depth-height*sy+(height*cy+along*sy)/bottom);
    }
    eye.set(look.x+distance*sx*cy,height+distance*sy,look.z+distance*cx*cy);
  }
  function follow(p,alpha,hudY) {
    // Look into turns and lift the camera to show the ground behind us
    // on the return trip. Keep the chosen heading when leaving a fight.
    interest=foe ? boss ? 1 : clamp((9-Math.hypot(foe.x-p.x,foe.z-p.z))/3,0,1) : 0;
    if(interest) frameFight(p,hudY);
    if(interest<1) {
      const back=Math.max(0,stickY), across=stickX*1.45, distance=7+2.6*back, ahead=2-3.9*back;
      const f=1-interest;
      eye.set(eye.x*interest+f*(p.x+across*.54*viewCos+distance*viewSin),eye.y*interest+f*(4.5+3.9*back),
        eye.z*interest+f*(p.z-across*.54*viewSin+distance*viewCos));
      look.set(look.x*interest+f*(p.x+across*viewCos-ahead*viewSin),look.y*interest+f,
        look.z*interest+f*(p.z-across*viewSin-ahead*viewCos));
    }
    // Only a scene cut snaps. Let the lens settle after the last hit.
    const now=t+alpha/60, k=camTime<0 ? 1 : gs.juice.approach(0,1,K.follow,Math.max(0,now-camTime));
    camTime=now;
    v.cam.position.lerp(eye,k); aim.lerp(look,k); v.cam.lookAt(aim);
  }
  function draw(c,alpha=1) {
    const top=hudTop();
    const dawn=mode==='dawn' && elapsed>=1.25;
    const weather=clamp(.34+.65*Math.sin(clock*.041+zone*2),0,1);
    for(const cut of cuts) cut.mesh.visible=false;
    hero.rig.root.visible=mode!=='phase' && mode!=='talk';
    const p=pose(hero,0,alpha);
    for(let i=0;i<2;i++) {
      const a=foes[i], pair=signs[i];
      for(const r of pair) r.visible=false;
      if(!a) continue;
      a.rig.root.visible=!dawn && !a.hidden;
      if(!a.rig.root.visible) continue;
      pose(a,i+1,alpha);
      if(a.skill && mode==='play') {
        const s=a.skill;
        for(const r of pair) {
          const border=r===pair[0];
          r.visible=true; r.position.set(s.x,border ? .065 : .05,s.z);
          r.scale.setScalar(s.radius*(border ? 1 : s.age/s.span));
          r.material.color.set(s.tint); r.material.opacity=border ? 1 : .19+.38*s.age/s.span;
        }
      }
    }
    drawArts(t);
    lockRing.visible=mode==='play' && !!foe && foes.length>1 && Math.hypot(foe.x-hero.x,foe.z-hero.z)<9;
    if(lockRing.visible) { lockRing.position.copy(foe.rig.root.position); lockRing.position.y=.085; }
    pulse.visible=echo>0;
    if(pulse.visible) { pulse.position.set(p.x,.12,p.z); pulse.scale.setScalar((.66-echo)*10); pulse.material.opacity=echo*1.5; }
    const grave=run.grave;
    beacons[0].visible=travel() && room===18 && !foes.length;
    beacons[1].visible=travel() && step===7 && !foes.length;
    beacons[2].visible=step===4;
    beacons[3].visible=grave?.key===roomKey();
    if(beacons[0].visible) beacons[0].position.set(0,1,lastZ-threshold);
    if(beacons[1].visible) beacons[1].position.set(side(section)*(spur+7.5),1,centreZ(room));
    if(beacons[2].visible) beacons[2].position.set(2.9,1,centreZ(room)-1);
    if(beacons[3].visible) beacons[3].position.set(grave.x+centreX(room),1,grave.z+centreZ(room));
    for(const b of beacons) if(b.visible) { b.position.y+=.15*Math.sin(t*3); b.rotation.y=t*1.7; }
    urn.visible=travel() && !breaking;
    if(step===4) figures[9].pose(t,0,0,0,0,0,0,0);
    const u=duration ? elapsed/duration : 0, portrait=Math.max(1,H/W);
    if((mode==='intro'||mode==='phase') && foe) {
      const f=foe.rig.root.position;
      // Frame the crown and feet, even during a change in scale.
      const distance=foe.scale*(mode==='phase' ? 1.47 : 1.12);
      const shot=gs.cutscene.along([{x:-2.8,y:1,z:3.8},{x:-.8,y:1.55,z:4.8},{x:1.4,y:2.2,z:5.4}],u);
      const yaw=mode==='phase' ? foe.yaw : 0;
      shot.z*=distance;
      shot.y+=foe.scale*.44;
      v.cam.position.set(f.x+Math.sin(yaw)*shot.z+Math.cos(yaw)*shot.x,shot.y,f.z+Math.cos(yaw)*shot.z-Math.sin(yaw)*shot.x);
      v.cam.lookAt(f.x,foe.scale*1.12,f.z);
    } else if(mode==='talk') {
      v.cam.position.set(-4.4+u,1.6,centreZ(room)+2.25); v.cam.lookAt(-3.4,1.17,centreZ(room)-1);
    } else if(!zone || dawn) {
      const intro=mode==='intro' ? 1-u : 0;
      const open=!dawn && (kingOpen() || abyssOpen());
      v.cam.position.set(p.x*.54,(open ? 6.2 : 3.2)+intro*2,Math.max(8,(open ? 14.4 : 10.7)*portrait+p.z*.32)+intro*2);
      v.cam.lookAt(p.x*.54,1,open ? 1 : 0);
    } else follow(p,alpha,top);
    scenery(dawn ? 0 : zone,mask,t,room,dawn ? 0 : clock/240,dawn ? 0 : weather,p,kingOpen(),abyssOpen());
    juice.begin(c); v.render(c,W,H); juice.end(c,W,H);
    if(zone && arrival<.22 && mode==='play') {
      c.fillStyle='rgba(14,10,23,'+(.7*(1-arrival/.22))+')'; c.fillRect(0,0,W,H);
    }
    hud(c,top);
  }
  // Rotate the paths with the view, including the north tick on the rim.
  const compassRadius=()=>H<350 ? 25 : 30;
  function faceNorth() { targetYaw=yaw+gs.math.angleDiff(yaw,0); }
  function compass(c,top) {
    const r=compassRadius(), mid=W-r-7, y=top+13+r, scale=r/29;
    c.save(); c.translate(mid,y); c.rotate(yaw);
    c.fillStyle=gold;
    c.beginPath(); c.moveTo(0,-r-5); c.lineTo(3,-r); c.lineTo(-3,-r); c.fill();
    c.beginPath(); c.arc(0,0,r,0,Math.PI*2);
    c.fillStyle='#100f1ed9'; c.fill(); c.strokeStyle='#edcf8c'; c.lineWidth=1; c.stroke(); c.clip();
    c.scale(scale,scale); c.translate(-hero.x,-hero.z);
    c.lineCap='round';
    for(const path of paths) {
      const {x,z,dx,dz,kind}=path;
      if(path.lo>hero.z+31 || path.hi<hero.z-31) continue;
      const tint=kind==='garden' ? jade : kind==='road'||kind==='clearing' ? gold : frost;
      if(!dx && !dz) {
        c.fillStyle=tint+'40'; c.beginPath(); c.arc(x,z,path.r,0,Math.PI*2); c.fill();
      } else {
        c.strokeStyle=tint; c.lineWidth=kind==='road' ? 2.1 : 1.5;
        c.beginPath(); c.moveTo(x,z); c.lineTo(x+dx,z+dz); c.stroke();
      }
    }
    function diamond(x,z,color,size) {
      c.beginPath(); c.moveTo(x,z-size); c.lineTo(x+size,z); c.lineTo(x,z+size); c.lineTo(x-size,z);
      c.closePath(); c.strokeStyle='#140f21'; c.lineWidth=1.4; c.stroke(); c.fillStyle=color; c.fill();
    }
    for(let s=0;s<3;s++) {
      const z=centreZ(s+19);
      if(Math.abs(z-hero.z)<33) diamond(centreX(s+19),z,frost,3.5);
      if(Math.abs(z-2*spacing-hero.z)<33) diamond(2.9,z-2*spacing-1,jade,3.4);
      if(Math.abs(z-3*spacing-hero.z)<33 && !run.pots?.[zone*32+s*6+5])
        diamond(gardenX(s),z-3*spacing+1,jade,2.7);
    }
    if(room<3) diamond(0,threshold,'#fff',3.5);
    if(room>=17 && room<=18) diamond(0,lastZ-threshold,gold,3.5);
    const g=run.grave;
    if(g && (g.key>>5)===zone) diamond(centreX(g.key%32)+g.x,centreZ(g.key%32)+g.z,'#f798ff',3);
    c.translate(hero.x,hero.z);
    if(stickX || stickY) c.rotate(Math.atan2(steerX,-steerZ));
    else c.rotate(-yaw);
    c.beginPath(); c.moveTo(0,-5.2); c.lineTo(3.6,3.6); c.lineTo(0,2); c.lineTo(-3.6,3.6); c.closePath();
    c.strokeStyle='#241720'; c.lineWidth=2.5; c.stroke(); c.fillStyle='#fff'; c.fill();
    c.restore();
  }
  function bearing(dx,dz) {
    const a=Math.atan2(dx,-dz)+yaw;
    return '↑↗→↘↓↙←↖'[Math.round(a*4/Math.PI)&7];
  }
  function directions() {
    const x=hero.x,z=hero.z;
    const hand=side(section);
    if(room===1 && z>3 && (steerZ>.15 || viewCos<0)) return bearing(0,1)+'   Vesper Abbey';
    if(room===1 && arrival<7 && Math.abs(yaw)<.05) return 'Drag on the right to look around';
    if(room===18) return foes.length ? 'Defeat the last guard to open the gate' : bearing(0,-1)+'   '+(mask&bit(zone) ? lands[0] : lords[zone]);
    if(step===7) {
      if(z<centreZ(room)-spacing+4) return bearing(-hand,0)+'   Gold road';
      if(!foes.length && z>centreZ(room)-4) return bearing(hand,0)+'   '+lands[zone%3+1];
      return bearing(0,-1)+'   Gold road';
    }
    if((step===2 || step===3) && Math.abs(z-centreZ(room))<6)
      return bearing(hand,0)+'   Whisper Vault';
    if(step===4 && x<-.5 && x>-5) return bearing(-1,0)+'   Keeper';
    if(step===4 && x*hand< -5) return bearing(0,-1)+'   '+gardens[zone-1];
    if(step===5 && x*hand< -9 && !breaking) return bearing(urn.position.x-x,urn.position.z-z)+'   Essence';
    if(step===6 && x*hand< -5) return bearing(hand,0)+'   Gold road';
    return '';
  }

  function hud(c,top) {
    c.save();
    const mid=W/2;
    function label(str,x,y,size=11,color=gold,serif=false,shadow=true) {
      c.textAlign='center'; c.textBaseline='middle'; c.fillStyle=color;
      c.font=(serif ? 'bold '+size+'px Georgia, serif' : '600 '+size+'px Rubik, sans-serif');
      if(shadow) { c.shadowColor='#000'; c.shadowBlur=3; c.shadowOffsetY=1; }
      c.fillText(str,x,y,W-18);
      if(shadow) c.shadowBlur=c.shadowOffsetY=0;
    }
    function bar(x,y,w,h,f,color) {
      c.fillStyle='#130f19dc'; c.fillRect(x-2,y-2,w+4,h+4);
      c.fillStyle=color; c.fillRect(x,y,w*f,h);
      c.fillStyle='#ffffff70'; c.fillRect(x,y,w*f,1);
    }
    function button(x,y,r,b,text,col,progress=0) {
      c.beginPath(); c.arc(x,y,b.isDown ? r-2 : r,0,Math.PI*2);
      c.fillStyle=b.isDown ? '#866444ea' : '#100e18bd'; c.fill();
      c.strokeStyle=col; c.lineWidth=1; c.stroke();
      if(progress>0) {
        c.beginPath(); c.arc(x,y,r+1,-Math.PI/2,(Math.min(1,progress)*2-.5)*Math.PI);
        c.lineWidth=2.25; c.stroke();
      }
      label(text,x,y,10,col,false,false);
    }
    function plaque(x,y,w,a,b='',size=12,color=gold) {
      const touched=pending && Math.abs(pending.x-x)<w/2 && pending.y>=y-13 && pending.y<=y+(b ? 20 : 13);
      c.fillStyle=touched ? '#61452bf5' : '#100e18e8'; c.fillRect(x-w/2,y-13,w,b ? 33 : 26);
      c.fillStyle=color; c.fillRect(x-w/2,y-13,w,.8);
      label(a,x,y-(b ? 3 : 0),size,color,true,false);
      if(b) label(b,x,y+11,9,'#fff',false,false);
    }
    if(mode==='menu') {
      const {y,h,w}=rows(top);
      c.fillStyle=kind ? '#07061299' : '#09061542'; c.fillRect(0,0,W,H);
      label(caption,mid,top+12,23,gold,true);
      label(sub,mid,top+34,10,'#fff');
      for(let i=0;i<options.length;i++) {
        const [a,b]=options[i];
        if(h<35) plaque(mid,y+i*h,w,a+'   ·   '+b,'',10,i===0 ? gold : '#ffefd0');
        else plaque(mid,y+i*h,w,a,b,a.length>27 ? 10 : 13,i===0 ? gold : '#ffefd0');
      }
    } else if(mode!=='play') {
      c.fillStyle='#090812ea'; c.fillRect(0,0,W,top+10); c.fillRect(0,H-65,W,65);
      const heading=mode==='intro' ? zone ? lords[zone] : lands[0] :
        mode==='fallen' ? campaign() ? 'You fell' : 'Your watch ends' :
        mode==='reward' ? zone===5 ? 'The thread is severed' : 'Bell awakened' :
        mode==='phase' ? ['','The hart unbound','Winter’s mirror','Molten heart',foe.phase===2 ? 'Total eclipse' : 'The silent choir','The last thread'][zone] :
        mode==='talk' ? 'The Keeper' : kind==='daily' ? 'Daily duel won' : run.weaver ? 'Voices restored' : 'Dawn over Vesper';
      label(heading,mid,H-46,17,gold,true);
      label(line>=0 ? verses[line] : zone===5 ? 'The true dawn is within reach' : gifts[zone],mid,H-25,11,'#fff');
      if(mode==='fallen' && campaign()) {
        const [z,r]=run.checkpoint;
        label('Returning to '+(r ? zones[z][Math.floor((r-1)/6)] : lands[z]),mid,H-9,10);
        if(canRetreat()) plaque(mid,retreatY(top),132,'Retreat to Abbey');
      } else if(mode!=='fallen') label(mode==='dawn' ? timeText(clock)+(wounds ? '' : '  ·  Flawless') : 'Tap to skip',mid,H-9,9);
    } else if(!zone) {
      label(lands[0],mid,top,17,gold,true);
      label((campaign() ? kingOpen() ? 'Seek the Bell King' : 'Walk through an arch' : 'Choose a gate')+'   ·   '+count(mask)+' / 3 bells',mid,top+18,11,'#fff');
      if(campaign()) {
        plaque(48,19,82,'Shrine');
        label(run.essence+' essence',W-47,19,10);
        if(kingOpen()) label('Bell King   →',W-47,H*.60,11,gold,true);
        if(abyssOpen()) label('←   Abyss',42,H*.60,11,frost,true);
      }
      // Keep the names over the arches in landscape and leave enough
      // room between the names when all five gates fit on a phone.
      const [centre,height]=v.toScreen(0,4.4,-3);
      const gap=clamp(v.toScreen(4,4.4,-3)[0]-centre,82,mid-42);
      const anchor=clamp(centre,42+gap,W-42-gap), y=Math.max(height,top+35);
      for(let i=1;i<=3;i++) {
        const done=mask&bit(i), tint=done ? '#c7bcac' : ['','#ffb9aa',frost,'#ffcf80'][i];
        if(campaign()) {
          const at=anchor+(i-2)*gap;
          label(lands[i],at,y,11,tint,true);
          if(done) label('✦',at,y+(y<top+47 ? 13 : -13),11,gold);
        } else plaque(mid+(i-2)*W/3,H-36,W/3-5,lands[i],done ? 'Awakened' : gifts[i],12,tint);
      }
      stick.draw(c);
    } else {
      bar(12,13,86,6,hero.hp/hero.max,'#e24644');
      bar(12,23,78,3,stamina/spMax(),'#71dca0');
      label(campaign() ? run.essence+' essence' : timeText(clock),W-51,18,11,gold,true);
      if(foe && (boss || interest>.18 || skill)) {
        label(boss ? lords[zone] : step===7 ? ['','Hollowthorn','The Glass Widow','Kiln Hound'][zone] : ['','Thorn Guard','Rime Guard','Forge Guard'][zone],mid,top,13,'#ffedc9',true);
        bar(mid-88,top+11,176,4,foe.hp/foe.max,'#ba4246');
        bar(mid-88,top+19,176,2,foe.posture/100,gold);
        let warning=skill;
        for(const a of foes) if(a!==foe && !a.hidden) {
          const [x,y]=v.toScreen(a.x,2.35,a.z);
          bar(clamp(x,22,W-22)-17,clamp(y,top+40,H-98),34,3,a.hp/a.max,'#f05d50');
          if(a.skill && (!warning || a.skill.span-a.skill.age<warning.span-warning.age)) warning=a.skill;
        }
        if(warning) label(warning.span-warning.age<K.grace ? warning.parry ? 'PARRY / ROLL' : 'ROLL!' : warning.next.toUpperCase(),mid,top+34,12,'#fff1bb');
        else if(ttl>0) label(title,mid,top+34,11,frost);
      } else {
        label(ttl>0 ? title : roadName(),mid,top,13,gold,true);
        const hint=directions(), action=conversation();
        if(action) plaque(mid,top+35,122,action,'',12,'#acffce');
        else if(hint) label(hint,mid,top+19,11,step===7 || step===2 || step===3 ? frost : '#fff');
      }
      if(travel()) compass(c,top);
      if(gs.controls.onScreen()) {
        stick.draw(c,{alpha:stick.active ? .6 : .36});
        const finish=riposte>0||foe?.stun>0;
        button(W-33,H-45,22,blade,finish ? 'Finish' : 'Slash',finish ? frost : gold,heavy ? 0 : hero.swing);
        button(W-83,H-30,18,evade,'Roll',stamina<rollCost() && !hero.roll ? '#a09890' : frost,hero.roll);
        button(W-80,H-75,17,shield,'Guard',guardTime ? frost : gold,guardTime ? 1-guardTime/.22 : 0);
        button(W-29,H-94,17,strong,charge ? Math.round(charge*100)+'%' : 'Heavy',charge===1 ? frost : gold,charge || (heavy ? hero.swing : 0));
        button(24,H-110,15,flask,drinking>0 ? '…' : 'HP '+tonics,tonics ? '#9cffa7' : '#aaa',drinking/.45);
        if(mask) button(68,H-110,16,spell,magic>0 ? Math.ceil(magic) : 'Rune',magic>0 ? '#aaa' : frost,magic>0 ? 1-magic/runeTime() : 0);
      }
    }
    c.restore();
  }
  function rows(top=hudTop()) {
    const h=Math.min(43,(H-top-52)/options.length);
    return {h,w:Math.min(W-26,275),y:H-h*options.length+h*.43-6};
  }
  // Menus and interactions commit on a tap. Roads have no touch targets.
  // On the left a drag from a plaque can still become a movement gesture.
  function down(x,y,id=0) {
    const tap=go=>{ if(!pending) pending={x,y,id,go}; };
    if(mode==='menu') {
      const row=rows(), i=Math.floor((y-row.y)/row.h+.44);
      if(Math.abs(x-W/2)<row.w/2 && options[i]) tap(options[i][2]);
      return;
    }
    if(mode==='fallen') {
      if(canRetreat() && Math.abs(x-W/2)<66 && Math.abs(y-retreatY(hudTop()))<14)
        tap(()=>{ choir.stop(); enterRoad(0,0); });
      return;
    }
    // A first drag out of the Abbey intro can go all the way down a road.
    if(mode==='intro' && campaign() && !zone && stick.wants(x,y)) {
      advance(); stick.down(x,y,id); return;
    }
    if(mode!=='play') { if(mode!=='dawn') tap(advance); return; }
    if(!zone) {
      if(campaign() && Math.abs(y-19)<16 && Math.abs(x-48)<45) { tap(camp); return; }
      if(!campaign() && Math.abs(y-H+33)<19) { tap(()=>gate(1+Math.floor(x*3/W))); return; }
    } else {
      const r=compassRadius();
      if(travel() && Math.hypot(x-W+r+7,y-hudTop()-13-r)<=r) { tap(faceNorth); return; }
      if(conversation() && Math.abs(x-W/2)<61 && Math.abs(y-hudTop()-35)<15) { tap(visit); return; }
      for(const b of buttons) if((b!==spell || mask) && b.down(x,y,id)) return;
      if(foes.length===2 && !foes[1].hidden) {
        let target=null,nearest=28;
        for(const a of foes) {
          const [sx,sy]=v.toScreen(a.x,a.scale,a.z), d=Math.hypot(x-sx,y-sy);
          if(d<nearest) { target=a; nearest=d; }
        }
        if(target) { tap(()=>{ if(foes.includes(target)) { focus(target); manual=4; } }); return; }
      }
    }
    if(!stick.down(x,y,id) && travel() && !orbit) orbit={id,x};
  }
  return {
    reset, update, draw, resize:layout, down, cancel,
    inspect() {
      return {mode,kind,zone,room,x:hero.x,z:hero.z,yaw,guardians:foes.length,hp:hero.hp,checkpoint:run.checkpoint.slice(),
        essence:run.essence,at:run.at?.slice(),path:travel() ? roadName() : lands[zone]};
    },
    pause() { release(); choir.stop(); music.pause(); if(campaign() && mode==='play') save(); },
    resume() { music.resume(); },
    move(x,y,pr,id=0) {
      if(pending?.id===id && Math.hypot(x-pending.x,y-pending.y)>K.tapSlop) {
        if(mode==='play' && !stick.down(pending.x,pending.y,id) && travel() && !orbit) orbit={id,x:pending.x};
        pending=null;
      }
      if(orbit?.id===id) {
        targetYaw-=(x-orbit.x)*K.look/W;
        orbit.x=x;
        return;
      }
      stick.move(x,y,pr,id);
    },
    up(x,y,id=0) {
      for(const control of controls) control.up(x,y,id);
      if(orbit?.id===id) orbit=null;
      if(pending?.id===id) {
        const p=pending; pending=null;
        if(Math.hypot(x-p.x,y-p.y)<=K.tapSlop) p.go();
      }
    },
    key(k,pressed) {
      if(pressed && !keys.held(k)) {
        if(mode==='menu') options[Number(k)-1]?.[2]();
        else if(mode!=='play') { if(mode!=='fallen' && mode!=='dawn') advance(); }
        else if(!zone && /^[123]$/.test(k)) gate(Number(k));
        else if(!zone && k==='4' && mask===7) enterRoad(4,0);
        else if(!zone && k==='5' && run.secrets===7 && !run.weaver) enterRoad(5,0);
        else if(!zone && campaign() && k==='e') camp();
        else if(travel() && k==='x') faceNorth();
        else if(k==='e') visit();
        else if(k==='Shift'||k==='k') dodge=.2;
        else if(k==='h'||k==='l') heal=.2;
        else if(k==='f') guardBuffer=.18;
        else if(k==='r') cast=.2;
        else if(k===' '||k==='j') attack=.2;
        else if(k==='q' && foes.length===2 && !foes[1].hidden) { focus(foes[0]===foe ? foes[1] : foes[0]); manual=4; }
      }
      keys.key(k,pressed);
    }
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id:'vesperfall', title:'Vesperfall', tag:'Next Gen · Action RPG',
  retro:true, era:'nextgen', pal:'grape', w:300,h:300,maxW:600,maxH:420,
  tick:60,goal:4,
  save:{version:3,migrate(data,from) {
    if(from===2) return data;  // Local grave offsets and shrine IDs still match.
    const bells=(data.bells||0)&7;
    const zone=bells===7 ? 4 : clamp(data.lord|0,0,3);
    return {legacy:{bells,zone}};
  }},
  hint:'Walk through an arch, follow the gold road to a bell or explore the blue paths to hidden vaults.',
  creator:'Rob',make,
};

const lands = ['Vesper Abbey', 'Rustwood', 'Rime Spires', 'The Crucible', 'Sunless Abbey', 'Spectral Abyss'];
const lords = ['The Cantor', 'Alder, the Red Hart', 'Ysra of the Rime', 'Orren, Ashbound', 'The Bell King', 'The Pale Weaver'];
const verses = [
  'Ring three bells to wake the king.',
  'My roots drink the fallen.',
  'Even echoes freeze here.',
  'I forged that blade!',
  'Who dares end my night?',
  'The valley remembers morning.',
  'The bells still know your name.',
  'I wove your voice into those bells.',
  'Seek a shard on the side path.',
  'The cave holds a singing shard.',
  'Three shards reveal the Weaver.',
  'Curse broken. Our voices are free.',
  'Run, little thorn!',
  'Which face is mine?',
  'The stone beneath you melts!',
  'Rise, my silent choir!',
  'Your last thread snaps!',
  'Even the sun shall kneel!',
];

function makeChoir() {
  const { sounds, tone, noise, say, prepare, stopTalking } = gs.sound;
  /** @type {import('../gamescroll.js').SayOptions[]} */
  const cast = [
    { voice: { kind: 'woman', like: 'morwenna' }, fx: 'warm' },
    { voice: { kind: 'man', like: 'bramwell' }, size: 1.16, breaths: .8 },
    { voice: { kind: 'woman', like: 'snow' }, fx: 'bright', breaths: 0 },
    { voice: { kind: 'man', like: 'azgorath' }, mood: 'angry', fx: 'warm' },
    { voice: { kind: 'man', like: 'mortlake' }, size: 1.18, effort: .8 },
  ];
  cast.push({ ...cast[0], mood: 'happy' }, { ...cast[0], mood: 'sad' },
    { voice: { kind: 'woman', like: 'fairy' }, fx: 'bright', size: 1.08, breaths: 0 });
  for (let i=0; i<3; i++) cast.push({ voice: { kind: 'man', like: 'aldric' }, fx: 'warm' });
  cast.push({ ...cast[0], mood: 'happy' });
  for (const i of [1,2,3,4,7,4]) cast.push({ ...cast[i], mood: 'angry', effort: .9 });

  // The hum hangs below the strike note. The two close upper partials beat as the bronze fades.
  function bell(f, at = 0) {
    tone(f / 2, { wave: 'sine', len: 3.2, vol: .065, attack: .04, at });
    tone(f, { wave: 'sine', len: 2.6, vol: .085, at });
    tone(f * 1.19, { wave: 'sine', len: 1.7, vol: .034, at });
    tone(f * 2, { wave: 'sine', len: 1.5, vol: .03, at });
    tone(f * 2 + 3, { wave: 'sine', len: 1.2, vol: .024, at });
    noise(.08, { from: 3800, to: 240, vol: .07, at });
  }
  function sound(event, combo = 0) {
    switch (event) {
      case 'step':
        sounds.step(combo === 2 ? 1.45 : combo === 3 ? .72 : .96);
        break;
      case 'parry':
        sounds.clang(1.28);
        tone(880, { wave: 'sine', len: .48, vol: .065, at: .016 });
        tone(1320, { wave: 'sine', len: .31, vol: .044, at: .042 });
        break;
      case 'charge':
        tone(110, { wave: 'triangle', len: .59, attack: .26, vol: .085, slide: 184 });
        noise(.55, { from: 190, to: 1550, attack: .34, vol: .065, filter: 'bandpass' });
        break;
      case 'break':
        sounds.crack(.77);
        sounds.thud(.63);
        noise(.35, { from: 3200, to: 460, at: .043, vol: .12 });
        tone(302, { wave: 'triangle', len: .28, vol: .075, slide: -220 });
        break;
      case 'cast':
        noise(.42, { from: 640, to: 3900, vol: .084, attack: .068, filter: 'bandpass' });
        tone(587, { wave: 'sine', len: .64, vol: .06, slide: 293 });
        tone(1174, { wave: 'sine', len: .43, vol: .04, at: .105 });
        break;
      case 'slash':
        sounds.slash(combo === 2 ? .64 : .84 + combo * .24);
        noise(.18, { from: 1600, to: 160, attack: .034, vol: .15, filter: 'bandpass' });
        break;
      case 'hit':
        sounds.clang(combo === 2 ? .56 : .78 + combo * .09);
        sounds.thud(1.7);
        break;
      case 'hurt':
        sounds.crack(.69);
        tone(150, { wave: 'triangle', vol: .16, len: .4, slide: -107 });
        break;
      case 'roll':
        sounds.whoosh(.75);
        noise(.21, { from: 1250, to: 240, vol: .095, at: .16 });
        break;
      case 'perfect':
        sounds.clang(1.48);
        tone(1175, { wave: 'sine', vol: .043, len: .86, slide: 24, at: .04 });
        break;
      case 'heal':
        noise(.56, { from: 300, to: 4600, vol: .075, attack: .18 });
        ['A4', 'D5', 'F#5', 'A5'].forEach((f, i) => tone(f, { wave: 'sine', vol: .055, len: .58, at: i * .065 }));
        break;
      case 'wind':
        tone(124, { wave: 'triangle', vol: .11, slide: 114, attack: .11, len: .42 });
        noise(.43, { from: 420, to: 3900, vol: .1, attack: .17, filter: 'bandpass' });
        break;
      case 'slam':
        sounds.crack(.52);
        tone(112, { wave: 'sine', vol: .2, len: .6, slide: -78 });
        noise(.62, { from: 1300, to: 90, vol: .19, hold: .045 });
        break;
      case 'gate':
        noise(.8, { from: 190, to: 3400, vol: .1, attack: .28 });
        bell(440, .26);
        break;
      case 'death': bell(147); break;
      case 'seal': bell(294); break;
      case 'win': bell(294); bell(440, .33); bell(587, .66); break;
    }
  }
  return {
    sound, stop: stopTalking,
    prepare: i => prepare(verses[i], cast[i]),
    speak: i => say(verses[i], cast[i]),
  };
}

// A suit of articulated plates. Bake overlapping inlays by joint, then swap
// only the blade and the colours on the player's existing buffers at a shrine.
function makeKnight(v, kind, shapes) {
  const boss = (kind > 0 && kind < 5) || kind === 8;
  const house = kind >= 8 ? kind - 3 : kind > 4 ? kind - 4 : kind;
  const hero = kind === 0, cantor = kind === 9;
  const [steel, trim, cloth, fire] = [
    ['#dedfef', '#ffc76a', '#cf173a', '#fff2bc'],
    ['#46382b', '#fcaa46', '#812323', '#ff961b'],
    ['#4c7293', '#bdf7ff', '#183353', '#67eeff'],
    ['#302435', '#ff5c24', '#540e23', '#ff3c0e'],
    ['#362a4f', '#ffcb70', '#58185e', '#ff89ec'],
    ['#d5edf4', '#c796ff', '#281a44', '#53ffc2'],
    ['#535b5b', '#d5a158', '#137278', '#ffe299'],
  ][house];
  const black = '#191929', mail = '#373447', pi = Math.PI;
  const metal = pbr('#ffffff', { rough: .32, metal: .54, vertexColors: true });
  const eye = pbr(fire, { glow: 3 });
  const root = new THREE.Group();
  v.scene.add(root);
  function joint(parent, x, y, z) {
    const j = new THREE.Group();
    j.position.set(x, y, z); parent.add(j);
    return j;
  }
  const hips = joint(root, 0, .84, 0);
  const dyes = hero ? [
    [steel, trim, cloth, fire],
    ['#4283b6', '#e8fcff', '#17378d', '#56ffff'],
    ['#542845', '#ff8833', '#440a17', '#ff4724'],
  ].map(set => set.map(col => new THREE.Color(col))) : null;
  const panels = [];
  function remember(attribute) {
    if (!hero) return;
    const slots = new Int8Array(attribute.count);
    const c = new THREE.Color();
    for (let i = 0; i < attribute.count; i++) {
      c.fromBufferAttribute(attribute, i);
      slots[i] = dyes[0].findIndex(d => Math.abs(c.r-d.r)+Math.abs(c.g-d.g)+Math.abs(c.b-d.b) < .0001);
    }
    panels.push({ attribute, slots });
  }
  let parts = new THREE.Group();
  function plate(g, col, x, y, z, w, h, d, turn = 0, pitch = 0) {
    if (!g.attributes.color) {
      const c = new THREE.Color(col), a = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    const m = new THREE.Mesh(g, metal);
    m.position.set(x, y, z); m.scale.set(w, h, d); m.rotation.set(pitch, 0, turn);
    parts.add(m);
  }
  // Reuse each painted piece while building the cast. merge() copies the
  // attributes, so changing the hero's armour cannot recolour another rig.
  function band(col, x, y, z, w, h, d, taper = 1, turn = 0, pitch = 0) {
    const key=taper+col;
    if (!shapes.has(key)) shapes.set(key,new THREE.CylinderGeometry(taper, 1, 1, 10));
    plate(shapes.get(key), col, x, y, z, w, h, d, turn, pitch);
  }
  function gem(col, x, y, z, w, h, d, turn = 0, pitch = 0) {
    if (!shapes.has(col)) {
      const g=new THREE.OctahedronGeometry(1);
      // Flat facets have distinct normals. Index once to skip welding every gem.
      g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i));
      shapes.set(col,g);
    }
    plate(shapes.get(col), col, x, y, z, w, h, d, turn, pitch);
  }
  function bake(parent, x, y, z) {
    const m = new THREE.Mesh(gs.props.merge(parts).geometry, metal);
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
    remember(m.geometry.attributes.color);
    parent.add(m); parts = new THREE.Group();
    return m;
  }

  // Tassets, cuirass, mantle and raised gorget.
  band(cloth, 0, -.02, 0, .27, .32, .19, .67);
  band(trim, 0, -.16, 0, .27, .025, .19);
  band(black, 0, .22, 0, .17, .38, .13, 1.25);
  for (let i = 0; i < 3; i++) band(steel, 0, .2 + .072*i, 0, .185 + .016*i, .073, .148 + .01*i, .94);
  band(mail, 0, .125, 0, .204, .082, .162);
  gem(trim, 0, .126, .16, .074, .074, .027);
  band(steel, 0, .418, 0, .205, .206, .16, 1.32);
  band(trim, 0, .514, 0, .274, .027, .215);
  band(cloth, 0, .571, -.025, .31, .11, .221, .72);
  band(trim, 0, .63, 0, .184, .038, .165, 1.12);
  gem(trim, 0, .443, .19, .102, .166, .046);
  gem(fire, 0, .45, .227, .045, .086, .021);
  for (const s of [-1, 1]) {
    gem(trim, s*.123, .444, .17, .035, .165, .032, -s*1.05);
    gem(steel, s*.21, -.003, .054, .092, .18, .117, s*.22);
  }

  for (const s of [-1, 1]) {
    // Embossed ribs, fan-shaped collar and greave trim catch the key light.
    for (let j = 0; j < 3; j++) {
      gem(j ? steel : trim, s*(.071+j*.035), .365+j*.032, .159, .017, .086, .027, -.84*s);
      gem(trim, s*(.149+j*.047), .535, .14-j*.041, .023, .03, .027);
    }
    gem(trim, s*.238, -.024, .129, .012, .129, .012, s*.22);
  }
  if (cantor) {
    band(cloth, 0, -.359, 0, .384, .85, .273, .55);
    band(trim, 0, -.779, 0, .393, .035, .279);
    band(cloth, 0, .80, -.066, .233, .419, .249, .68);
    gem(cloth, 0, .981, -.074, .172, .23, .174);
  }
  // Each order has its own helm silhouette.
  band(black, 0, .757, 0, .147, .253, .153);
  band(steel, 0, .702, .026, .121, .143, .135, 1.26);
  band(steel, 0, .851, 0, .174, .122, .184, .72);
  band(trim, 0, .79, 0, .18, .025, .188);
  gem(trim, 0, .75, .18, .033, .14, .034);
  gem(steel, 0, .878, 0, .183, .103, .185);
  for (const s of [-1,1]) {
    gem(steel, s*.122, .713, .116, .052, .118, .042, -.21*s);
    gem(trim, s*.076, .801, .168, .077, .019, .024, .22*s);
    if (hero) {
      gem(trim, s*.173, .86, -.033, .034, .161, .061, -.28*s, -.383);
      gem(steel, s*.188, .829, -.09, .029, .151, .05, -.20*s, -.76);
    }
  }
  if (kind === 0) {
    band(trim, 0, .976, -.014, .054, .103, .062, .65);
    gem(cloth, 0, 1.061, -.126, .077, .226, .105, 0, -1.18);
    gem(cloth, 0, .955, -.301, .064, .208, .075, 0, .5);
  } else if (kind === 1) {
    for (const s of [-1, 1]) {
      band(trim, s*.297, .949, 0, .054, .46, .05, .64, -s*.86);
      band(trim, s*.489, 1.206, 0, .04, .32, .031, 0, -s*.19);
      band(trim, s*.32, 1.153, 0, .036, .363, .036, 0, s*.12);
      band(trim, s*.566, 1.207, 0, .027, .266, .03, 0, -s*.85);
    }
  } else if (kind === 3) {
    for (const s of [-1, 1]) {
      band(mail, s*.298, .821, 0, .113, .325, .116, .71, -s*1.28);
      band(trim, s*.46, .982, 0, .083, .313, .079, 0, -s*.17);
    }
  } else if (kind === 8) {
    for (const s of [-1,1]) {
      gem(steel, s*.164, .901, .008, .081, .348, .089, -.26*s);
      gem(fire, s*.29, .781, -.162, .037, .432, .048, -.5*s);
      gem(steel, s*.095, .742, .176, .083, .19, .04, -.143*s);
    }
    for (let i=-1; i<=1; i++) gem(fire, i*.051, .852, .181, .018, .056, .021);
  } else if (boss) {
    for (let i = -2; i <= 2; i++) {
      gem(trim, i*.112, 1.017, .01, .069, .34 - .06*Math.abs(i), .085, -.26*i);
    }
    if (kind === 4) {
      for (const r of [.583, .653]) plate(new THREE.TorusGeometry(r, .019, 5, 40), trim, 0, .786, -.337, 1, 1, 1);
      for (let i = -4; i <= 4; i++) {
        const a = i*pi/8;
        gem(trim, Math.sin(a)*.666, .786 + Math.cos(a)*.666, -.337, .038, i % 2 ? .117 : .213, .028, -a);
      }
      band(trim, 0, .66, 0, .224, .202, .2, .632);
    }
  } else {
    gem(trim, 0, .912, .093, .073, .178, .072);
  }
  const body = bake(hips, 0, 0, 0);
  for (const s of [-1,1]) gem(fire, s*.075, .766, .17, .063, .021, .03, s*.14);
  gem(fire, 0, .45, .246, .032, .076, .021);
  const visor = bake(body, 0, 0, 0);
  visor.material = eye; visor.castShadow = false;

  const legs = [], calves = [], arms = [];
  for (const s of [-1, 1]) {
    band(mail, 0, -.19, 0, .084, .411, .088, 1.19);
    band(steel, 0, -.235, 0, .096, .142, .106, 1.07);
    gem(trim, 0, -.356, .068, .093, .11, .072);
    const thigh = bake(hips, s*.119, 0, 0);
    legs.push(thigh);
    band(steel, 0, -.191, 0, .069, .33, .078, 1.36);
    band(trim, 0, -.069, 0, .096, .032, .101);
    gem(trim, 0, -.188, .088, .018, .138, .016);
    band(mail, 0, -.35, .045, .095, .139, .164, .84);
    band(steel, 0, -.358, .132, .094, .087, .103, .76);
    calves.push(bake(thigh, 0, -.414, 0));
    band(black, 0, -.234, 0, .075, .502, .082, 1.22);
    const size = boss ? .215 : .158;
    band(steel, 0, 0, 0, size, .164, size, .51);
    band(trim, 0, -.079, 0, size, .028, size);
    gem(steel, 0, -.143, 0, size*.89, .143, size*.91);
    if (boss) {
      for (let i = 0; i < 3; i++) gem(i === 1 ? trim : steel, s*(.056 + i*.048), .099 - i*.048, 0, .089, .233, .083, -s*(.279 + .402*i));
    }
    for (let j = 0; j < 3; j++) {
      gem(j ? steel : trim, s*(size*.61), -.123-j*.048, 0, .086-j*.009, .095, .129-j*.008, -.237*s);
      gem(trim, s*.059, -.322-j*.048, .051, .022, .039, .042, -.36*s);
    }
    band(steel, 0, -.385, 0, .082, .22, .086, 1.21);
    band(trim, 0, -.469, 0, .086, .039, .09);
    band(mail, 0, -.551, 0, .083, .136, .088);
    arms.push(bake(body, s*(boss ? .331 : .287), .494, 0));
  }

  // A shield moves independently of the arm so its face stays upright.
  let shield;
  if (hero) {
    band(trim, 0, 0, 0, .291, .043, .365, 1, 0, pi/2);
    band(steel, 0, 0, .018, .268, .056, .337, 1, 0, pi/2);
    gem(cloth, 0, 0, .054, .217, .311, .058);
    for (let i = 0; i < 8; i++) {
      const a = i*pi/4;
      gem(trim, .102*Math.sin(a), .129*Math.cos(a), .092, .027, .128, .019, -a);
    }
    gem(fire, 0, 0, .097, .064, .093, .042);
    shield = bake(arms[1], .08, -.491, .04);
  }
  const hand = joint(arms[0], 0, -.554, 0);
  const bladeTip = joint(hand, 0, 1.364, 0);
  const blades = [];
  for (let n = 0; n < (hero ? 3 : 1); n++) {
    band(black, 0, 0, 0, .036, .409, .036);
    gem(trim, 0, -.196, 0, .063, .089, .068);
    if (cantor) {
      band(mail, 0, .156, 0, .032, 1.71, .03);
      plate(new THREE.TorusGeometry(.127, .016, 4, 16), trim, 0, 1.021, 0, 1, 1, 1);
      gem(fire, 0, 1.02, 0, .053, .097, .053);
    } else {
      for (const s of [-1, 1]) gem(trim, s*.111, .145, 0, .041, .159, .048, s*1.192);
      gem(trim, 0, .171, 0, .098, .111, .057);
      if (kind === 3) {
        band(black, 0, .587, 0, .051, 1.03, .048);
        for (let i = 0; i < 3; i++) {
          band(i === 1 ? trim : steel, 0, 1.03, (i-1)*.208, .197, .201, .197, 1, 0, pi/2);
          gem(fire, .2, 1.03, (i-1)*.208, .066, .076, .048);
        }
      } else if (n === 2) {
        // Sabre. The polished edge follows a shallow rising curve.
        for (let i=0; i<5; i++) {
          gem('#d4fcff', i*i*.009, .31+.202*i, 0, .073-i*.005, .192, .032, -.086*i);
          gem(trim, i*i*.009-.032, .31+.202*i, 0, .02, .167, .03, -.086*i);
        }
        plate(new THREE.TorusGeometry(.15,.017,4,14), trim, .036, .008, 0, 1, 1, 1);
      } else {
        const edge = hero ? '#faffff' : fire;
        gem(edge, 0, .758, 0, .082, .618, .042);
        gem(trim, 0, .389, 0, .066, .283, .055);
        gem(steel, 0, .667, 0, .039, .562, .047);
        if (kind === 1 || kind === 2 || kind === 8 || n === 1) {
          for (const s of [-1,1]) gem(edge, 0, .849, s*.094, .043, .367, .072, 0, s*.38);
        }
        if (n === 1) {
          gem(steel, 0, .832, 0, .151, .702, .097);
          for (const s of [-1,1]) gem(trim, s*.096, .82, 0, .067, .577, .054, s*.056);
          for (let j=0; j<4; j++) gem(fire, 0, .459+j*.162, .073, .039, .08, .043);
        }
      }
    }
    blades.push(bake(hand,0,0,0));
  }

  // The second form grows out of the creature's back and crest.
  let mantle;
  if (boss) {
    for (const s of [-1,1]) {
      if (kind === 1) {
        for (let j=0; j<6; j++) {
          gem(j%2 ? '#a23b1a' : trim, s*(.123+.049*j), .8-.077*j, .133,
            .119, .318, .102, s*(1.21-.081*j));
        }
        band(trim, s*.547, 1.081, -.043, .056, .68, .061, .42, -s*1.06);
        for (let j=0; j<3; j++)
          band('#f8cb8a', s*(.509+.143*j), 1.262+.067*j, -.043, .052, .364, .045, 0, -s*.32);
        gem('#64412d', 0, .713, .201, .145, .144, .268, 0, -.2);
        gem(mail, 0, .657, .393, .098, .069, .075);
        gem(trim, s*.053, .578, .326, .028, .091, .032);
      } else if (kind === 2) {
        for (let j=0; j<7; j++) {
          const a=.38+j*.31;
          gem(j%2 ? trim : fire, s*(.26+.37*Math.sin(a)), .52+.37*Math.cos(a),
            -.293, .071, .526-j*.038, .063, -s*a);
        }
      } else if (kind === 3) {
        for (let j=0; j<5; j++) {
          gem('#180f1a', s*(.21+.092*j), .622-.067*j, -.071, .152, .352, .165, -s*.63);
          gem('#ff7b10', s*(.21+.092*j), .698-.067*j, .031, .051, .348, .09, -s*.63);
          gem(fire, s*.116, .284+j*.067, .202, .032, .117, .021, s*(j%2 ? .63 : -.63));
        }
      } else if (kind === 4) {
        for (let j=0; j<8; j++) {
          const a=.7+j*.261;
          gem(j%2 ? trim : '#80235e', s*(.31+.323*Math.sin(a)), .47+.45*Math.cos(a),
            -.37, .075, .621-.023*j, .083, -s*a);
        }
        gem('#281433', s*.069, .45, .255, .073, .18, .043, -.31*s);
      } else {
        // Threadlike jointed limbs in a fan behind the Weaver.
        for (let j=0; j<4; j++) {
          const y=.955-j*.303;
          const x=.91+.14*Math.sin(j);
          gem(steel, s*x*.5, (y+.44)*.5, -.28, .054, Math.hypot(x,y-.44)*.56, .042,
            -s*Math.atan2(x,y-.44));
          gem(fire, s*x, y, -.28, .081, .076, .075);
          gem(trim, s*(x+.056), y-.214, -.28, .044, .263, .042, s*.263);
        }
      }
    }
    mantle=bake(body,0,0,0);
  }
  // Pleats share a short chain of animated rows. Their normals and embroidery
  // stay in local space, so a moving mantle only uploads its position buffer.
  const rows = hero || boss ? 14 : 8, cols = 12;
  const cape = new THREE.PlaneGeometry(1, 1, cols, rows);
  const attr = cape.attributes.position, yarn = new Float32Array(attr.count*3);
  const dye = new THREE.Color(cloth), thread = new THREE.Color(trim);
  const folds = new Float32Array(cols+1);
  for (let i=0; i<=cols; i++) folds[i] = .038*Math.cos((i-6)*1.57);
  for (let j=0; j<=rows; j++) for (let i=0; i<=cols; i++) {
    const x = Math.abs(i-6), y = j*14/rows;
    const edge = x===5 || j===rows-1;
    const crest = x + Math.abs(y-5)===3 || (x===0 && y>=4 && y<12) || (x===1 && y===10);
    (edge || crest ? thread : dye).toArray(yarn, (j*(cols+1)+i)*3);
  }
  cape.setAttribute('color', new THREE.BufferAttribute(yarn, 3));
  remember(cape.attributes.color);
  attr.setUsage(THREE.DynamicDrawUsage);
  const cloak = new THREE.Mesh(cape, pbr('#ffffff', { rough: .8, side: THREE.DoubleSide, vertexColors: true }));
  cloak.frustumCulled = false;
  body.add(cloak);
  let worn=-1, drawn=-1;
  function pose(t, run, swing, combo, roll, hurt, wind, death, guard=0, phase=0, weapon=0, armour=0) {
    if (hero && worn !== armour) {
      worn=armour;
      const palette=dyes[worn] || dyes[0];
      for (const {attribute, slots} of panels) {
        for (let i=0; i<slots.length; i++) if (slots[i]>=0) palette[slots[i]].toArray(attribute.array, i*3);
        attribute.needsUpdate=true;
      }
      eye.emissive.copy(palette[3]);
      eye.color.copy(palette[3]);
    }
    if (hero && drawn !== weapon) {
      drawn=weapon;
      for (let i=0; i<blades.length; i++) blades[i].visible=i===drawn;
      bladeTip.position.set(weapon===2 ? .2 : 0, weapon===1 ? 1.53 : weapon===2 ? 1.29 : 1.37, 0);
    }
    const step = Math.sin(13*t)*run, tuck = Math.sin(pi*roll);
    const attack = Math.min(1, swing*4.6, (1-swing)*3.1);
    const through = Math.min(1, Math.max(0, (swing-.218)/(combo === 2 ? .306 : .404)));
    const cut = (1 - Math.cos(pi*through))*.5;
    const raised = Math.max(wind, attack), slam = combo === 2;
    const across = slam ? 0 : (combo === 1 ? -1 : 1)*(cut*2-1)*raised;
    const fall = death*death, breath = Math.sin(3*t);
    const beast = kind===1 && phase>0;
    if (mantle) {
      mantle.visible=phase>0;
      mantle.rotation.y=.057*Math.sin(t*4);
      mantle.scale.setScalar((phase===2 ? 1.19 : 1)+.026*breath);
      const width = beast ? 1.38 : phase && kind===3 ? 1.26 : phase===2 ? 1.13 : 1;
      body.scale.set(width, beast ? 1.21 : phase===2 ? 1.12 : 1, width);
    }
    hips.position.y = .837 + .047*Math.abs(step) - .04*tuck - .078*raised - .65*fall - .071*guard;
    hips.rotation.x = roll*2*pi - fall*1.58;
    body.position.y = .012*breath - .035*hurt;
    body.rotation.set(.065 + .155*run + .38*tuck - .34*hurt + (slam ? (.71*cut-.26)*raised : .136*raised)
        + (beast ? .29-.22*raised : 0) + guard*.073,
      .155*step*(1-raised) + .67*across - guard*.134, .131*hurt);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, stride = s*step;
      legs[i].rotation.set(-.17 + .747*stride - tuck*1.23 + s*(.175 + .25*raised)-guard*.324, 0, s*.112);
      calves[i].rotation.x = .253 + Math.max(0, -stride)*.951 + tuck*1.36 + guard*.506;
    }
    arms[1].rotation.set(-.405 - .61*step*(1-guard) + raised*.781 - tuck*1.21 - 1.09*guard,
      -.48*guard, .231 + raised*.566);
    if (shield) {
      shield.rotation.set(.412+1.09*guard,1.17-.58*guard,-.231,'ZXY');
      shield.position.z=.06+.111*guard;
    }
    const ready = -.513 + .29*step - guard*.21;
    arms[0].rotation.set(ready*(1-raised) + raised*(slam ? -2.87 + 1.62*cut : -1.269) - .93*tuck,
      .748*across, -.236 + .236*raised, 'YXZ');
    hand.rotation.set(cantor ? .513 : 1.511 + raised*1.357 - .55*tuck, .56 + raised*.98, .429*(1-raised));
    if (cantor) arms[0].rotation.x=-.513;
    metal.emissive.setRGB(hurt*.94 + wind*.414, hurt*.19 + wind*.046, hurt*.071);
    eye.emissiveIntensity = 3 + 5*wind + guard*2 + phase*(1.4+.66*breath);
    const length = !hero && !boss && !cantor ? .703 : 1.087;
    const cloth = attr.array;
    let at = 0;
    for (let j=0; j<=rows; j++) {
      const f=j/rows, lift=f*f, wave=t*7-f*6;
      const billow = Math.sin(wave), curl = Math.cos(wave);
      const x = lift*(.085*billow - .226*across);
      const y = .598 - f*length + lift*(.257*run + .071*curl + .17*guard);
      const z = -.203 - f*(.257 + .477*run) + f*.071*billow;
      for (let i=0; i<=cols; i++) {
        const u=(i-6)/6;
        cloth[at++] = x+u*(.243+f*.167);
        cloth[at++] = y+lift*(.102*Math.abs(u)+.055*u*billow);
        cloth[at++] = z-folds[i]+u*f*.055*curl;
      }
    }
    attr.needsUpdate=true;
  }
  pose(0, 0, 0, 0, 0, 0, 0, 0);
  cape.computeVertexNormals();
  return { root, pose, bladeTip };
}

// A single inlaid stone dais survives in each realm. Radial paving, a worn
// compass rose and chisel marks share one height map and change tint at dusk.
function buildWorld(v,paths) {
  const T = THREE, tau = 2 * Math.PI, { sin, cos } = Math, rand = gs.math.rng(1524);
  const realms = [], gates = [];
  // Mist, sunlight, stone, inlay, horizon silhouettes, ambient fill.
  const palette = [
    ['#ffda94', '#ffe1ae', '#b2a38b', '#ffce65', '#595264', '#c1ceff'],
    ['#ffa277', '#ffcc9c', '#b58e77', '#ff4935', '#652937', '#b7c6fd'],
    ['#b5f0ff', '#c2ecff', '#91bdce', '#51eaff', '#1f3e67', '#bddaff'],
    ['#ee6032', '#ff9550', '#756067', '#ff8117', '#301e32', '#bbc0ff'],
    ['#955b9b', '#ffe5fc', '#74658d', '#e384ff', '#251835', '#b7acff'],
    ['#25465e', '#b6f6f2', '#466676', '#35ffcb', '#101627', '#b8bcff'],
  ];
  const vaultMist=new T.Color('#31304c');
  const light = sun('#fff4da', 3.5, 11, [-.75, 1, -.62]);
  v.scene.add(light, light.target);
  v.onTier(tier => light.setTier(tier));
  v.hemi.intensity = .9;
  v.hemi.groundColor.set('#74505b');
  v.scene.fog = new T.FogExp2(palette[0][0], .024);

  // Choose the material and light layout once at load. The engine can still
  // scale shadow maps, particles and vegetation without rebuilding shaders.
  const rich=gs.hd.HD.tier>=2;
  if(rich) light.softShadows(1.6);
  light.step = .8;
  const wind = new gs.outdoors.Wind({ x: 1.6, z: .5, gust: .55, gustSize: 9 });
  const air = rich ? v.air({ haze: .004, mist: .016, mistFall: .85, patchy: .82, cloudHeight: 40,
    cloudSize: 32, cloudShade: .26, macro: .67, wind }) : {colour:new T.Color()};
  const rain = new gs.sky.Weather(v, { kind: 'clear', area: 23, max: rich ? 420 : 160, flake: .052, lens: false });
  if(rich) v.beams = { light, density: .012, far: 24, glow: .34, strength: .47, steps: 14 };
  if(rich) v.film = { halation: .22, grain: .035, fringe: .03, streaks: .065, streakLength: .12 };
  v.bloom = .68;
  v.grade = { shadows: '#dfe5ff', highlights: '#fff7e8', contrast: 1.045, saturation: 1.06 };
  // Two permanent sconces. The light count stays fixed across every room.
  const lamps = (rich ? [-1, 1] : [1]).map(side => {
    const lamp = new T.PointLight('#ffb256', 6, 7, 2);
    lamp.position.set(side * 4, 1.5, -2.1);
    v.scene.add(lamp);
    return lamp;
  });

  const paving = surface(512, ({ col, h, r }) => {
    col.fillStyle = '#505055'; col.fillRect(0, 0, 512, 512);
    for (const c of [col, h, r]) c.translate(256, 256);
    for (let i = 0; i < 12; i++) {
      const n = Math.max(1, i * 4);
      for (let j = 0; j < n; j++) {
        const a = (j + .5 * (i % 2)) * tau / n, b = a + tau / n;
        const l = rand.int(146, 184);
        col.fillStyle = 'rgb(' + l + ',' + l + ',' + (l + 5) + ')';
        h.fillStyle = rand.pick(['#aaa', '#bbb', '#ccc']);
        r.fillStyle = rand.pick(['#777', '#aaa', '#ddd']);
        for (const c of [col, h, r]) {
          c.beginPath(); c.arc(0, 0, (i + 1) * 21.5, a, b);
          c.arc(0, 0, i * 21.5, b, a, true); c.closePath(); c.fill();
          c.strokeStyle = '#262330'; c.lineWidth = 1.15; c.stroke();
        }
      }
    }
    for (const c of [col, h]) {
      c.strokeStyle = c === h ? '#333' : '#ffe1a5';
      for (const radius of [38, 43, 121, 129, 210, 216, 231]) {
        c.beginPath(); c.arc(0, 0, radius, 0, tau); c.stroke();
      }
      for (let i = 0; i < 16; i++) {
        c.rotate(tau / 16);
        c.beginPath(); c.moveTo(0, 22); c.lineTo(12, 64);
        c.lineTo(0, i % 2 ? 121 : 89); c.lineTo(-12, 64); c.closePath(); c.stroke();
        c.beginPath(); c.moveTo(-26, 216); c.lineTo(0, 184); c.lineTo(26, 216); c.stroke();
      }
      c.translate(-256, -256);
      speckle(c, 512, 7000, '#110f18', 1.7, .28);
    }
    r.translate(-256, -256);
  }, { strength: 1.2 });
  const floor = new T.Mesh(new T.CircleGeometry(8.4, 96), pbr('#ffffff', { tex: paving, rough: .8, metal: .18 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; v.scene.add(floor);
  // A switchback cut through worn slabs. One set of three textures is shared
  // by all roads, with the colour, glints and direction changing on entry.
  const pavingTrail = surface(512, ({ col, h, r }) => {
    col.fillStyle = '#736969'; col.fillRect(0,0,512,512);
    for (let j = 0; j < 360; j++) {
      col.fillStyle = rand.pick(['#100d1428','#c2b8ae20','#583e3e1c']);
      col.beginPath(); col.arc(rand()*512,rand()*512,rand.range(4,32),0,tau); col.fill();
    }
    for (let i = -1; i < 29; i++) {
      const y = i*19, shift = 32*sin(i*.26);
      for (let j = -4; j <= 4; j++) {
        const x = 247+shift+j*22+(i%2)*10, edge = Math.abs(j);
        if (edge >= 3 && rand() < (edge===4 ? .84 : .3)) continue;
        const l = rand.int(131,180)-edge*7;
        col.fillStyle = 'rgb('+l+','+(l-4)+','+l+')';
        h.fillStyle = rand.pick(['#999','#bbb','#aaa']);
        r.fillStyle = rand.pick(['#adaead','#c5c6c5','#dedede']);
        for (const c of [col,h,r]) {
          c.beginPath(); c.moveTo(x+2,y+1); c.lineTo(x+20,y);
          c.lineTo(x+21,y+15); c.lineTo(x+17,y+18);
          c.lineTo(x,y+17); c.lineTo(x,y+4); c.closePath(); c.fill();
          c.strokeStyle = c===r ? '#fff' : '#403c46'; c.lineWidth = 1.25; c.stroke();
        }
        if (rand()<.28) for (const c of [col,h]) {
          c.beginPath(); c.moveTo(x+14,y+1); c.lineTo(x+10,y+9);
          c.lineTo(x+12,y+11); c.lineTo(x+6,y+18); c.lineWidth = .65; c.stroke();
        }
      }
    }
    for (const c of [col,h,r]) speckle(c,512,6000,'#2b1927',1.9,.42);
  }, { strength: 1.45 });
  // The same slabs continue all the way to the bell. Extend just the
  // earthen shoulders out to the mountains, without repeating the road.
  const ground = new T.PlaneGeometry(118,480,26,1);
  const roadUV = ground.attributes.uv;
  for(let i=0;i<roadUV.count;i++) {
    const col=i%27-13,sign=Math.sign(col);
    // Fold the outer four metres of earth back on themselves. The side
    // paths get the same texel density without another texture or draw.
    ground.attributes.position.setX(i,sign*(7+Math.abs(col)*4));
    roadUV.setXY(i,.5+sign*(Math.abs(col)%2 ? .44 : .28),roadUV.getY(i)*19.2);
  }
  const trail = new T.Mesh(ground,pbr('#ffffff',{tex:pavingTrail,rough:.84,metal:.09}));
  trail.position.z=lastZ/2; trail.rotation.x = -Math.PI/2; trail.receiveShadow = true; v.scene.add(trail);
  v.reflect(floor,trail);

  // A clump of eight blades on each instance. Their tips are bent by the
  // same gust field that slants the rain, with no CPU vertex updates.
  const clock = { value: 0 };
  const reedMap = surface(64, ({col}) => {
    const g = col.createLinearGradient(0,0,0,64);
    g.addColorStop(0,'#fff1bd'); g.addColorStop(.6,'#b0ae92'); g.addColorStop(1,'#3e3a30');
    col.fillStyle = g; col.fillRect(0,0,64,64);
  }).map;
  const reeds = pbr('#ffffff',{ map: reedMap, side: T.DoubleSide, rough: .92 });
  gs.outdoors.looks.leaves(reeds,{time:clock, wind, sway:.14, above:0, sun:light.dir, atlas:[64,64]});
  const grass = new T.BufferGeometry(), blades = [], texels = [];
  for (let i=0;i<8;i++) {
    const x=rand.range(-.2,.2), z=rand.range(-.17,.17), y=rand.range(.24,.58);
    blades.push(x-.055,0,z,x+.055,0,z,x*1.7,y,z*1.5);
    texels.push(0,0,1,0,.5,1);
  }
  grass.setAttribute('position',new T.Float32BufferAttribute(blades,3));
  grass.setAttribute('uv',new T.Float32BufferAttribute(texels,2)); grass.computeVertexNormals();
  const greens = new T.InstancedMesh(grass,reeds,rich ? 220 : 115), clump = new T.Object3D();
  for (let i=0;i<greens.count;i++) {
    const a=rand()*tau, radius=rand.range(7.25,10.9);
    const x=sin(a)*radius, z=cos(a)*radius;
    const size=rand.range(.54,1.65);
    clump.position.set(x,0,z); clump.rotation.y=a;
    clump.scale.set(size,size*(Math.hypot(x,z)<7.3 ? .38 : 1),size); clump.updateMatrix();
    greens.setMatrixAt(i,clump.matrix);
    greens.setColorAt(i,new T.Color(rand.pick(['#ffe194','#dba955','#a77e42','#a5ac58'])));
  }
  greens.receiveShadow=true; v.scene.add(greens);

  const box = new T.BoxGeometry(), rock = new T.DodecahedronGeometry(1), grove = new T.IcosahedronGeometry(1);
  const needle = new T.OctahedronGeometry(1), post = new T.CylinderGeometry(.8, 1, 1, 8);
  const wall = pbr('#ffffff', { rough: .84 }), metal = pbr('#ffffff', { rough: .3, metal: .7 });
  const fire = new T.MeshBasicMaterial({ color: new T.Color(3, 3, 3) });

  // A painted lancet window that lives inside each stone arch.
  const glass = surface(128, ({ col: c }) => {
    const g = c.createRadialGradient(64, 70, 4, 64, 70, 67);
    g.addColorStop(0, '#191321'); g.addColorStop(.8, '#656890'); g.addColorStop(1, '#fff');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    c.translate(64, 66); c.scale(1, .57);
    c.strokeStyle = '#fff'; c.lineWidth = 1.8;
    for (const radius of [32, 37]) { c.beginPath(); c.arc(0, 0, radius, 0, tau); c.stroke(); }
    for (let i = 0; i < 8; i++) {
      c.rotate(tau / 8); c.beginPath(); c.moveTo(-8, 0);
      c.lineTo(0, i % 2 ? 48 : 27); c.lineTo(8, 0); c.stroke();
    }
  }).map;
  const arch = new T.Shape();
  arch.moveTo(-1, 0); arch.lineTo(1, 0); arch.lineTo(1, 2.45);
  arch.lineTo(0, 3.5); arch.lineTo(-1, 2.45); arch.closePath();
  const door = new T.ShapeGeometry(arch), uv = door.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 1) / 2, uv.getY(i) / 3.5);

  // Instanced backdrops are layered with one landmark per trail segment.
  const stamp = new T.Object3D(), paint = new T.Color(), screens=[];
  function batch(add, screen=false) {
    const group = new T.Group(), batches = new Map();
    v.scene.add(group);
    // Each shape/material pair costs one draw, including all scattered debris.
    const place = (geo, mat, tint, x, y, z, w, height, d, roll = 0, yaw = 0) => {
      const key = geo.id + '-' + mat.id;
      if (!batches.has(key)) batches.set(key, { geo, mat, pieces: [] });
      batches.get(key).pieces.push([tint, x, y, z, w, height, d, roll, yaw]);
    };
    add(place, group);
    for (const { geo, mat, pieces } of batches.values()) {
      const mesh = new T.InstancedMesh(geo, mat, pieces.length);
      const obstacles=[];
      pieces.forEach(([tint, x, y, z, w, height, d, roll, yaw], i) => {
        stamp.position.set(x, y, z); stamp.scale.set(w, height, d);
        stamp.rotation.set(0, yaw, roll, 'YXZ'); stamp.updateMatrix();
        mesh.setMatrixAt(i, stamp.matrix); mesh.setColorAt(i, paint.set(tint));
        if(screen && geo!==grass) {
          const lean=Math.abs(sin(roll)), half=geo===box || geo===post ? height*.5 : height;
          const h=half+lean*w*(geo===box ? .5 : 1);
          const r=(geo===box ? .5*Math.hypot(w,d) : Math.max(w,d))+lean*half+.55;
          if(y+h>.65) obstacles.push({x,y,z,r,h,index:i*16+13,hidden:false});
        }
      });
      if(obstacles.length) {
        mesh.computeBoundingSphere();
        screens.push({group,buffer:mesh.instanceMatrix,obstacles});
      }
      mesh.castShadow = mat !== fire && geo !== needle && geo !== grass;
      mesh.receiveShadow = mat !== fire;
      group.add(mesh);
    }
    return group;
  }
  // The right thumb can swing the camera behind a pillar or into a tree.
  // Hide only the pieces that cut across the sight line. Keep one draw
  // per batch and upload the transforms only when something changes.
  function clearView(p) {
    const cam=v.cam.position, dx=cam.x-p.x, dz=cam.z-p.z;
    const inv=1/Math.max(.01,dx*dx+dz*dz);
    for(const {group,buffer,obstacles} of screens) {
      if(!group.visible) continue;
      const x=p.x-group.position.x,z=p.z-group.position.z;
      let dirty=false;
      for(const b of obstacles) {
        const x0=b.x-x,z0=b.z-z,u=clamp((x0*dx+z0*dz)*inv,0,1);
        const hide=b.y+b.h>u*cam.y-.55 && b.y-b.h<3.1+(cam.y-2.6)*u &&
          (x0-u*dx)**2+(z0-u*dz)**2<b.r*b.r;
        if(b.hidden===hide) continue;
        b.hidden=hide; buffer.array[b.index]=hide ? -60 : b.y; dirty=true;
      }
      if(dirty) buffer.needsUpdate=true;
    }
  }
  palette.forEach(([, , stone, gold, dusk], zone) => {
    realms.push(batch((place,group) => {
    const abbey = zone === 0 || zone === 4;
    const bronze = '#b38642', slate = '#464250';
    for (let i = 0; i < 72; i++) {
      const a = i * tau / 72, radius = rand.range(23, 39);
      const summit = rand.range(8, 22);
      place(needle, wall, dusk, radius * sin(a), -1, radius * cos(a), rand.range(4, 9), summit, 6, rand.range(-.4, .4));
      if (!zone || zone===4 || zone===5) place(box, wall, dusk, sin(a) * 8.35, -.25, cos(a) * 8.35, .72, .53, .65, 0, a);
      if (!zone || zone===4 || zone===5) place(box, fire, gold, sin(a) * 7.78, .015, cos(a) * 7.78, .48, .02, .045, 0, a);
    }
    for (let i = 0; i < 250; i++) {
      const a = rand() * tau, radius = 8.2 - Math.pow(rand(), 2) * 7;
      const s = rand.range(.025, .13);
      const color = zone === 1 ? rand.pick(['#ef4726', '#a21629', '#ffac39']) : rand.pick([stone, gold, dusk]);
      place(needle, wall, color, sin(a) * radius, .018, cos(a) * radius, s, s * .22, s * .6, .15, a * 6);
    }
    for (let i = 0; i < 55; i++) {
      const a = rand() * tau, r = rand.range(10.8, 17);
      const x = sin(a) * r, z = cos(a) * r;
      if ((z > 0 && Math.abs(x) < 11.8) || (z<0 && Math.abs(x)<3.4)) continue;
      // Rustwood has hundreds of distant crowns. Use the same lighter
      // shape for their stones so they still share one draw and shadow pass.
      place(zone===1 ? grove : rock, wall, dusk, x, -.7, z, 2.6, rand.range(1, 2.8), 2, a);
      if (zone === 1) {
        const h = rand.range(4, 10), lean = rand.range(-.27, .27);
        place(post, wall, '#431c29', x, h / 2, z, .32, h, .38, lean);
        for (const side of [-1, 1]) {
          place(post, wall, '#56202a', x + side - h * lean * .27, h * .7, z, .14, 3, .15, -side * .85);
          for (let j = 0; j < 3; j++)
            place(grove, wall, rand.pick(['#871333', '#d52929', '#f35c1d']), x + side * j, h - j * .48, z, 2.2, 1.4, 2.4, lean);
        }
      } else if (zone===5) {
        const h = rand.range(3,12);
        place(needle,metal,'#416e88',x,h*.5,z,1.15,h*.55,1.15,-x*.035);
        place(needle,fire,gold,x,h*.5,z+.66,.07,h*.42,.07,-x*.035);
      } else if (!abbey) {
        const cold = zone === 2, h = rand.range(2, 10);
        const lean = cold ? rand.range(-.48, .48) : .09;
        place(cold ? needle : post, cold ? metal : wall, cold ? rand.pick(['#a6edff', '#4a9ecf', '#d2f8ff']) : '#322135',
          x, 0, z, 1, cold ? h : h * 1.45, 1, lean);
        place(needle, fire, gold, x + .5, 0, z + .8, .13, h * .5, .16, lean);
      }
    }
    if (zone===5) {
      // Broken concentric astrolabe beyond the edge of the drowned temple.
      for (let i=0;i<72;i++) {
        const a=i*tau/72;
        if (i%16===0 || i%17===2) continue;
        place(box,metal,'#b18448',sin(a)*5,4+cos(a)*5,-12,.45,.39,.5,-a);
        place(box,fire,gold,sin(a)*4.6,4+cos(a)*4.6,-12,.29,i%6===0 ? .68 : .07,.08,-a);
        place(needle,fire,gold,sin(a)*2.5,4+cos(a)*2.5,-12,.1,.23,.1,-a);
      }
      place(rock,fire,gold,0,4,-12,1,1,1);
      place(box,wall,dusk,0,-.25,0,50,.1,50);
    }
    if (zone === 3) place(box, fire, '#ff4509', 0, -.5, 0, 70, .1, 70);
    if (abbey) {
      // Ruined cloister, broken buttresses and a suspended bronze bell.
      for (const side of [-1, 1]) {
        for (let i = 0; i < 9; i++) {
          const x = side * (2.65 + (i % 5) * 3.5), z = i < 5 ? -12 : -19;
          const h = !i ? 8 : rand.range(3, 12);
          place(post, wall, dusk, x, h * .5, z, .73, h, .73);
          for (const y of [.5, h - .9, h]) place(box, wall, slate, x, y, z, 1.66, .36, 1.7);
          place(needle, metal, bronze, x, h + .3, z, .55, 3, .55);
          if (i % 3 !== 1) place(box, wall, slate, x + side * 1.4, h - 1, z, .6, 5, .9, -side * .78);
          if (i % 2) place(box, wall, zone ? '#4c135c' : '#942a2e', x, h - 2.5, z + .85, .87, 3.1, .1);
        }
      }
      if (zone === 0) {
        place(post,wall,slate,0,-1.32,0,10.1,2.48,10.1);
        place(box,wall,dusk,0,-2.7,0,95,.2,95);
        place(box, wall, slate, 0, 7.8, -12, 6.4, .6, 1);
        place(post, metal, bronze, 0, 6.6, -12, .32, 2, .32);
        place(rock, metal, bronze, 0, 5.8, -12, 1.25, 1.13, 1.25);
        place(post, metal, bronze, 0, 5.2, -12, 1.35, 1.44, 1.35);
        place(post, metal, bronze, 0, 4.46, -12, 1.64, .46, 1.64);
        place(post, fire, gold, 0, 4.65, -12, 1.41, .08, 1.41);
        place(rock, fire, gold, 0, 4.12, -12, .29, .38, .29);
        for (let i = 0; i < 3; i++) {
          const x = 4 * (i - 1), color = palette[i + 1][3];
          const pane = new T.Mesh(door, new T.MeshBasicMaterial({ map: glass, color }));
          pane.position.set(x, 0, -3); group.add(pane); gates.push(pane);
          for (const side of [-1, 1]) {
            const u = x + side * 1.13;
            place(post, wall, slate, u, 1.25, -3, .21, 2.5, .22);
            place(needle, metal, bronze, u, 2.66, -3, .22, .7, .22);
            for (const y of [.18, .44, 2.32, 2.52]) place(box, metal, bronze, u, y, -3, .5, .16, .47);
            place(box, wall, slate, x + side * .55, 3.07, -3, .28, 1.72, .46, side * .77);
            place(box, metal, bronze, x + side * .55, 3.07, -2.76, .055, 1.72, .05, side * .77);
            place(box, metal, bronze, u, 1.38, -2.79, .052, 1.87, .045);
          }
          place(needle, metal, bronze, x, 3.67, -3, .28, .58, .28);
          place(needle, fire, color, x, 3.67, -2.77, .12, .25, .12);
          place(box, wall, slate, x, .06, -2.85, 2.72, .12, .95);
          place(box, fire, color, x, .13, -2.46, 1.97, .02, .042);
        }
      } else {
        const dark = new T.Mesh(new T.CircleGeometry(3.3, 64), new T.MeshBasicMaterial({ color: '#12091b', fog: false }));
        dark.position.set(0, 6, -14); group.add(dark);
        const halo = new T.Mesh(new T.RingGeometry(3.27, 3.49, 64), new T.MeshBasicMaterial({ color: new T.Color(5, 1.8, 4), fog: false }));
        halo.position.copy(dark.position); group.add(halo);
      }
    }
  }));
  });

  // Reuse the roadside architecture in each realm. The skyline changes
  // from lanterns to mileposts, a burial yard, aqueduct, ruins and keep.
  const landmarks = Array.from({length: 7}, (_,id) => batch(place => {
    const stone = '#565063', rim = '#a48865', iron = '#262132', flame = '#ffb943';
    for (const side of [-1,1]) {
      const lamp = (x,z,y) => {
        place(post,wall,iron,x,y/2,z,.12,y,.12);
        for(const high of [y,y+.7]) place(box,wall,rim,x,high,z,.55,.13,.55);
        place(box,fire,flame,x,y+.35,z,.29,.64,.29);
        place(needle,wall,iron,x,y+.84,z,.42,.24,.42);
      };
      if(id) lamp(side*5.3,-6.5,1.55);
      if (id===0) {
        for(let j=0;j<9;j++) {
          const z=-8-j*.67;
          place(needle,fire,'#6bedef',side*(2.7+rand()*4),0,z,.22,rand.range(1,3.5),.22,side*.25);
          place(rock,wall,stone,side*4.6,0,z,1.2,rand.range(.6,2.3),1.3);
        }
      } else if(id===1) {
        for(let j=0;j<4;j++) lamp(side*2.85,-8-j*1.3,2.3-j*.14);
      } else if(id===2) {
        for(let j=0;j<4;j++) {
          const z=-8-j*1.32;
          for(const x of [2.9,3.6]) {
            place(post,wall,'#883736',side*x,2.8,z,.23,5.8,.23);
            place(box,wall,rim,side*x,.4,z,.7,.8,.7);
          }
          place(box,wall,iron,0,5.7,z,9.7,.42,.93);
          place(box,wall,rim,0,4.9,z,7.8,.2,.4);
          place(box,wall,iron,side*5.5,5.96,z,1.6,.4,.92,side*.4);
          place(needle,fire,flame,side*1.8,4.2,z,.17,.59,.17);
        }
      } else if(id===3) {
        for(let j=0;j<40;j++) {
          const x=side*rand.range(3.2,10.5), z=rand.range(-12.2,-8.3), y=rand.range(.5,2.3);
          place(box,wall,stone,x,y/2,z,.84,y,.32,rand.range(-.18,.18));
          place(needle,wall,stone,x,y,z,.59,.6,.26);
          place(box,fire,'#70dcff',x,y*.8,z+.18,.05,y*.3,.04);
        }
      } else if(id===4) {
        for(let j=0;j<4;j++) {
          const x=side*(3+j*6);
          place(box,wall,stone,x,3,-10,1.25,8,2);
          for (let n=0;n<8;n++) {
            const a=(n+.5)*Math.PI/8;
            place(box,wall,n%2 ? stone : '#75697a',x-side*3+cos(a)*3,3+sin(a)*3,-10,1.42,.9,2.1,a-Math.PI/2);
          }
        }
        place(box,wall,rim,0,6.8,-10,55,.75,2.6);
      } else if(id===5) {
        for(let j=0;j<12;j++) {
          const x=side*rand.range(3,10), z=rand.range(-13,-9), y=rand.range(2,7);
          place(post,wall,stone,x,y/2,z,.56,y,.56,side*.2);
          place(box,wall,rim,x-side*y*.1,y,z,1.5,.45,1.5,side*.2);
        }
        place(box,wall,stone,side*2.2,5,-8.9,.6,6,.82,side*.63);
      } else {
        for(let j=0;j<3;j++) {
          const x=side*(4.6+4*j), z=-10-j, y=8-j;
          place(post,wall,stone,x,y/2,z,1.72,y,1.72);
          for(const h of [y-1,y]) place(post,wall,rim,x,h,z,1.8,.3,1.8);
          place(needle,wall,iron,x,y+1.1,z,2.4,4.2,2.4);
          for(let n=1;n<5;n++) place(box,fire,flame,x,n*1.4,z+1.74,.23,.82,.11);
        }
        for(let j=0;j<6;j++) place(needle,metal,rim,side*(j+.5)*.43,5.2,-10,.13,.72,.15);
        place(box,wall,stone,side*2,6.4,-10,4,1.5,.8);
      }
    }
  },true));

  // Bake the country on either side of the lane once. Only the nearby
  // district(s) are drawn. Tall scenery never occupies the walkable fork.
  const hills=[null], woods=[null], links=[];
  for(let i=1;i<=3;i++) {
    const [, ,stone,glint,dusk]=palette[i];
    hills.push(batch(place=>{
      for(let j=0;j<64;j++) {
        const a=j*tau/64,r=rand.range(39,56);
        place(needle,wall,dusk,sin(a)*r,-1,cos(a)*r,rand.range(6,12),rand.range(13,36),9,rand.range(-.45,.45));
      }
    }));
    woods.push([]);
    for(let s=0;s<3;s++) {
      const z0=centreZ(s*6+1), hand=side(s);
      woods[i].push(batch(place=>{
        for(let j=0;j<100;j++) {
          const sign=j%2 ? 1 : -1, ahead=rand.range(-12,108);
          const vault=sign===hand && ahead>10 && ahead<49;
          const garden=sign!==hand && ahead>53 && ahead<107;
          const edge=vault ? 28 : garden ? gardenWidths[s]+7 : 9.4;
          const x=sign*(edge+rand()**2*12), z=z0-ahead;
          const h=rand.range(3.7,11), lean=rand.range(-.32,.32);
          place(rock,wall,dusk,x,-.5,z,2.1,rand.range(.7,2.5),1.6,lean);
          if(i===1) {
            place(post,wall,'#44202a',x,h*.5,z,.36,h,.43,lean);
            for(let j=0;j<3;j++) place(grove,wall,rand.pick(['#8a1730','#c53328','#ef6d25','#f3ab42']),
              x-h*lean*.5+rand.range(-1.5,1.5),h-.51*j,z,rand.range(1.1,2.8),1.8,2.15,lean);
          } else if(i===2) {
            place(needle,metal,rand.pick(['#8fdff1','#267cae','#bae8ef']),x,0,z,1.36,h,1.33,lean);
            place(needle,wall,'#47749e',x-.92,.3,z+.78,1.2,h*.45,1.2,lean-.44);
          } else {
            place(post,wall,'#3d293b',x,0,z,1.35,h,1.3,lean);
            place(needle,fire,glint,x+.32,0,z+1.16,.08,h*.54,.1,lean);
            place(rock,wall,'#251d32',x,.26,z,2.3,1.4,1.8,lean);
          }
        }
        for(let j=0;j<(rich ? 470 : 235);j++) {
          const sign=j%2 ? -1 : 1, ahead=rand.range(-10,110);
          const x=sign*rand.range(3.25,9.5),z=z0-ahead, size=rand.range(.45,1.65);
          if(sign===hand && (Math.abs(ahead-spacing)<2.55 || Math.abs(ahead-spacing*2)<2.55)) continue;
          if(sign!==hand && (Math.abs(ahead-62)<3.3 || Math.abs(ahead-98)<3.3)) continue;
          if(i===1) place(grass,reeds,rand.pick(['#eebb67','#bd8338','#9c9b48','#f6cf83']),
            x,0,z,size,size*(Math.abs(x)<7.3 ? .36 : 1),size,0,rand()*tau);
          else place(needle,wall,rand.pick([stone,dusk,glint]),x,0,z,.13*size,.097*size,.18*size,.15,rand()*tau);
        }
      },true));
    }
  }
  // Gold inlays trace the main road. Blue stepping stones make a loop:
  // east (west in the middle district), through a vault, then back north.
  for(let s=0;s<3;s++) {
    const hand=side(s), x=hand*spur,z=centreZ(19+s);
    links.push(batch(place=>{
      const slate='#51465a',brass='#af8053',ice='#60cff1';
      const tile=(u,w,size=.83)=>{
        place(box,wall,rand.pick(['#62667f','#76869a','#696984']),u,-.054,w,size,.14,size,0,rand.range(-.08,.08));
      };
      for(let j=0;j<6;j++) {
        const at=centreZ(s*6+j+1);
        for(let k=-9;k<=9;k+=2) {
          for(const dir of [-1,1]) place(box,fire,'#dda550',dir*1.72,.022,at+k,.069,.02,.42,0,.1*dir);
        }
        for(let n=0;n<12;n++) {
          const a=tau*n/12;
          place(box,metal,brass,sin(a)*1.28,.016,at+cos(a)*1.28,.55,.025,.073,0,a);
        }
      }
      for(const row of [z,z-spacing]) {
        for(let j=0;j<=(row===z ? 26 : 18);j++) {
          const u=hand*j;
          for(let k=-1;k<=1;k++) if(j>1 && (j<17 || j>19)) tile(u,row+k*.94);
          place(box,fire,ice,u,.034,row,.14,.029,.14,0,Math.PI*.25);
        }
      }
      for(let j=-1;j<=spacing+1;j++) {
        for(let k=-1;k<=1;k++) tile(x+k,z-j,.89);
        if(j>0 && j<spacing) place(box,fire,ice,x,.034,z-j,.14,.029,.14,0,Math.PI*.25);
      }
      for(const dir of [-1,1]) {
        for(const row of [z,z-spacing]) {
          const u=hand*7.1;
          place(post,wall,slate,u,.62,row+dir*2.72,.26,1.26,.26);
          place(box,metal,brass,u,1.14,row+dir*2.72,.6,.1,.6);
          place(needle,fire,ice,u,1.66,row+dir*2.72,.17,.43,.17);
        }
        for(let j=0;j<14;j++) {
          const u=x+dir*rand.range(4.6,8.4),w=z-rand.range(7,16.5);
          place(rock,wall,slate,u,.1,w,1.35,rand.range(1,3),1.35);
          place(needle,metal,'#69a7b6',u,1,w,1,rand.range(2,6),1,.38*dir);
        }
        // Two doorposts frame the optional passage into the next realm.
        const exit=hand*(spur+7.75);
        place(post,wall,slate,exit,1.83,z+dir*2.65,.46,3.66,.46);
        place(needle,fire,ice,exit,3.9,z+dir*2.65,.29,.8,.29);
      }
      const shrine=z-2*spacing-1;
      // Stamp the mossy stones from the same curves used by movement
      // and the compass. They share the main road's draw calls.
      for(const path of paths) if(path.area===s && (path.dx || path.dz)) {
        const n=Math.ceil(Math.hypot(path.dx,path.dz)/1.16), angle=Math.atan2(path.dx,path.dz);
        for(let k=0;k<n;k++) {
          const u=path.x+path.dx*k/n,w=path.z+path.dz*k/n;
          if(Math.abs(u)<2) continue;
          place(box,wall,rand.pick(['#658078','#708677','#6c807c']),u,-.058,w,rand.range(1.2,1.83),.149,.94,0,angle+rand.range(-.15,.15));
          if(k%2===0) place(box,fire,jade,u,.037,w,.13,.027,.27,0,angle);
        }
      }
      const gx=gardenX(s),gz=centreZ(s*6+5);
      for(let j=0;j<24;j++) {
        const a=j*tau/24,u=gx+sin(a)*5.6,w=gz+cos(a)*5.6;
        if(Math.abs(sin(a))<.46 || (cos(a)>0 && sin(a)*hand>.4 && sin(a)*hand<.96)) continue;
        const h=1.3+sin(a*4)*.6;
        place(rock,wall,'#425356',u,.05,w,1.1,.87,1.2);
        place(post,wall,slate,u,h*.52,w,.26,h,.29);
        place(needle,fire,jade,u,h+.2,w,.105,.37,.105);
      }
      for(let j=0;j<18;j++) {
        const a=j*tau/18;
        place(box,metal,brass,gx+sin(a)*2.15,.023,gz+1+cos(a)*2.15,.72,.042,.15,0,a);
        place(box,fire,jade,gx+sin(a)*1.92,.036,gz+1+cos(a)*1.92,.09,.04,.09,0,a);
      }
      for(const sign of [-1,1]) {
        const u=-hand*8.3;
        place(rock,wall,slate,u,0,gz+sign*3,2,1.6,3);
        place(rock,wall,slate,u,.7,gz,2.3,2.1,2.3);
      }
      for(let j=0;j<4;j++) place(post,wall,j%2 ? brass : slate,2.9,.12+j*.18,shrine,.95-j*.135,.24,.95-j*.135);
      for(let j=0;j<5;j++) {
        const a=tau*j/5;
        place(needle,fire,'#7affb3',2.9+sin(a)*.4,.78,shrine+cos(a)*.4,.08,.35,.08);
      }
      if(s!==1) {
        const w=s===0 ? threshold : lastZ-threshold;
        for(const dir of [-1,1]) {
          const u=dir*2.87;
          place(post,wall,slate,u,2,w,.45,4,.45);
          place(needle,metal,brass,u,4.1,w,.63,1.2,.63);
          place(needle,fire,gold,u,4.55,w,.15,.75,.15);
        }
        place(box,fire,gold,0,.03,w,4.9,.025,.135);
      }
    },true));
  }
  const sideGates=[-1,1].map(dir=>batch(place=>{
    const tint=dir>0 ? '#ffe588' : '#84eaff';
    for(const k of [-1,1]) {
      place(post,wall,'#44324f',dir*6.1,1.2,2.55+k*1.55,.22,2.4,.22);
      place(needle,fire,tint,dir*6.1,2.55,2.55+k*1.55,.19,.67,.19);
    }
    place(box,fire,tint,dir*5.9,.04,2.55,.12,.05,2.95);
    place(needle,fire,tint,dir*6.05,1.25,2.55,.22,.56,.22);
  }));


  const colours = palette.map(row => row.map(hex => new T.Color(hex)));
  const dark = new T.Color('#15203d'), moon = new T.Color('#8aafff'), rainSky = new T.Color('#70829a');
  const amber = new T.Color('#ff9d4e'), emberLight = new T.Color('#ffa951');
  let active=-1, segment=-1, last=0;
  return (zone, mask, t, room, day, weather, p, king, abyss) => {
    const road=room>0, index=zone;
    const [mist,tint,stone,glow,,fill]=colours[index];
    sideGates[0].visible=!zone && abyss; sideGates[1].visible=!zone && king;
    if(active!==index || segment!==room) {
      active=index; segment=room;
      for(let i=0;i<realms.length;i++) realms[i].visible=!road && i===index;
      for(let i=1;i<=3;i++) {
        hills[i].visible=road && i===zone;
        for(const group of woods[i]) group.visible=false;
      }
      for(const group of landmarks) group.visible=false;
      for(const group of links) group.visible=false;
      floor.visible=!road; trail.visible=road;
      greens.visible=!road && (zone===1 || zone===0);
      floor.material.color.copy(stone);
      trail.material.color.copy(stone).multiplyScalar(1.28);
      v.scene.fog.density=road ? .044 : .024;
      for(let i=0;i<lamps.length;i++) {
        const lamp=lamps[i], sign=i ? 1 : -1;
        lamp.position.set(sign*(road ? 5.3 : zone ? 4.7 : 4),road ? 1.95 : 1.4,road ? centreZ(nearest(p.z))-6.25 : zone ? -.75 : -2.28);
        lamp.color.copy(road ? emberLight : zone ? glow : colours[i ? 3 : 1][3]);
      }
      v.shadowsDirty();
    }
    const vault=road && (room>18 || room%6===2 || room%6===3) ? clamp((Math.abs(p.x)-5)/12,0,1) : 0;
    if(road) {
      hills[zone].position.set(p.x*.78,0,p.z*.98);
      for(let s=0;s<3;s++) {
        const dz=p.z-centreZ(1+s*6);
        links[s].visible=woods[zone][s].visible=dz>=-163 && dz<=65;
      }
      // Reuse each landmark once per district, moving it beyond the fog.
      for(let i=0;i<landmarks.length;i++) {
        const landmark=landmarks[i], first=centreZ(i||19);
        const s=clamp(Math.round((first-10-p.z)/(spacing*6)),0,2);
        const z=first-s*spacing*6, d=p.z-z;
        landmark.visible=Math.abs(d+10)<55;
        if(landmark.visible) landmark.position.set(i ? 0 : side(s)*spur,0,z);
      }
      clearView(p);
    }

    const dt = Math.min(.1,Math.max(0,t-last)); last=t; clock.value=t;
    const outside = index<4, night=outside ? .5-.5*cos(tau*day) : .2;
    const dusk=outside ? 1-Math.abs(cos(tau*day)) : 0;
    const cloud = outside && zone!==3 ? weather : 0;
    const wet = zone===2 ? 0 : cloud;
    wind.x=1.1+weather*2.35+sin(t*.67)*.6;
    wind.update(dt);
    rain.set(cloud<.08 ? 'clear' : zone===2 ? 'snow' : 'rain',cloud*.82).update(dt);
    floor.material.roughness=(zone===2 ? .39 : .81)-wet*.33;
    trail.material.roughness=(zone===2 ? .79 : .94)-wet*.19;
    air.wet=wet*.56;
    air.mist=.009+.023*vault+cloud*.014+night*.01;
    air.haze=.003+cloud*.006;
    air.clouds=outside ? .21+cloud*.62 : 0;
    air.colour.copy(mist).lerp(vaultMist,vault).lerp(rainSky,cloud*.57).lerp(dark,night*.96);
    v.scene.background.copy(air.colour); v.scene.fog.color.copy(air.colour);
    v.hemi.color.copy(fill).lerp(moon,night*.57);
    v.hemi.intensity=1.01-night*.18;
    light.color.copy(tint).lerp(amber,dusk*.6).lerp(moon,night);
    light.intensity=3.55-1.85*vault-night*1.12-cloud*.95;
    const arc=Math.round(day*360)/360*tau;
    light.aim(-.76+sin(arc)*.75,1.12-(1-Math.abs(cos(arc)))*.6,-.62).follow(road ? p.x : 0,0,road ? p.z : 0);
    for(let i=0;i<lamps.length;i++) lamps[i].intensity=(road ? 14 : 9)*(1+night*.65+.09*sin(t*9+i)+.08*cos(17*t+i));
    if (!zone) for(let i=0;i<3;i++)
      gates[i].material.color.copy(colours[i+1][3]).multiplyScalar(mask & (1 << i) ? .04 : 3.4+.7*sin(2.5*t+i));
  };
}
