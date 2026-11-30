import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch,step,actionFor} from '../dist/core/match.js';
import {rules,testFighter} from '../dist/content/demo.js';
import {arenas} from '../dist/content/arenas.js';
import {roster} from '../dist/content/roster.js';
import {whale} from '../dist/content/fighters/whale.js';
import {frog} from '../dist/content/fighters/frog.js';
import {NEUTRAL} from '../dist/core/types.js';
import {WHALE_RULES} from '../dist/core/whale-kit.js';
import {FROG_RULES} from '../dist/core/frog-kit.js';
const arena={...arenas[0],width:5000,left:100,right:4900,height:1100,floor:800,platforms:[],spawn:[1200,1295]};
const command=(pressed=[],x=0,y=0)=>({...NEUTRAL,pressed,x,y});
function fixture(fighters){const config={arena,rules,training:true,fighters};const state=createMatch(config);state.phase='fight';return {state,config};}

test('Whale rolls 30% exactly once per real melee or magic contact; misses do not roll and snapshots replay',()=>{
 assert.equal(WHALE_RULES.counterChance,.3);
 for(const seat of [0,1])for(const remote of [false,true])for(const [seed,success]of [[42,true],[12345,false]]){
  const enemy=1-seat;
  const attack=remote?{...testFighter.actions[0],id:'orb',hitTimeline:[],entities:[{
   id:'orb',spawnFrame:5,offset:{x:60,y:-80},velocity:{x:0,y:0},lifetime:10,
   hitbox:{x:-25,y:-25,w:50,h:50},damage:50,hitstun:10,blockstun:8,guardCost:10,push:2,lift:0,stop:2
  }]}:testFighter.actions[0];
  const defs=[whale.fighter,whale.fighter];defs[enemy]={...testFighter,actions:[attack]};
  const {state,config}=fixture(defs);state.randomState=seed;
  state.fighters[enemy].attack={id:attack.id,frame:4,connected:false,landed:false};
  const inputs=[NEUTRAL,NEUTRAL];inputs[seat]=command([],0,1);const copy=structuredClone(state);
  const events=step(state,inputs,config);assert.deepEqual(step(copy,inputs,config),events);assert.deepEqual(copy,state);
  assert.equal(events.some(e=>e.kind==='parry'&&e.source===seat),success,JSON.stringify({seat,remote,seed,events}));
  assert.equal(events.some(e=>e.kind==='block'),!success);assert.equal(state.fighters[seat].hp,1000);
  assert.equal(state.randomState,seed===42?11355432:3336926330);
 }
 const {state,config}=fixture([whale.fighter,testFighter]);state.randomState=12345;
 state.fighters[1].x=3000;state.fighters[1].attack={id:'test-a',frame:4,connected:false,landed:false};
 step(state,[command([],0,1),NEUTRAL],config);assert.equal(state.randomState,12345);
});

test('continuous real-contact rolls approximate 30%, rather than guaranteed or repeated-frame counters',()=>{
 let seed=0x6d2b79f5,count=0;
 for(let i=0;i<1000;i++){
  const {state,config}=fixture([whale.fighter,testFighter]);state.randomState=seed;
  state.fighters[1].attack={id:'test-a',frame:4,connected:false,landed:false};
  const events=step(state,[command([],0,1),NEUTRAL],config);seed=state.randomState;
  if(events.some(e=>e.kind==='parry'))count++;
 }
 assert.ok(count>=260&&count<=340,'1000 serialized contact rolls: '+count);
});

