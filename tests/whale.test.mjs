import assert from 'node:assert/strict';
import test from 'node:test';
import {createMatch,step} from '../dist/core/match.js';
import {whale} from '../dist/content/fighters/whale.js';
import {rules,battleRules,testFighter} from '../dist/content/demo.js';
import {arenas} from '../dist/content/arenas.js';
import {NEUTRAL} from '../dist/core/types.js';
import {riceRoll} from '../dist/core/whale-kit.js';
const input=(pressed=[],x=0,y=0)=>({pressed,x,y});
function setup(source=0,sep=320){
 const arena={...arenas[0],width:2200,height:1000,left:100,right:2100,floor:800,spawn:[600,600+sep],platforms:[]};
 const config={rules,arena,fighters:[testFighter,testFighter],training:true};config.fighters[source]=whale.fighter;
 const state=createMatch(config);state.phase='fight';state.phaseTicks=0;
 const tick=(a=NEUTRAL,b=NEUTRAL)=>step(state,[a,b],config);
 const press=(key,y=0,x=0)=>source===0?tick(input([key],x,y)):tick(NEUTRAL,input([key],x,y));
 const run=(n,a=NEUTRAL,b=NEUTRAL)=>Array.from({length:n},()=>tick(a,b)).flat();
 return{state,config,tick,press,run,source,caster:state.fighters[source],target:state.fighters[1-source]};
}
test('authored whale owns three equal tail stages and an independent three-stock ultimate',()=>{
 const f=whale.fighter;assert.equal(f.ultimateCost,300);assert.equal(f.actions.find(a=>a.id==='open-source').slot,'ULT');
 assert.deepEqual(f.actions.filter(a=>['common-jab','common-sweep','common-finish'].includes(a.id)).map(a=>a.damage),[45,45,45]);
});

