import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch,step} from '../dist/core/match.js';
import {frog} from '../dist/content/fighters/frog.js';
import {banana} from '../dist/content/fighters/banana.js';
import {rules} from '../dist/content/demo.js';
import {arenas} from '../dist/content/arenas.js';
import {NEUTRAL} from '../dist/core/types.js';

const ultimate={...NEUTRAL,pressed:['ULT']};

test('near simultaneous Frog and Banana entrances do not overlap or leave the battle paused',()=>{
  for(const frogSeat of [0,1]) for(const delay of [0,1,2,3,4,5,6,7,10]) {
    const config={arena:arenas[0],rules,fighters:frogSeat===0?[frog.fighter,banana.fighter]:[banana.fighter,frog.fighter],training:true};
    const state=createMatch(config);state.phase='fight';state.fighters.forEach(f=>{f.energy=300});
    let starts=0,cutins=0,played=0,lastArena=0;
    for(let frame=0;frame<260;frame++) {
      const commands=[NEUTRAL,NEUTRAL];
      if(frame===0)commands[1-frogSeat]=ultimate;
      if(frame===delay)commands[frogSeat]=ultimate;
      const events=step(state,commands,config);
      starts+=events.filter(e=>e.kind==='ultimate').length;
      if(state.cutIn)cutins++;
      if(state.arenaFrame>lastArena)played++;
      lastArena=state.arenaFrame;
      assert.ok(!(state.cutIn&&state.fighters[frogSeat].attack?.id==='frog-ascend'),`overlapping cutins at delay ${delay}`);
    }
    assert.ok(starts<=1,`two exclusive ultimates started at delay ${delay}`);
    assert.ok(cutins<=60,`cutin failed to finish at delay ${delay}`);
    assert.ok(played>150,`battle failed to resume at delay ${delay}`);
    assert.equal(state.cutIn,undefined);
  }
});

test('a real room keeps sending playable snapshots after near-simultaneous ultimates', {timeout: 12000}, async t => {
  const {mkdtemp, cp, readFile, writeFile, symlink, rm} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  const {join, resolve} = await import('node:path');
  const {spawn} = await import('node:child_process');
  const {createServer} = await import('node:net');
  const {once} = await import('node:events');
  const {default:WebSocket} = await import('ws');
  const root=await mkdtemp(join(tmpdir(),'meme-ultimate-room-'));
  let server;
  const peers=[];
  t.after(async()=>{
    for(const p of peers)p.socket.terminate();
    if(server&&server.exitCode===null&&server.signalCode===null){
      server.kill();
      await Promise.race([once(server,'exit'),new Promise(r=>setTimeout(r,2000))]);
    }
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});
  });
  await cp(resolve('scripts'),join(root,'scripts'),{recursive:true});
  const linkType=process.platform==='win32'?'junction':'dir';
  await symlink(resolve('dist'),join(root,'dist'),linkType);
  await symlink(resolve('node_modules'),join(root,'node_modules'),linkType);
  await writeFile(join(root,'package.json'),'{"type":"module"}');
  const path=join(root,'scripts/serve-online.mjs');
  const original=await readFile(path,'utf8');
  const marker='  const state = relay?.state ?? createMatch(config);';
  assert.ok(original.includes(marker));
  // Test-only server fixture: start the real room with enough energy to exercise the race.
  await writeFile(path,original.replace(marker,marker+"\n  state.phase = 'fight'; state.phaseTicks = 0; state.fighters.forEach(f => { f.energy = 300; });"));
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(r=>probe.close(r));
  server=spawn(process.execPath,[path],{cwd:root,env:{...process.env,ONLINE_PORT:String(port),ONLINE_HOST:'127.0.0.1',ONLINE_ORIGINS:'',ONLINE_STATIC:'0'},stdio:['ignore','pipe','pipe']});
  let output='';server.stdout.on('data',chunk=>output+=chunk);
  const wait=async predicate=>{for(let i=0;i<400;i++){const value=predicate();if(value)return value;await new Promise(r=>setTimeout(r,10));}throw Error('timed out waiting for room');};
  await wait(()=>output.includes('联机服务'));
  for(let i=0;i<2;i++){
    const socket=new WebSocket(`ws://127.0.0.1:${port}/match`,{origin:'http://localhost'});
    const peer={socket,messages:[],send:data=>socket.send(JSON.stringify(data))};
    socket.on('message',bytes=>peer.messages.push(JSON.parse(bytes)));peers.push(peer);await once(socket,'open');
  }
  const build=(await readFile(resolve('dist/online-version.txt'),'utf8')).trim();
  peers[0].send({type:'create',build});const {code}=await wait(()=>peers[0].messages.find(m=>m.type==='waiting'));
  peers[1].send({type:'join',code,build});await wait(()=>peers[1].messages.find(m=>m.type==='lobby'));
  for(const [i,p] of peers.entries())p.send({type:'select',lineup:[i?'banana':'frog',null],ready:true,revision:1});
  await wait(()=>peers[0].messages.find(m=>m.type==='lobby'&&m.ready.every(Boolean)));
  peers[0].send({type:'start'});
  for (const peer of peers) {
    const lobby = await wait(() => peer.messages.find(message => message.type === 'lobby' && message.preparation));
    peer.send({ type: 'asset-status', id: lobby.preparation.id, status: 'ready' });
  }
  await wait(()=>peers[1].messages.find(m=>m.type==='frame'&&m.state.phase==='fight'));
  peers[1].send({type:'input',input:{x:0,y:0,pressed:['ULT']}});
  await new Promise(r=>setTimeout(r,35));
  peers[0].send({type:'input',input:{x:0,y:0,pressed:['ULT']}});
  const first=await wait(()=>peers[0].messages.find(m=>m.type==='frame'&&m.events.some(e=>e.kind==='ultimate')));
  const after=await wait(()=>peers[0].messages.find(m=>m.type==='frame'&&m.state.arenaFrame>first.state.arenaFrame+90));
  assert.equal(after.state.cutIn,undefined);
  assert.ok(peers[1].messages.some(m=>m.type==='frame'&&m.state.arenaFrame>=after.state.arenaFrame-5));
  assert.equal(peers[0].socket.readyState,WebSocket.OPEN);
  assert.equal(peers[1].socket.readyState,WebSocket.OPEN);
});
