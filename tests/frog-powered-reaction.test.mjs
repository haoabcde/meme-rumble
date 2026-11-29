import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {frogPoweredReaction,frogPoweredGroundOffset} from '../src/web/frog-powered-reaction.mjs';

const fighter = () => ({hp:1000,ground:'floor',facing:1,hitstun:0,recovery:null});
const sample = (f, frame) => frogPoweredReaction(f, {arenaFrame:frame});
const close = (a, b) => assert.ok(Math.abs(a-b)<1e-9, `${a} differs from ${b}`);

test('airborne hit settles progressively on landing and returns upright on rise', () => {
 const f = {...fighter(),ground:null,launched:true,poseEvent:{kind:'launch',tick:0}};
 const airborne = sample(f, 8);
 f.ground='floor'; f.launched=false;
 f.recovery={phase:'down',remaining:30}; f.poseEvent={kind:'knockdown',tick:8};
 const landing=sample(f,8), halfway=sample(f,12), down=sample(f,16);
 close(airborne.angle,landing.angle);
 assert.ok(landing.angle>halfway.angle && halfway.angle>down.angle);
 assert.ok(landing.y>halfway.y && halfway.y>down.y);
 f.recovery={phase:'rise',remaining:18}; f.poseEvent={kind:'rise',tick:38};
 const rise=sample(f,38), midpoint=sample(f,44), standing=sample(f,50);
 close(rise.angle,down.angle); close(rise.y,down.y);
 assert.ok(rise.angle<midpoint.angle && midpoint.angle<standing.angle);
 close(standing.angle,0); close(standing.y,0);
});

test('KO uses the same empowered reaction through airborne and landed states', async () => {
 const living={...fighter(),ground:null,launched:true,poseEvent:{kind:'launch',tick:10}};
 const ko={...living,hp:0};
 assert.deepEqual(sample(ko,18),sample(living,18));
 living.ground=ko.ground='floor'; living.launched=ko.launched=false;
 living.recovery={phase:'down',remaining:30};
 living.poseEvent=ko.poseEvent={kind:'knockdown',tick:18};
 for(const frame of [18,22,26]) assert.deepEqual(sample(ko,frame),sample(living,frame));
 // The powered drawing path must remain active when HP reaches zero.
 const art=await readFile(new URL('../src/web/frog-art.ts',import.meta.url),'utf8');
 assert.match(art,/motion\.bank==='scene'&&!f\.recovery&&!f\.launched&&f\.hp>0/);
 assert.match(art,/else actorImage\(g,angels\[0\],164,y\)/);
});

test('opposite facing mirrors the same local reaction around the actor', () => {
 const f={...fighter(),recovery:{phase:'down',remaining:20},poseEvent:{kind:'knockdown',tick:0}};
 const right=sample({...f,facing:1},4), left=sample({...f,facing:-1},4);
 assert.deepEqual(left,right);
 // A point above the sprite pivot, after the renderer's horizontal mirror.
 const x=Math.sin(right.angle)*100, y=-Math.cos(right.angle)*100+right.y;
 const mirroredX=-Math.sin(left.angle)*100, mirroredY=-Math.cos(left.angle)*100+left.y;
 close(x,-mirroredX); close(y,mirroredY);
});

test('a frozen simulation frame freezes the pose; advancing it resumes the transition', () => {
 const f={...fighter(),recovery:{phase:'down',remaining:20},poseEvent:{kind:'knockdown',tick:10}};
 const frozen=sample(f,14);
 for(let render=0;render<10;render++) assert.deepEqual(sample(f,14),frozen);
 assert.notDeepEqual(sample(f,15),frozen);
});

test('grounded silhouette stays above the floor and settles onto it for both facings', () => {
 // An asymmetric lower silhouette exercises the rotation and the horizontal mirror.
 const points=[[-70,-100],[-62,-20],[10,-18],[62,-38],[70,-110]];
 for(const facing of [1,-1]){
  const f={...fighter(),facing,recovery:{phase:'down',remaining:30},poseEvent:{kind:'knockdown',tick:10}};
  const bottom=frame=>{
   const pose=sample(f,frame),offset=frogPoweredGroundOffset(f,{arenaFrame:frame},pose,points);
   return pose.y+offset+Math.max(...points.map(([x,y])=>x*Math.sin(pose.angle)+y*Math.cos(pose.angle)));
  };
  for(let frame=10;frame<=18;frame++) assert.ok(bottom(frame)<=1e-9);
  close(bottom(18),0);
  f.recovery={phase:'rise',remaining:18}; f.poseEvent={kind:'rise',tick:40};
  close(bottom(40),0);
  for(let frame=40;frame<=52;frame++) assert.ok(bottom(frame)<=1e-9);
 }
});