test('each pool wave lifts while the final wave launches, retaining twelve equal damage contacts on both seats',()=>{
 for(const source of [0,1]){
  const t=setup(source,500);t.caster.energy=300;t.press('ULT');let hits=0;
  for(let frame=0;frame<250&&hits<12;frame++){
   const events=t.tick();
   for(const event of events.filter(e=>e.kind==='hit'&&e.source===source)){
    hits++;assert.equal(event.amount,60);
    if(hits<12){assert.equal(t.target.vy,-4);assert.equal(t.target.ground,null);}
    else{assert.equal(t.target.vy,-18);assert.equal(t.target.ground,null);assert.equal(t.target.poseEvent.kind,'launch');}
   }
  }
  assert.equal(hits,12);assert.equal(t.target.hp,280);
  const y=t.target.y;t.run(10);assert.ok(t.target.y<y);
  t.run(50);assert.equal(t.target.hp,280);
 }
});
test('full whale ultimate does 252 damage with actual battle rules on both sides',()=>{
 for(const source of [0,1]){
  const t=setup(source,500);t.config.rules=battleRules;t.caster.energy=300;t.press('ULT');
  const hits=t.run(250).filter(e=>e.kind==='hit'&&e.source===source);
  assert.equal(hits.length,12);assert.equal(t.target.hp,748);
 }
});
test('tail requires two actual blocks before normal third contact; a lone third stage cannot bypass guard',()=>{
 for(const source of [0,1]){
  const t=setup(source,110),guard=source===0?[NEUTRAL,input([],0,1)]:[input([],0,1),NEUTRAL];t.run(12,...guard);
  const hits=[];for(const id of ['common-jab','common-sweep','common-finish']){
   t.caster.attack={id,frame:whale.fighter.actions.find(a=>a.id===id).startup-1,connected:false,landed:false};
   const ev=t.run(8,...guard);hits.push(...ev);t.caster.attack=null;
  }
  assert.equal(hits.filter(e=>e.kind==='block').length,2);assert.equal(hits.filter(e=>e.kind==='break').length,1);
  assert.deepEqual(hits.filter(e=>e.kind==='hit').map(e=>e.amount),[45]);assert.equal(t.target.hp,955);
  const alone=setup(source,110);alone.run(12,...guard);alone.caster.attack={id:'common-finish',frame:7,connected:false,landed:false};
  const ev=alone.run(7,...guard);assert.equal(alone.target.hp,1000);assert.equal(ev.some(e=>e.kind==='break'),false);
 }
});
test('rice direct hit damages and roots, floor contact only roots, airborne root drops vertically, and rice expires',()=>{
 for(const source of [0,1]){
  const t=setup(source,130);t.press('B');const ev=t.run(70);assert.equal(ev.filter(e=>e.kind==='hit').length,1);assert.equal(t.target.hp,970);
  const floor=setup(source,800);floor.press('B');floor.run(45);const e=floor.state.entities.find(e=>e.definition.behavior==='rice');assert.ok(e.grounded);
  floor.target.x=e.x;const before=floor.target.hp;floor.tick();assert.equal(floor.target.hp,before);assert.equal(floor.target.bindUntil-floor.state.arenaFrame,72);
  const x=floor.target.x;floor.run(15,source===0?NEUTRAL:input(['jump'],1),source===0?input(['jump'],1):NEUTRAL);assert.equal(floor.target.x,x);
  const air=setup(source,800);air.press('B');air.run(10);const a=air.state.entities[0];air.target.x=a.x;air.target.y=a.y+50;air.target.ground=null;air.target.vy=-12;air.tick();
  assert.equal(air.target.bindUntil-air.state.arenaFrame,72);const ax=air.target.x;air.run(6,source===0?NEUTRAL:input([],1),source===0?input([],1):NEUTRAL);assert.equal(air.target.x,ax);assert.ok(air.target.vy>0);
  const miss=setup(source,1300);miss.press('B');miss.run(135);assert.equal(miss.state.entities.length,0);
 }
});
test('I tornado travels off stage, up I tornado snapshots target x/caster y',()=>{
 for(const source of [0,1]){
  const t=setup(source,800),x=t.caster.x;t.press('C');t.run(14);const e=t.state.entities.find(e=>e.definition.behavior==='spin');const ex=e.x;t.run(8);assert.equal(e.x-ex,24*e.facing*8);assert.equal(t.caster.x,x);
  t.run(180);assert.equal(t.state.entities.length,0);
  const up=setup(source,800);up.target.y-=120;up.target.ground=null;up.press('C',-1);up.run(12);const u=up.state.entities.find(e=>e.definition.behavior==='spin-up');assert.equal(u.x,up.target.x);assert.equal(u.y,up.caster.y);const ux=u.x;up.target.x+=200;up.run(20);assert.equal(u.x,ux);assert.equal(u.windTicks,20);up.run(40);assert.equal(up.state.entities.length,0);
 }
});
test('counter emits exactly eight equally spaced rice rays with mirrored authored velocity and unchanged rice effects',()=>{
 for(const source of [0,1]){
  const t=setup(source,95),attacker=t.target;attacker.attack={id:'test-a',frame:4,connected:false,landed:false};
  const ev=source===0?t.tick(input([],0,1)):t.tick(NEUTRAL,input([],0,1));assert.ok(ev.some(e=>e.kind==='parry'));
  for(let i=0;i<40&&!t.state.entities?.some(e=>e.definition.behavior==='rice');i++)t.tick();
  const rice=t.state.entities.filter(e=>e.definition.behavior==='rice');assert.equal(rice.length,8);
  const angles=rice.map(e=>(Math.atan2(e.vy,e.vx)+Math.PI*2)%(Math.PI*2)).sort((a,b)=>a-b);
  for(let i=0;i<8;i++){
   assert.ok(Math.abs(angles[i]-i*Math.PI/4)<1e-9);
   assert.ok(Math.abs(Math.hypot(rice[i].vx,rice[i].vy)-28)<1e-9);
   assert.ok(Math.abs(Math.hypot(rice[i].x-t.caster.x,rice[i].y-t.caster.y+92)-26)<1e-9);
   assert.equal(rice[i].definition.damage,30);assert.equal(rice[i].definition.lifetime,120);
  }
  assert.equal(t.state.randomState,1085196063);
  const wind=t.state.entities.find(e=>e.definition.behavior==='counter');assert.equal(wind.windTicks,20);assert.equal(wind.definition.lifetime,48);
  const upper=rice.find(e=>e.vy< -27),x=upper.x,y=upper.y,replay=structuredClone(t.state);t.tick();
  assert.ok(Math.abs(upper.x-x)<1e-9);assert.equal(upper.y,y-28);assert.equal(upper.vy,-28);
  step(replay,[NEUTRAL,NEUTRAL],t.config);assert.deepEqual(t.state,replay);
  for(let i=0;i<30;i++){t.tick();step(replay,[NEUTRAL,NEUTRAL],t.config);assert.deepEqual(t.state,replay);}
 }
});
test('basin punishes a frontal hit with damaging knockback but a cross-up hits through held guard', () => {
 for (const seat of [0, 1]) {
  for (const behind of [false, true]) {
   const t = setup(seat, 95);
   const guard = input([], 0, 1);
   const inputs = seat === 0 ? [guard, NEUTRAL] : [NEUTRAL, guard];
   t.run(10, ...inputs);
   const facing = t.caster.facing;
   t.target.x = t.caster.x + 85 * facing * (behind ? -1 : 1);
   t.target.facing = behind ? facing : -facing;
   t.target.attack = { id: 'test-a', frame: 4, connected: false, landed: false };
   const events = t.tick(...inputs);
   assert.equal(events.some(e => e.kind === 'parry'), !behind);
   if (behind) {
    assert.ok(t.caster.hp < whale.fighter.maxHp);
    assert.ok(!events.some(e => e.kind === 'block'));
    assert.ok(!t.run(24, ...inputs).some(e => e.actionId === 'whale-counter'));
   } else {
    const x = t.target.x;
    const follow = t.run(12, ...inputs);
    assert.ok(follow.some(e => e.kind === 'hit' && e.source === seat && e.amount === 20));
    assert.ok((t.target.x - x) * facing > 0);
   }
  }
 }
});

