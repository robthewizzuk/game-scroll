// Vesperfall • Three bells, one eclipse
import gs from '../gamescroll.js';
const { HDView, Particles, pbr, sun, surface, speckle, THREE } = gs.hd;
const { Stick, Button, Keys } = gs.controls;
const { clamp, rnd } = gs.util;
const gold = '#ffe4a1', frost = '#9cecff';
const gifts = ['', '+25 vitality', 'Faster stamina', '+4 blade power'];
const bit = i => 1 << (i - 1);
const count = m => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);

function make(api) {
  const K = gs.tweak('Feel', {
    pace: [5.4, 3, 8, 'running speed'],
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
  const scenery = buildWorld(v);
  const figures = Array.from({ length: 8 }, (_, i) => makeKnight(v, i));
  const sparks = new Particles(v, { max: 260, additive: true });
  const choir = makeChoir(), { sound } = choir;
  const juice = new gs.juice.Juice(), keys = new Keys();
  const stick = new Stick({ floating: true, r: 31, color: gold });
  const blade = new Button({ r: 26 }), evade = new Button({ r: 21 }), flask = new Button({ r: 17 });
  const controls = [blade, evade, flask, stick];
  const warn = ring(.96, 1, '#ff522b'), danger = ring(0, 1, '#fb351c');
  const cuts = [ring(.82, 1, '#fff6be', 3.1), ring(.83, 1, '#ff7340', 3.1)];
  function ring(inner, outer, color, arc = Math.PI * 2) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 60, 1, -Math.PI/2 - arc/2, arc),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.rotation.order = 'YXZ'; mesh.rotation.x = -Math.PI / 2; v.scene.add(mesh);
    return mesh;
  }
  let W = 300, H = 300, t, zone, mask, hero, foe, boss, mode, elapsed, duration, line;
  let stamina, fatigue, tonics, dodge, attack, heal, chain, chainTime, riposte, drinking;
  let skill, turn, recovery, title, ttl, gate, firstFrame;
  const paths = [[], ['rush','sweep','rush','quake'], ['frost','sweep','frost','rush'],
    ['quake','rush','quake','sweep'], ['rush','frost','quake','sweep','rush','quake']];
  function layout(w,h) {
    W = w; H = h; stick.place(49,H-49,[0,0,W*.55,H]);
    blade.place(W-39,H-49); evade.place(W-95,H-37); flask.place(W-79,H-92);
  }
  function release() { keys.clear(); for (const control of controls) control.release(); dodge = attack = heal = 0; }
  function actor(kind, body, z, hp, scale) {
    const rig = figures[kind];
    rig.root.visible = true; rig.root.scale.setScalar(scale);
    body.place(0,1,z).setVel(0,0,0);
    return { rig, body, x:0, z, px:0, pz:z, hp, max:hp, scale, yaw:kind ? 0 : Math.PI,
      run:0, swing:0, span:1, combo:0, roll:0, hurt:0, wind:0, death:0 };
  }
  const playerBody = world.capsule(null,.42,1.75,{ noSpin:true });
  const enemyBody = world.capsule(null,.64,2,{ noSpin:true, density:1.8 });
  function announce(text, seconds=1.3) { title = text; ttl = seconds; }
  function stage(name, length=0, verse=-1) {
    mode = name; duration = length; elapsed = 0; line = verse;
    if (line >= 0 && !firstFrame) choir.speak(line);
    if (mode !== 'play') release();
    v.cut();
  }
  function enter(i, lord=false) {
    zone=i; boss=lord; gate=0; skill=null; turn=0; recovery=.4; ttl=0;
    stamina=100; fatigue=chainTime=riposte=drinking=0; chain=0; tonics=2;
    release(); sparks.clear();
    for (const f of figures) f.root.visible=false;
    hero=actor(0,playerBody,4,mask&1 ? 125 : 100,1);
    enemyBody.place(0,1,-30); foe=null;
    if (i) {
      foe=actor(lord ? i : i+4,enemyBody,-3,lord ? (i===4 ? 570 : 255+count(mask)*35) : 84,
        lord ? (i===4 ? 1.62 : 1.4) : 1.05);
      if (lord) stage('intro',2.65,i);
      else { stage('play'); announce(lands[i],1.7); if (!firstFrame) choir.prepare(i); }
    } else stage('play');
  }
  function reset() {
    const saved=api.load(null);
    mask=(saved?.bells || 0)&7; const savedBoss=clamp(saved?.lord|0,0,3);
    t=0; firstFrame=true; juice.clear(); layout(W,H);
    enter(mask===7 ? 4 : savedBoss, !!savedBoss || mask===7);
    if (!zone && !mask) stage('intro',2.9,0);
  }
  function burst(x,y,z,col,n=20,power=5) {
    for(let i=0;i<n;i++) sparks.emit({x,y,z,vx:rnd(-power,power),vy:rnd(0,power*1.4),vz:rnd(-power,power),
      size:rnd(.045,.13), col, drag:2, grav:11, floor:.035, life:rnd(.24,.78)});
  }
  const fire=[3,1.3,.25], blue=[.35,2.1,3];
  function endFight(won) {
    skill=null; hero.swing=foe.swing=0; foe.wind=0;
    hero.run=foe.run=hero.hurt=foe.hurt=hero.roll=0;
    sync(hero); sync(foe);
    if (!won) { sound('death'); stage('fallen',2.8,6); return; }
    burst(foe.x,1,foe.z,fire,64,7);
    if (!boss) {
      api.save({ bells:mask, lord:zone }); sound('seal'); stage('summon',1.15);
    } else if (zone<4) {
      mask|=bit(zone); api.score(count(mask)); api.save({ bells:mask, lord:0 });
      sound('seal'); stage('reward',2.5);
      if (mask===7) choir.prepare(4);
    } else {
      api.score(4); api.clearSave(); sound('win'); stage('dawn',4,5);
    }
  }
  function advance() {
    choir.stop();
    if (mode==='intro') {
      stage('play'); if(zone===4) choir.prepare(5);
    } else if (mode==='summon') enter(zone,true);
    else if (mode==='reward') enter(mask===7 ? 4 : 0,mask===7);
    else if (mode==='dawn') api.over();
    else if (mode==='fallen') api.over();
  }
  function move(a,x,z,dt) {
    const vel=a.body.vel, k=1-Math.exp(-dt*22);
    a.body.setVel(vel.x+(x-vel.x)*k,0,vel.z+(z-vel.z)*k);
    a.run+=(Math.min(1,Math.hypot(x,z)/4)-a.run)*k;
  }
  function sync(a) {
    const p=a.body.pos, k=Math.min(1,7.5/(Math.hypot(p.x,p.z)||1));
    a.px=a.x; a.pz=a.z; a.x=p.x*k; a.z=zone ? p.z*k : Math.max(-2,p.z*k);
    if (a.x!==p.x || a.z!==p.z) a.body.place(a.x,1,a.z);
  }
  function strike() {
    const heavy=hero.combo===2, counter=riposte>0;
    const damage=(heavy ? 33 : 19)+(mask&4 ? 4 : 0)+(counter ? 42 : 0);
    foe.hp=Math.max(0,foe.hp-damage); foe.hurt=1; riposte=0;
    const push=counter ? 12 : heavy ? 7 : 3;
    foe.body.push(push*Math.sin(hero.yaw),0,push*Math.cos(hero.yaw));
    burst(foe.x,foe.scale,foe.z,counter ? blue : fire,heavy ? 28 : 13);
    const [x,y]=v.toScreen(foe.x,foe.scale*1.9,foe.z);
    juice.pop(x,y,String(damage),{size:heavy||counter ? 16 : 11,color:counter ? frost : gold,life:.48,rise:21});
    juice.shake(heavy ? 2 : .7).freeze(heavy ? .058 : .028); sound('hit',hero.combo); gs.device.haptic(heavy ? 'medium' : 'light');
    if (!foe.hp) endFight(true);
    else if (!boss && heavy) { skill=null; foe.wind=0; recovery=.45; }
    else if (boss && foe.hp<=foe.max/2 && foe.hp+damage>foe.max/2) {
      announce('Fury awakened'); burst(foe.x,.5,foe.z,fire,38);
    }
  }
  function player(dt,d,angle) {
    const k=keys.axis(), x=stick.active ? stick.x : k.x, z=stick.active ? stick.y : k.y;
    const mag=Math.hypot(x,z), moving=mag>.08, dir=moving ? Math.atan2(x,z) : hero.yaw;
    if(blade.pressed()) attack=.2;
    if(evade.pressed()) dodge=.2;
    if(flask.pressed()) heal=.2;
    fatigue-=dt; chainTime-=dt; riposte-=dt; hero.hurt=Math.max(0,hero.hurt-dt*5);
    if(fatigue<=0) stamina=Math.min(100,stamina+dt*(K.regain+(mask&2 ? 15 : 0)));
    if(drinking>0) {
      drinking-=dt;
      if(drinking<=0) {
        hero.hp=Math.min(hero.max,hero.hp+60); sound('heal'); burst(hero.x,.4,hero.z,[.6,3,1],32);
      }
    }
    if(!hero.roll && drinking<=0 && dodge>0 && stamina>=20 && (!hero.swing || hero.swing>.42)) {
      hero.roll=.001; hero.swing=0; hero.yaw=moving ? dir : angle+Math.PI;
      stamina-=20; fatigue=.32; dodge=0; sound('roll');
    }
    if(hero.roll) {
      const speed=K.roll*(1.2-.55*hero.roll);
      move(hero,Math.sin(hero.yaw)*speed,Math.cos(hero.yaw)*speed,dt);
      hero.roll+=dt/.42;
      if(hero.roll>=1) hero.roll=0;
    } else {
      // Taps can spend the last stamina. Holding Slash keeps a roll in reserve.
      if(!hero.swing && drinking<=0) {
        if(heal>0 && tonics && hero.hp<hero.max) { tonics--; drinking=.5; heal=0; }
        else if(stamina>=14 && (attack>0 || (stamina>=34 &&
          (blade.isDown || keys.held(' ') || keys.held('j'))))) {
          hero.combo=chainTime>0 ? (chain+1)%3 : 0; chain=hero.combo; chainTime=.75;
          hero.swing=.001; hero.span=K.slash*(chain===2 ? 1.37 : 1);
          attack=0; stamina-=14; fatigue=.31; sound('slash',chain);
        }
      }
      const lock=foe && (hero.swing || d<4);
      hero.yaw+=gs.math.angleDiff(hero.yaw,lock ? angle : dir)*Math.min(1,dt*(lock ? 34 : 20));
      let speed=K.pace*Math.min(1,mag)*(hero.swing ? .42 : drinking>0 ? .25 : 1), lunge=0;
      if(hero.swing) {
        if(foe && hero.swing<.46 && d>1.5) lunge=riposte>0 ? 15 : 8;
        const prev=hero.swing; hero.swing+=dt/hero.span;
        if(prev<.42 && hero.swing>=.42 && foe && d<K.reach+foe.scale*.3) strike();
        if(hero.swing>=1) hero.swing=0;
      }
      move(hero,Math.sin(dir)*speed+Math.sin(angle)*lunge,Math.cos(dir)*speed+Math.cos(angle)*lunge,dt);
    }
    attack-=dt; dodge-=dt; heal-=dt;
  }
  // A warning fixes the impact point. A rush carries its caster there,
  // frost follows the target only until the circle appears.
  function enemy(dt,d,angle) {
    const fury=boss && foe.hp<=foe.max*.5;
    foe.hurt=Math.max(0,foe.hurt-dt*6);
    if(foe.swing) { foe.swing+=dt/.49; if(foe.swing>=1) foe.swing=0; }
    let speed=0;
    if(!skill) {
      recovery-=dt;
      foe.yaw+=gs.math.angleDiff(foe.yaw,angle)*Math.min(1,dt*12);
      const next=boss ? paths[zone][turn%paths[zone].length] : 'sweep';
      const radius=next==='quake' ? 4.2 : next==='frost' ? 2.1 : next==='rush' ? 2.25 : boss ? 3.15 : 2.35;
      const ranged=next==='rush'||next==='frost';
      if(recovery<=0 && d<(ranged ? 8 : radius-.35)) {
        const span=(next==='quake' ? 1.04 : next==='sweep' ? .71 : .84)*K.warning*(fury ? .76 : 1);
        skill={next,radius,x:ranged ? hero.x : foe.x,z:ranged ? hero.z : foe.z,age:0,span};
        turn++; sound('wind'); foe.combo=next==='sweep' ? turn%2 : 2;
      } else if(recovery<.22 && d>1.48) speed=fury ? 4.4 : 3.2;
    } else {
      const s=skill;
      s.age+=dt;
      const u=s.age/s.span;
      foe.wind=Math.min(1,u*1.5);
      if(s.next==='rush' && u>.62) {
        foe.yaw=Math.atan2(s.x-foe.x,s.z-foe.z);
        speed=Math.min(23,Math.hypot(s.x-foe.x,s.z-foe.z)/Math.max(.05,s.span-s.age));
      }
      if(s.age>s.span-.2) {
        foe.wind=1; foe.swing=.42-(s.span-s.age)/.49;
      }
      if(u>=1) {
        const dist=Math.hypot(hero.x-s.x,hero.z-s.z);
        burst(s.x,.1,s.z,s.next==='frost' ? blue : fire,34,7); sound('slam');
        if(hero.roll && hero.roll*.42<K.grace && dist<s.radius+1.75) {
          riposte=1.5; stamina=Math.min(100,stamina+40); announce('Perfect dodge  ·  Strike!',1);
          sound('perfect'); juice.freeze(.067).flash(frost,.16,.15);
        } else if(dist<s.radius) {
          hero.hp=Math.max(0,hero.hp-Math.round((boss ? zone===4 ? 39 : 32 : 18)*K.damage));
          hero.hurt=1; drinking=0; hero.swing=0;
          hero.body.push(-12*Math.sin(angle),0,-12*Math.cos(angle));
          juice.shake(4).freeze(.065).flash('#f32124',.34,.24); sound('hurt'); gs.device.haptic('heavy');
          if(!hero.hp) endFight(false);
        }
        recovery=boss ? fury ? .54 : .8 : 1;
        skill=null; speed=0; foe.wind=0;
      }
    }
    move(foe,Math.sin(foe.yaw)*speed,Math.cos(foe.yaw)*speed,dt);
  }
  function update(dt) {
    juice.update(dt); if(juice.frozen) return;
    if(firstFrame) {
      firstFrame=false; api.score(count(mask));
      if(line>=0) choir.speak(line);
    }
    t+=dt; elapsed+=dt; ttl-=dt; sparks.update(dt);
    sparks.emit({x:rnd(-8,8),y:zone===2 ? 6 : 0,z:rnd(-7,7),vy:zone===2 ? -2 : rnd(.5,2.2),
      vx:.38,life:3,size:rnd(.022,.065),col:zone===2 ? blue : zone===4 ? [2,.5,3] : fire});
    if(mode!=='play') {
      if(mode==='dawn' && elapsed>=1.25 && elapsed-dt<1.25) {
        juice.flash('#fff2bb',.96,.9);
        burst(hero.x,1,hero.z,fire,85,8);
        v.cut();
      }
      if(mode==='fallen') hero.death=Math.min(1,elapsed);
      else if(mode!=='intro') foe.death=Math.min(1,elapsed);
      if(elapsed>=duration || gate) { gate=0; advance(); }
      return;
    }
    const dx=foe ? foe.x-hero.x : 0, dz=foe ? foe.z-hero.z : -1;
    const d=Math.hypot(dx,dz), angle=Math.atan2(dx,dz);
    player(dt,d,angle);
    if(mode!=='play') return;
    if(foe) enemy(dt,d,angle+Math.PI);
    else {
      for(let i=1;i<=3;i++) if(!(mask&bit(i)) && (gate===i || Math.hypot(hero.x-(i-2)*4,hero.z+3)<1.75)) {
        sound('gate'); enter(i); return;
      }
      gate=0;
    }
    world.step(dt); sync(hero); if(foe) sync(foe);
  }
  function pose(a,index,alpha) {
    const p=a.rig.root.position;
    p.set(a.px+(a.x-a.px)*alpha,0,a.pz+(a.z-a.pz)*alpha);
    a.rig.root.rotation.y=a.yaw;
    a.rig.pose(t,a.run,a.swing,a.combo,a.roll,a.hurt,a.wind,a.death);
    const arc=cuts[index], u=(a.swing-.19)/.51;
    arc.visible=u>0 && u<1;
    if(arc.visible) {
      arc.position.set(p.x,a.scale*.95,p.z); arc.scale.setScalar(a.scale*1.97);
      arc.rotation.set(-Math.PI/2,a.yaw+(a.combo===1 ? -1 : 1)*(u-.5)*1.75,a.combo===2 ? 0 : .15);
      arc.material.opacity=.8*Math.sin(Math.PI*u);
      if(!index) arc.material.color.set(riposte>0 ? frost : gold);
    }
    return p;
  }
  function draw(c,alpha=1) {
    const dawn=mode==='dawn' && elapsed>=1.25;
    scenery(dawn ? 0 : zone,mask,t);
    if(foe) foe.rig.root.visible=!dawn;
    const p=pose(hero,0,alpha), q=foe ? pose(foe,1,alpha) : null;
    if(!q) cuts[1].visible=false;
    warn.visible=danger.visible=!!skill;
    if(skill) {
      const {x,z,age,span,radius}=skill;
      for(const r of [warn,danger]) {
        r.position.set(x,r===warn ? .065 : .05,z);
        r.scale.setScalar(radius*(r===warn ? 1 : age/span));
        r.material.color.set(skill.next==='frost' ? '#258aff' : '#ff3014');
        r.material.opacity=r===warn ? 1 : .18+.38*age/span;
      }
    }
    const u=duration ? elapsed/duration : 0;
    const portrait=Math.max(1,H/W);
    if(mode==='intro' && q) {
      const shot=gs.cutscene.along([{x:-2.8,y:1,z:2.7},{x:-.8,y:1.55,z:2},{x:1.4,y:2.2,z:3}],u);
      v.cam.position.set(shot.x,shot.y,shot.z); v.cam.lookAt(0,1.65,-3);
    } else if(!zone) {
      const intro=mode==='intro' ? 1-u : 0;
      v.cam.position.set(p.x*.54,3.1+intro*2,Math.max(8,10.7*portrait+p.z*.32)+intro*2);
      v.cam.lookAt(p.x*.47,1,0);
    } else if(dawn) {
      v.cam.position.set(0,3.4+u*2,13+portrait*2);
      v.cam.lookAt(0,1.6,0);
    } else if(mode==='dawn') {
      v.cam.position.set(p.x+Math.sin(u*3)*5,2+u*4,p.z+Math.cos(u*3)*5);
      v.cam.lookAt(p.x,1,p.z);
    } else {
      const x=(p.x+q.x)*.5,z=(p.z+q.z)*.5;
      const spread=Math.max(0,Math.abs(p.x-q.x)*portrait-3,Math.abs(p.z-q.z)-3);
      v.cam.position.set(x+1.55,4.5+spread*.5,z+5.6+spread*.73);
      v.cam.lookAt(x,.98,z);
    }
    juice.begin(c); v.render(c,W,H); juice.end(c,W,H);
    hud(c);
  }
  function hud(c) {
    c.save();
    const mid=W/2, top=api.scoreArea().bottom+10;
    function label(str,x,y,size=11,color=gold,serif=false) {
      c.textAlign='center'; c.textBaseline='middle'; c.fillStyle=color;
      c.font=(serif ? 'bold '+size+'px Georgia, serif' : '600 '+size+'px Rubik, sans-serif');
      c.shadowColor='#000'; c.shadowBlur=3; c.shadowOffsetY=1;
      c.fillText(str,x,y); c.shadowBlur=c.shadowOffsetY=0;
    }
    function bar(x,y,w,h,f,color) {
      c.fillStyle='#130f19dc'; c.fillRect(x-2,y-2,w+4,h+4);
      c.fillStyle=color; c.fillRect(x,y,w*f,h);
      c.fillStyle='#ffffff70'; c.fillRect(x,y,w*f,1);
    }
    function button(x,y,r,b,text,col) {
      c.beginPath(); c.arc(x,y,b.isDown ? r-2 : r,0,Math.PI*2);
      c.fillStyle=b.isDown ? '#866444ea' : '#100e18bd'; c.fill();
      c.strokeStyle=col; c.lineWidth=1; c.stroke();
      label(text,x,y,10,col);
    }
    if(mode!=='play') {
      c.fillStyle='#090812ea'; c.fillRect(0,0,W,top+10); c.fillRect(0,H-65,W,65);
      const heading=mode==='intro' ? zone ? lords[zone] : lands[0] :
        mode==='fallen' ? 'Your watch ends' : mode==='reward' ? 'Bell awakened' :
        mode==='summon' ? 'The sentinel falls' : 'Dawn over Vesper';
      label(heading,mid,H-46,18,gold,true);
      label(line>=0 ? verses[line] : mode==='reward' ? gifts[zone] : lands[zone],mid,H-24,11,'#fff');
      if(mode==='intro') label('Tap to skip',mid,H-9,8,'#c8bda5');
    } else if(!zone) {
      label(lands[0],mid,top,17,gold,true);
      label('Choose a gate   ·   '+count(mask)+' / 3 bells',mid,top+18,11,'#fff');
      for(let i=1;i<=3;i++) {
        const x=mid+(i-2)*W/3, done=mask&bit(i);
        c.fillStyle='#0b0a13db'; c.fillRect(x-W/6+3,H-56,W/3-6,48);
        c.fillStyle=done ? '#8d8678' : ['','#ff7564',frost,'#ffb64b'][i];
        c.fillRect(x-W/6+3,H-56,W/3-6,2);
        label(lands[i],x,H-38,12,done ? '#b8b2a1' : gold,true);
        label(done ? 'Awakened' : gifts[i],x,H-21,9,done ? gold : '#fff');
      }
      if(stick.active) stick.draw(c);
    } else {
      bar(12,13,86,6,hero.hp/hero.max,'#e24644');
      bar(12,23,78,3,stamina/100,'#71dca0');
      label(lands[zone],W-54,18,11,gold,true);
      label(boss ? lords[zone] : ['','Thorn Guard','Rime Guard','Forge Guard'][zone],mid,top,13,'#ffedc9',true);
      bar(mid-88,top+11,176,4,foe.hp/foe.max,'#ba4246');
      if(skill) label(skill.span-skill.age<K.grace ? 'ROLL!' : skill.next.toUpperCase(),mid,top+31,13,'#fff1bb');
      else if(ttl>0) label(title,mid,top+32,12,frost);
      if(gs.controls.onScreen()) {
        stick.draw(c,{alpha:.5});
        button(W-39,H-49,26,blade,riposte>0 ? 'RIPOSTE' : 'SLASH',riposte>0 ? frost : gold);
        button(W-95,H-37,21,evade,'ROLL',stamina<20 ? '#a09890' : frost);
        button(W-79,H-92,17,flask,drinking>0 ? '…' : 'HP '+tonics,tonics ? '#9cffa7' : '#aaa');
      }
    }
    c.restore();
  }
  return {
    reset, update, draw, resize:layout,
    pause() { release(); choir.stop(); },
    down(x,y,id) {
      if(mode!=='play') { if(mode==='intro') gate=-1; return; }
      if(!zone) {
        if(y>H-65) gate=clamp(Math.floor(3*x/W)+1,1,3);
        else {
          for(let i=1;i<=3;i++) {
            const [sx,sy]=v.toScreen((i-2)*4,1.6,-3);
            if(!(mask&bit(i)) && Math.abs(x-sx)<H*.072 && Math.abs(y-sy)<H*.11) {
              gate=i; return;
            }
          }
          stick.down(x,y,id);
        }
      } else for(const control of controls) if(control.down(x,y,id)) break;
    },
    move(x,y,pr,id) { stick.move(x,y,pr,id); },
    up(x,y,id) { for(const control of controls) control.up(x,y,id); },
    key(k,down) {
      if(down && !keys.held(k)) {
        if(mode==='intro') gate=-1;
        else if(!zone && /^[123]$/.test(k)) gate=Number(k);
        else if(k==='Shift'||k==='k') dodge=.2;
        else if(k==='h'||k==='l') heal=.2;
        else if(k===' '||k==='j') attack=.2;
      }
      keys.key(k,down);
    }
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id:'vesperfall', title:'Vesperfall', tag:'Next Gen · Action RPG',
  retro:true, era:'nextgen', pal:'grape', w:300, h:300, maxW:600, maxH:420,
  tick:60, music:'epic', goal:4,
  hint:'Choose a gate, hold Slash to chain strikes and roll as the circle fills to counter the three lords and the Bell King.',
  creator:'Rob', make,
};
const lands = ['Vesper Abbey', 'Rustwood', 'Rime Spires', 'The Crucible', 'Sunless Abbey'];
const lords = ['The Cantor', 'Alder, the Red Hart', 'Ysra of the Rime', 'Orren, Ashbound', 'The Bell King'];
const verses = [
  'Ring three bells to wake the king.',
  'My roots drink the fallen.',
  'Even echoes freeze here.',
  'I forged that blade!',
  'Who dares end my night?',
  'The valley remembers morning.',
  'The bells still know your name.',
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
  cast.push({ ...cast[0], mood: 'happy' }, { ...cast[0], mood: 'sad' });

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
// A rigid suit of plates. Bake the inlay and overlapping scales into the
// joint they move with, so each joint costs just one draw.
function makeKnight(v, kind) {
  const boss = kind > 0 && kind < 5, house = kind > 4 ? kind - 4 : kind;
  const [steel, trim, cloth, fire] = [
    ['#dedfef', '#ffc76a', '#cf173a', '#fff2bc'],
    ['#46382b', '#fcaa46', '#812323', '#ff961b'],
    ['#4c7293', '#bdf7ff', '#183353', '#67eeff'],
    ['#302435', '#ff5c24', '#540e23', '#ff3c0e'],
    ['#362a4f', '#ffcb70', '#58185e', '#ff89ec'],
  ][house];
  const black = '#191929', mail = '#373447', pi = Math.PI;
  const metal = pbr('#ffffff', { rough: .37, metal: .53, vertexColors: true });
  const eye = pbr(fire, { glow: 3 });
  const root = new THREE.Group();
  v.scene.add(root);
  function joint(parent, x, y, z) {
    const j = new THREE.Group();
    j.position.set(x, y, z); parent.add(j);
    return j;
  }
  const hips = joint(root, 0, .84, 0);
  let parts = new THREE.Group();
  function plate(g, col, x, y, z, w, h, d, turn = 0, pitch = 0) {
    const c = new THREE.Color(col), a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    const m = new THREE.Mesh(g, metal);
    m.position.set(x, y, z); m.scale.set(w, h, d); m.rotation.set(pitch, 0, turn);
    parts.add(m);
  }
  function band(col, x, y, z, w, h, d, taper = 1, turn = 0, pitch = 0) {
    plate(new THREE.CylinderGeometry(taper, 1, 1, 10), col, x, y, z, w, h, d, turn, pitch);
  }
  function gem(col, x, y, z, w, h, d, turn = 0, pitch = 0) {
    plate(new THREE.OctahedronGeometry(1), col, x, y, z, w, h, d, turn, pitch);
  }
  function bake(parent, x, y, z) {
    const m = new THREE.Mesh(gs.props.merge(parts).geometry, metal);
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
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

  // Each order has its own helm silhouette.
  band(black, 0, .757, 0, .147, .253, .153);
  band(steel, 0, .702, .026, .121, .143, .135, 1.26);
  band(steel, 0, .851, 0, .174, .122, .184, .72);
  band(trim, 0, .79, 0, .18, .025, .188);
  gem(trim, 0, .75, .18, .033, .14, .034);
  gem(steel, 0, .878, 0, .183, .103, .185);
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
  const visor = new THREE.Mesh(new THREE.BoxGeometry(.218, .027, .046), eye);
  visor.position.set(0, .765, .154); body.add(visor);

  const legs = [], calves = [], arms = [];
  for (const s of [-1, 1]) {
    band(mail, 0, -.19, 0, .084, .411, .088, 1.19);
    band(steel, 0, -.235, 0, .096, .142, .106, 1.07);
    gem(trim, 0, -.356, .068, .093, .11, .072);
    const thigh = bake(hips, s*.119, 0, 0);
    legs.push(thigh);
    band(steel, 0, -.191, 0, .069, .33, .078, 1.36);
    band(trim, 0, -.069, 0, .096, .032, .101);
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
    band(steel, 0, -.385, 0, .082, .22, .086, 1.21);
    band(trim, 0, -.469, 0, .086, .039, .09);
    band(mail, 0, -.551, 0, .083, .136, .088);
    arms.push(bake(body, s*(boss ? .331 : .287), .494, 0));
  }

  // Faceted blade with a contrasting fuller and swept quillons.
  band(black, 0, 0, 0, .036, .409, .036);
  gem(trim, 0, -.196, 0, .063, .089, .068);
  for (const s of [-1, 1]) gem(trim, s*.111, .145, 0, .041, .159, .048, s*1.192);
  gem(trim, 0, .171, 0, .098, .111, .057);
  if (kind === 3) {
    band(black, 0, .587, 0, .051, 1.03, .048);
    for (let i = 0; i < 3; i++) band(i === 1 ? trim : steel, 0, 1.03, (i - 1)*.208, .197, .201, .197, 1, 0, pi/2);
  } else {
    const edge = kind === 0 ? '#faffff' : fire;
    gem(edge, 0, .758, 0, .082, .618, .042);
    gem(trim, 0, .389, 0, .066, .283, .055);
    gem(steel, 0, .667, 0, .039, .562, .047);
    if (kind === 1 || kind === 2) {
      for (const s of [-1, 1]) gem(edge, 0, .849, s*.094, .043, .367, .072, 0, s*.38);
    }
  }
  const sword = bake(arms[0], 0, -.554, 0);

  // Pleated mantle: emboss a gold kite and border into the vertex colours.
  const cape = new THREE.PlaneGeometry(1, 1, 16, 20);
  const attr = cape.attributes.position, yarn = new Float32Array(attr.count*3);
  const dye = new THREE.Color(cloth), thread = new THREE.Color(trim);
  for (let i = 0; i < attr.count; i++) {
    const x = Math.abs(i%17 - 8), y = Math.floor(i/17);
    (x === 7 || y === 18 || x + Math.abs(y - 7) === 3 || (x === 0 && y > 8 && y < 16) ? thread : dye).toArray(yarn, i*3);
  }
  cape.setAttribute('color', new THREE.BufferAttribute(yarn, 3));
  const cloak = new THREE.Mesh(cape, pbr('#ffffff', { rough: .84, side: THREE.DoubleSide, vertexColors: true }));
  cloak.frustumCulled = false;
  body.add(cloak);
  function pose(t, run, swing, combo, roll, hurt, wind, death) {
    const step = Math.sin(13*t)*run, tuck = Math.sin(pi*roll);
    const attack = Math.min(1, swing*4.6, (1-swing)*3.1);
    const through = Math.min(1, Math.max(0, (swing-.218)/(combo === 2 ? .306 : .404)));
    const cut = (1 - Math.cos(pi*through))*.5;
    const raised = Math.max(wind, attack), slam = combo === 2;
    const across = slam ? 0 : (combo === 1 ? -1 : 1)*(cut*2-1)*raised;
    const fall = death*death;
    hips.position.y = .837 + .047*Math.abs(step) - .04*tuck - .078*raised - .65*fall;
    hips.rotation.x = roll*2*pi - fall*1.58;
    body.position.y = .012*Math.sin(3*t) - .035*hurt;
    body.rotation.set(.065 + .155*run + .38*tuck - .34*hurt + (slam ? (.71*cut-.26)*raised : .136*raised),
      .155*step*(1-raised) + .67*across, .131*hurt);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, stride = s*step;
      legs[i].rotation.set(-.17 + .747*stride - tuck*1.23 + s*(.175 + .25*raised), 0, s*.112);
      calves[i].rotation.x = .253 + Math.max(0, -stride)*.951 + tuck*1.36;
    }
    arms[1].rotation.set(-.405 - .61*step + raised*.781 - tuck*1.21, 0, .231 + raised*.566);
    const guard = -.513 + .29*step;
    arms[0].rotation.set(guard*(1-raised) + raised*(slam ? -2.87 + 1.62*cut : -1.269) - .93*tuck,
      .748*across, -.236 + .236*raised, 'YXZ');
    sword.rotation.set(1.511 + raised*1.357 - .55*tuck, .56 + raised*.98, .429*(1-raised));
    metal.emissive.setRGB(hurt*.94 + wind*.414, hurt*.19 + wind*.046, hurt*.071);
    eye.emissiveIntensity = 3 + 5*wind;

    for (let i = 0; i < attr.count; i++) {
      const u = (i%17-8)/8, f = Math.floor(i/17)/20, wave = t*7 - f*6 + u*2;
      attr.setXYZ(i, u*(.243 + f*.167) + f*f*(.085*Math.sin(wave) - .226*across),
        .598 - f*(kind > 4 ? .703 : 1.087) + f*f*(.257*run + .102*Math.abs(u) + .071*Math.cos(wave)),
        -.203 - f*(.257 + .477*run) - .046*Math.cos(u*12) + f*.071*Math.sin(wave));
    }
    attr.needsUpdate = true; cape.computeVertexNormals();
  }
  pose(0, 0, 0, 0, 0, 0, 0, 0);
  return { root, pose };
}
// A single inlaid stone dais survives in each realm. Radial paving, a worn
// compass rose and chisel marks share one height map and change tint at dusk.
function buildWorld(v) {
  const T = THREE, tau = 2 * Math.PI, { sin, cos } = Math, rand = gs.math.rng(1524);
  const realms = [], gates = [];
  // Mist, sunlight, stone, inlay, horizon silhouettes, ambient fill.
  const palette = [
    ['#ffda94', '#ffe1ae', '#b2a38b', '#ffce65', '#595264', '#c1ceff'],
    ['#ffa277', '#ffcc9c', '#b58e77', '#ff4935', '#652937', '#b7c6fd'],
    ['#b5f0ff', '#c2ecff', '#91bdce', '#51eaff', '#1f3e67', '#bddaff'],
    ['#ee6032', '#ff9550', '#756067', '#ff8117', '#301e32', '#bbc0ff'],
    ['#a069aa', '#ffe5fc', '#74658d', '#e384ff', '#251835', '#b7acff'],
  ];
  const light = sun('#fff4da', 3.5, 11, [-.75, 1, -.62]);
  v.scene.add(light, light.target);
  v.onTier(tier => light.setTier(tier));
  v.hemi.intensity = .9;
  v.hemi.groundColor.set('#74505b');
  v.scene.fog = new T.FogExp2(palette[0][0], .024);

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
  const box = new T.BoxGeometry(), rock = new T.DodecahedronGeometry(1);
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

  palette.forEach(([, , stone, gold, dusk], zone) => {
    const group = new T.Group(), batches = new Map();
    realms.push(group); v.scene.add(group);
    // Each shape/material pair costs one draw, including all scattered debris.
    const place = (geo, mat, tint, x, y, z, w, height, d, roll = 0, yaw = 0) => {
      const key = geo.id + '-' + mat.id;
      if (!batches.has(key)) batches.set(key, { geo, mat, pieces: [] });
      const obj = new T.Object3D();
      obj.position.set(x, y, z); obj.scale.set(w, height, d);
      obj.rotation.set(0, yaw, roll, 'YXZ'); obj.updateMatrix();
      batches.get(key).pieces.push([obj.matrix, new T.Color(tint)]);
    };
    const abbey = zone === 0 || zone === 4;
    const bronze = '#b38642', slate = '#464250';
    for (let i = 0; i < 72; i++) {
      const a = i * tau / 72, radius = rand.range(23, 39);
      const summit = rand.range(8, 22);
      place(needle, wall, dusk, radius * sin(a), -1, radius * cos(a), rand.range(4, 9), summit, 6, rand.range(-.4, .4));
      place(box, wall, dusk, sin(a) * 8.35, -.25, cos(a) * 8.35, .72, .53, .65, 0, a);
      place(box, fire, gold, sin(a) * 7.78, .015, cos(a) * 7.78, .48, .02, .045, 0, a);
    }
    for (let i = 0; i < 250; i++) {
      const a = rand() * tau, radius = 8.2 - Math.pow(rand(), 2) * 7;
      const s = rand.range(.025, .13);
      const color = zone === 1 ? rand.pick(['#ef4726', '#a21629', '#ffac39']) : rand.pick([stone, gold, dusk]);
      place(needle, wall, color, sin(a) * radius, .018, cos(a) * radius, s, s * .22, s * .6, .15, a * 6);
    }
    for (let i = 0; i < 68; i++) {
      const a = rand() * tau, r = rand.range(10.8, 17);
      const x = sin(a) * r, z = cos(a) * r;
      if (z > 0 && Math.abs(x) < 11.8) continue;
      place(rock, wall, dusk, x, -.7, z, 2.6, rand.range(1, 2.8), 2, a);
      if (zone === 1) {
        const h = rand.range(4, 10), lean = rand.range(-.27, .27);
        place(post, wall, '#431c29', x, h / 2, z, .32, h, .38, lean);
        for (const side of [-1, 1]) {
          place(post, wall, '#56202a', x + side - h * lean * .27, h * .7, z, .14, 3, .15, -side * .85);
          for (let j = 0; j < 3; j++)
            place(rock, wall, rand.pick(['#871333', '#d52929', '#f35c1d']), x + side * j, h - j * .48, z, 2.2, 1.4, 2.4, lean);
        }
      } else if (!abbey) {
        const cold = zone === 2, h = rand.range(2, 10);
        const lean = cold ? rand.range(-.48, .48) : .09;
        place(cold ? needle : post, cold ? metal : wall, cold ? rand.pick(['#a6edff', '#4a9ecf', '#d2f8ff']) : '#322135',
          x, 0, z, 1, cold ? h : h * 1.45, 1, lean);
        place(needle, fire, gold, x + .5, 0, z + .8, .13, h * .5, .16, lean);
      }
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
    for (const { geo, mat, pieces } of batches.values()) {
      const mesh = new T.InstancedMesh(geo, mat, pieces.length);
      pieces.forEach(([matrix, color], i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, color); });
      mesh.castShadow = mat !== fire && geo !== needle;
      mesh.receiveShadow = mat !== fire;
      group.add(mesh);
    }
  });

  let lastZone = -1;
  return (zone, mask, t) => {
    if (zone !== lastZone) {
      const [mist, tint, stone, , , fill] = palette[zone];
      realms.forEach((group, i) => { group.visible = i === zone; });
      floor.material.color.set(stone);
      floor.material.roughness = zone === 2 ? .45 : .88;
      v.scene.background.set(mist); v.scene.fog.color.set(mist);
      v.hemi.color.set(fill); light.color.set(tint);
      lastZone = zone;
    }
    light.follow(0, 0, 0);
    if (!zone) gates.forEach((gate, i) => {
      gate.material.color.set(palette[i + 1][3]).multiplyScalar(mask & (1 << i) ? .04 : 3.4 + .7 * sin(2.5 * t + i));
    });
  };
}
