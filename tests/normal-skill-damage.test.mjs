import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch,step} from '../dist/core/match.js';
import {whale} from '../dist/content/fighters/whale.js';
import {frog} from '../dist/content/fighters/frog.js';
import {banana} from '../dist/content/fighters/banana.js';
import {gaga} from '../dist/content/fighters/gaga.js';
import {rules,testFighter} from '../dist/content/demo.js';
import {arenas} from '../dist/content/arenas.js';
import {NEUTRAL} from '../dist/core/types.js';

function simulate(fighter, inputs, distance=100) {
  const arena={...arenas[0],width:2200,height:1000,left:100,right:2100,floor:800,spawn:[600,600+distance],platforms:[]};
  const config={rules,arena,fighters:[fighter.fighter,testFighter],training:true};
  const state=createMatch(config); state.phase='fight'; state.phaseTicks=0;
  const hits=[];
  for(let frame=0;frame<200;frame++) {
    for(const e of step(state,[inputs(frame),NEUTRAL],config)) if(e.kind==='hit'&&e.source===0) hits.push(e);
  }
  return {hits,state};
}

test('team-tuned Banana and Gaga sustained basic attacks stay within their damage budget',()=>{
  for(const fighter of [banana,gaga]) {
    const {hits,state}=simulate(fighter,frame=>({...NEUTRAL,pressed:frame%18===0?['A']:[]}));
    assert.ok(hits.length>=3,`${fighter.fighter.id} landed ${hits.length} hits`);
    assert.ok(1000-state.fighters[1].hp<=260,`${fighter.fighter.id} basic attack damage exceeded budget`);
  }
});

test('authored Whale and Frog keep fixed equal-per-stage damage through combo scaling',()=>{
  for(const fighter of [whale,frog]) {
    const action=fighter.fighter.actions.find(a=>a.id==='common-jab');
    assert.equal(action.fixedDamage,true);
    const {hits}=simulate(fighter,frame=>({...NEUTRAL,pressed:frame%18===0?['A']:[]}));
    assert.equal(hits[1].amount,hits[0].amount);
  }
});

test('both restored tornado variants deal authored damage through skill two',()=>{
  const damage=(key,y)=>simulate(whale,frame=>frame===0?{...NEUTRAL,pressed:[key],y}:NEUTRAL,220).hits[0]?.amount;
  assert.equal(damage('C',0),30);
  assert.equal(damage('C',-1),30);
});