test('remote projectiles use the same serialized counter roll as melee',()=>{
 for(const source of [0,1]){
  const t=setup(source,240),enemy=1-source;
  const orb={id:'remote-orb',spawnFrame:0,offset:{x:190,y:-80},velocity:{x:0,y:0},lifetime:10,hitbox:{x:-25,y:-25,w:50,h:50},damage:50,hitstun:10,blockstun:8,guardCost:10,push:2,lift:0,stop:2};
  t.config.fighters[enemy]={...testFighter,actions:[{...testFighter.actions[0],id:'remote-cast',entities:[orb],hitTimeline:[]}]};
  t.target.attack={id:'remote-cast',frame:-1,connected:false,landed:false};
  const ev=source===0?t.tick(input([],0,1)):t.tick(NEUTRAL,input([],0,1));assert.ok(ev.some(e=>e.kind==='parry'));assert.equal(t.caster.hp,1000);
  t.run(24);assert.ok(t.state.entities.some(e=>e.definition.behavior==='counter'));assert.equal(t.state.randomState,1085196063);
 }
});
test('rice rides a moving platform and expires without being restored by a round reset',()=>{
 const t=setup(0,1300);t.config.arena.platforms=[{id:'ride',name:'ride',tier:1,left:650,right:1000,y:760,travel:{axis:'x',distance:50,period:120,dwell:0,phase:0}}];
 t.press('B');t.run(50);const e=t.state.entities.find(e=>e.definition.behavior==='rice');assert.equal(e.support,'ride');const x=e.x;t.run(8);assert.notEqual(e.x,x);
 t.config.training=false;t.target.hp=1;t.caster.attack={id:'common-jab',frame:5,connected:false,landed:false};t.target.x=t.caster.x+90;t.tick();assert.equal(t.state.phase,'round-over');assert.equal(t.state.entities,undefined);
 t.run(110);assert.equal(t.state.fighters[0].whale,undefined);assert.equal(t.state.fighters[0].bindUntil,undefined);assert.equal(t.state.fighters[0].energy,0);
});
test('rice has no apex: normal descends straight to six body widths, up follows a faster 60-degree line',()=>{
 for(const source of [0,1]){
  const t=setup(source,1300),x=t.caster.x,sign=t.caster.facing;t.press('B');t.run(8);const e=t.state.entities[0],vx=e.vx,vy=e.vy;
  assert.equal(Math.abs(vx),28);assert.ok(vy>0);for(let i=0;i<8;i++){t.tick();assert.equal(e.vx,vx);assert.equal(e.vy,vy);}
  t.run(18);assert.ok(e.grounded);assert.ok(Math.abs(e.x-(x+sign*518.4))<1e-7);
  const up=setup(source,1300);up.press('B',-1);up.run(8);const u=up.state.entities[0],ux=u.vx,uy=u.vy;
  assert.ok(Math.abs(Math.atan2(-uy,Math.abs(ux))*180/Math.PI-60)<1e-7);assert.ok(Math.hypot(ux,uy)>Math.hypot(vx,vy));
  for(let i=0;i<12;i++){up.tick();assert.equal(u.vx,ux);assert.equal(u.vy,uy);}
 }
});
test('holding the basin well beyond four ticks counters later melee and remote contacts on either seat',()=>{
 for(const source of [0,1])for(const remote of [false,true]){
  const t=setup(source,remote?240:95),enemy=1-source,guard=source===0?[input([],0,1),NEUTRAL]:[NEUTRAL,input([],0,1)];t.run(60,...guard);
  assert.equal(t.caster.guardCounterLeft,0);
  if(remote){const orb={id:'orb',spawnFrame:0,offset:{x:190,y:-80},velocity:{x:0,y:0},lifetime:10,hitbox:{x:-25,y:-25,w:50,h:50},damage:50,hitstun:10,blockstun:8,guardCost:10,push:2,lift:0,stop:2};
   t.config.fighters[enemy]={...testFighter,actions:[{...testFighter.actions[0],id:'cast',entities:[orb],hitTimeline:[]}]};t.target.attack={id:'cast',frame:-1,connected:false,landed:false};
  }else t.target.attack={id:'test-a',frame:4,connected:false,landed:false};
  const events=t.tick(...guard);assert.ok(events.some(e=>e.kind==='parry'&&e.source===source));assert.equal(t.caster.hp,1000);assert.equal(t.caster.guard,100);
  t.run(8,...guard);assert.ok(t.state.entities.some(e=>e.definition.behavior==='counter'));
 }
});
test('down I retains the approved neutral tornado instead of inventing a shelter', () => {
 for (const seat of [0, 1]) {
  const t = setup(seat, 900);
  t.press('C', 1);
  assert.equal(t.caster.attack?.id, 'tornado');
  t.run(13);
  assert.ok(t.state.entities.some(entity => entity.definition.behavior === 'spin'));
  assert.ok(!whale.fighter.actions.some(action=>action.id==='whale-shelter'));
 }
});