test('up skill one has four times ordinary radius, bounded circular contact, no launch and retained powered damage',()=>{
 for(const powered of [false,true])for(const seat of [0,1])for(const [distance,hit]of [[900,true],[1450,false]]){
  const defs=[testFighter,testFighter];defs[seat]=frog.fighter;const {state,config}=fixture(defs);
  const actor=state.fighters[seat],target=state.fighters[1-seat];actor.x=2500;target.x=actor.x+(seat?-1:1)*distance;
  if(powered)actor.ascendUntil=1000;
  const inputs=[NEUTRAL,NEUTRAL];inputs[seat]=command(['B'],0,-1);step(state,inputs,config);
  const wide=actionFor(config,state,seat);actor.attack.id='frog-laugh';const normal=actionFor(config,state,seat);actor.attack.id=wide.id;
  assert.equal(wide.entities[0].hitbox.w,normal.entities[0].hitbox.w*4);assert.equal(wide.entities[0].lift,0);
  const events=[];for(let i=0;i<65;i++)events.push(...step(state,[NEUTRAL,NEUTRAL],config));
  const hits=events.filter(e=>e.kind==='hit'&&e.source===seat);assert.equal(hits.length,hit?1:0);
  if(hit){assert.equal(hits[0].amount,powered?35:25);assert.equal(target.vy,0);assert.equal(target.ground,'floor');}
 }
 const {state,config}=fixture([frog.fighter,testFighter]);state.fighters[1].x=state.fighters[0].x+950;
 state.fighters[1].y=300;state.fighters[1].ground='high';config.arena={...arena,platforms:[{id:'high',name:'high',tier:1,left:2000,right:2500,y:300}]};
 step(state,[command(['B'],0,-1),NEUTRAL],config);
 const hits=[];for(let i=0;i<65;i++)hits.push(...step(state,[NEUTRAL,NEUTRAL],config));
 assert.equal(hits.some(e=>e.kind==='hit'),false,'outside circle despite overlapping bounding square');
});

const rice=whale.fighter.actions.find(a=>a.id==='rice').entities[0];
test('every fighter is rooted by grounded enemy rice across both dash directions and swept fast movement',()=>{
 for(const {fighter}of roster)for(const seat of [0,1])for(const direction of [-1,1])for(const fast of [false,true]){
  const defs=[whale.fighter,whale.fighter];defs[seat]=fast?{...fighter,dash:240}:fighter;
  const {state,config}=fixture(defs),actor=state.fighters[seat],owner=1-seat;
  actor.x=1800;actor.facing=direction;state.fighters[owner].x=actor.x-direction*900;
  if(fighter.id==='frog')actor.ascendUntil=1000;
  const x=actor.x+direction*110;
  state.entities=[{id:1,owner,slot:'B',definition:rice,x,y:arena.floor-5,vx:0,vy:0,facing:direction,age:20,grounded:true,support:'floor'}];
  const inputs=[NEUTRAL,NEUTRAL];inputs[seat]=command(['dash'],direction);
  step(state,inputs,config);for(let i=0;i<8&&!actor.bindUntil;i++)step(state,[NEUTRAL,NEUTRAL],config);
  const label=fighter.id+' / '+seat+' / '+direction+' / '+fast;
  assert.equal(actor.bindUntil-state.arenaFrame,WHALE_RULES.bind,label);assert.equal(actor.hp,1000,label);
  assert.equal(actor.dash,0,label);assert.equal(actor.dashActive,false,label);
  assert.ok((actor.x-x)*direction<45,label+' stops at contact rather than tunnelling');
  const stopped=actor.x;for(let i=0;i<10;i++)step(state,inputs,config);assert.equal(actor.x,stopped,label);
 }
});

test('dash can be hit by airborne rice while a high air dash avoids floor rice',()=>{
 for(const airborne of [false,true]){
  const {state,config}=fixture([whale.fighter,frog.fighter]),actor=state.fighters[1];actor.x=1800;
  if(!airborne){actor.y=500;actor.ground=null;}
  state.entities=[{id:1,owner:0,slot:'B',definition:rice,x:1800,y:airborne?730:795,vx:0,vy:0,facing:1,age:20,grounded:!airborne,support:!airborne?'floor':undefined}];
  step(state,[NEUTRAL,command(['dash'],1)],config);
  if(airborne){assert.ok(actor.bindUntil>state.arenaFrame);assert.ok(actor.hp<1000);}
  else {assert.equal(actor.bindUntil,undefined);assert.equal(actor.hp,1000);}
 }
});