test('both ranged tornado commands can be cast back-to-back without spending energy',()=>{
 for(const source of [0,1]){
  const t=setup(source,1000);t.caster.whaleMana=100;
  for(const fixed of [false,true,false,true]){const time=t.state.arenaFrame,energy=t.caster.energy;t.press('C',fixed?-1:0);assert.equal(t.caster.attack.id,fixed?'tornado-up':'tornado');assert.equal(t.caster.energy,energy);for(let i=0;i<40&&t.caster.attack;i++)t.tick();assert.equal(t.caster.attack,null);assert.ok(t.state.arenaFrame-time<40);}
 }
});
test('whale state, projectile physics, multihits and root restore deterministically; freeze pauses ages',()=>{
 const t=setup(0,800);t.press('B');t.run(12);t.state.freeze=3;const age=t.state.entities[0].age;t.run(3);assert.equal(t.state.entities[0].age,age);
 t.caster.attack=null;t.caster.energy=300;t.press('ULT');t.run(70);const clone=structuredClone(t.state);
 for(let i=0;i<150;i++){const a=input(i%29===0?['B']:[],i%2?0:1);assert.deepEqual(step(t.state,[a,NEUTRAL],t.config),step(clone,[a,NEUTRAL],t.config));assert.deepEqual(t.state,clone);}
 const reset=createMatch(t.config);assert.equal(reset.entities,undefined);assert.equal(reset.fighters[0].whale,undefined);assert.equal(reset.fighters[0].energy,0);
});

test('rice uses independent deterministic 20% rolls, with no five-throw cap or cooldown',()=>{
 const t=setup(0,1300),clone=structuredClone(t.state);let eaten=0;
 for(let i=0;i<10000;i++){const a=riceRoll(t.state),b=riceRoll(clone);assert.equal(a,b);if(a<.2)eaten++;}
 assert.ok(eaten>1800&&eaten<2200);
 const u=setup(0,1300);
 for(let i=0;i<25;i++){
  const snapshot=structuredClone(u.state),expected=riceRoll(snapshot)<.2?'whale-eat':i%2?'rice-up':'rice';
  u.press('B',i%2?-1:0);assert.equal(u.caster.attack.id,expected);u.run(19);
 }
 assert.equal('whale' in u.caster,false);
});
test('both airborne rice variants release projectiles or eat according to the same single roll',()=>{
 for(const source of [0,1])for(const up of [false,true])for(const eats of [false,true]){
  const t=setup(source,1300);t.press('jump');t.run(6);assert.equal(t.caster.ground,null);
  if(eats)t.state.randomState=1;
  const before=t.state.randomState;t.press('B',up?-1:0);assert.equal(t.caster.attack.id,eats?'whale-eat':up?'rice-up':'rice');assert.notEqual(t.state.randomState,before);
  t.run(8);assert.equal(t.state.entities?.some(e=>e.definition.behavior==='rice')??false,!eats);assert.equal(t.caster.ground,null);
 }
});
test('cinematic freezes world time, all actors, projectiles, root and timers; restores from snapshot',()=>{
 for(const source of [0,1]){
  const t=setup(source,1300);t.press('B');t.run(10);t.caster.attack=null;t.caster.energy=300;t.target.bindUntil=t.state.arenaFrame+72;
  t.target.attack={id:'test-a',frame:1,connected:false,landed:false};
  t.press('ULT');const frozen=structuredClone(t.state),clone=structuredClone(t.state);
  for(let i=0;i<59;i++){
   const inputs=[input(['jump','dash','B'],1),input(['A','C'], -1)];
   assert.deepEqual(step(t.state,inputs,t.config),step(clone,inputs,t.config));assert.deepEqual(t.state,clone);
   assert.equal(t.state.arenaFrame,frozen.arenaFrame);assert.equal(t.state.remaining,frozen.remaining);
   for(const seat of [0,1])for(const k of ['x','y','hp','bindUntil','hitstun','guard','vy'])assert.equal(t.state.fighters[seat][k],frozen.fighters[seat][k]);
   assert.deepEqual(t.target.attack,frozen.fighters[1-source].attack);
   assert.deepEqual(t.state.entities,frozen.entities);
  }
  t.tick();assert.equal(t.state.arenaFrame,frozen.arenaFrame);assert.equal(t.caster.attack,null);
  const pool=t.state.entities.find(e=>e.definition.behavior==='pool');assert.ok(pool);assert.equal(pool.age,0);
  assert.equal(t.state.entities[0].age,frozen.entities[0].age);assert.equal(t.target.bindUntil,frozen.fighters[1-source].bindUntil);
  t.tick();assert.equal(t.state.arenaFrame,frozen.arenaFrame+1);
 }
});
test('pool snapshots enemy feet, telegraphs 36 playable ticks (0.6 seconds), then schedules exactly twelve equal hits',()=>{
 for(const source of [0,1]){
  const t=setup(source,650);t.caster.energy=300;t.press('ULT');assert.equal(t.caster.energy,0);t.run(60);
  const pool=t.state.entities.find(e=>e.definition.behavior==='pool');assert.ok(pool);assert.equal(pool.x,t.target.x);assert.equal(pool.y,t.target.y);
  const x=pool.x,y=pool.y;t.run(35);assert.equal(t.target.hp,1000);assert.equal(pool.age,35);
  const first=t.tick();assert.equal(first.filter(e=>e.kind==='hit').length,1);assert.equal(pool.age,36);
  const hits=[...first,...t.run(120)].filter(e=>e.kind==='hit'&&e.source===source);
  assert.equal(hits.length,12);assert.ok(hits.every(e=>e.amount===60));assert.equal(t.target.hp,280);assert.equal(pool.x,x);assert.equal(pool.y,y);
  t.run(80);assert.equal(t.state.entities.length,0);
 }
});
test('pool does not chase a moving opponent and missed waves cannot be banked',()=>{
 const t=setup(0,650);t.caster.energy=300;t.press('ULT');t.run(60);const e=t.state.entities[0],x=e.x;
 t.run(60,NEUTRAL,input([],1));assert.equal(e.x,x);assert.equal(t.target.hp,1000);
 t.run(45);t.target.x=x;const hits=t.run(60).filter(e=>e.kind==='hit');assert.ok(hits.length>0&&hits.length<12);
 const up=setup(0,650);up.config.arena.platforms=[{id:'deck',name:'deck',tier:1,left:1000,right:1600,y:600}];up.target.y=600;up.target.ground='deck';up.caster.energy=300;up.press('ULT');up.run(60);assert.equal(up.state.entities[0].y,600);
});
test('rice binds for 72 playable ticks (1.2 seconds) and can confirm into ultimate without consuming root during the cinematic',()=>{
 for(const source of [0,1]){
  const t=setup(source,150);t.caster.energy=300;t.press('B');let hit=false;
  for(let i=0;i<25&&!hit;i++)hit=t.tick().some(e=>e.kind==='hit');assert.ok(hit);
  assert.equal(t.target.bindUntil-t.state.arenaFrame,72);assert.equal(t.caster.attack.landed,true);
  t.press('ULT');while(t.state.freeze)t.tick();t.tick();assert.equal(t.caster.attack.id,'open-source');t.run(60);
  const e=t.state.entities.find(e=>e.definition.behavior==='pool');assert.ok(e);assert.ok(t.target.bindUntil-t.state.arenaFrame>=71);
  t.run(35);assert.equal(e.hits,0);assert.ok(t.target.bindUntil>t.state.arenaFrame);
  const events=t.run(130);assert.equal(events.filter(e=>e.kind==='hit').length,12);assert.equal(t.target.hp,250);
 }
});


test('rice releases horizontal movement exactly after 72 playable ticks and pauses the bind during hitstop',()=>{
 for(const source of [0,1]){
  const t=setup(source,130);t.press('B');let hit=false;for(let i=0;i<25&&!hit;i++)hit=t.tick().some(e=>e.kind==='hit');assert.ok(hit);
  const until=t.target.bindUntil;assert.equal(until-t.state.arenaFrame,72);const x=t.target.x,dir=source===0?1:-1,controls=source===0?[NEUTRAL,input([],dir)]:[input([],dir),NEUTRAL];
  t.state.freeze=6;t.run(6,...controls);assert.equal(until-t.state.arenaFrame,72);assert.equal(t.target.x,x);
  t.run(71,...controls);assert.equal(t.target.x,x);assert.equal(until-t.state.arenaFrame,1);
  t.tick(...controls);assert.equal(t.state.arenaFrame,until);assert.equal(t.target.x,x+dir*t.config.fighters[1-source].run);
 }
});
