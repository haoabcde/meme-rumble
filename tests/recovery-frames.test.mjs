import test from 'node:test';
import assert from 'node:assert/strict';
import { recoveryFrameMix, recoveryFrameIndex } from '../src/web/recovery-frames.mjs';
import { removeTinyComponents } from '../src/web/sprite-cleanup.mjs';

test('authored recovery poses progress from recoil through fall, ground and stand', () => {
 assert.deepEqual(recoveryFrameMix('fall', -10, 0, 0), {from:0,to:1,mix:0});
 assert.deepEqual(recoveryFrameMix('fall', 12, 0, 0), {from:0,to:1,mix:1});
 assert.deepEqual(recoveryFrameMix('down', 0, 0, 0), {from:1,to:2,mix:0});
 assert.deepEqual(recoveryFrameMix('down', 0, 6, 0), {from:1,to:2,mix:1});
 assert.deepEqual(recoveryFrameMix('rise', 0, 30, .55), {from:3,to:4,mix:0});
 assert.deepEqual(recoveryFrameMix('rise', 0, 30, 1), {from:3,to:4,mix:1});
 assert.deepEqual([recoveryFrameIndex('fall',-10,0,0),recoveryFrameIndex('fall',12,0,0),
  recoveryFrameIndex('down',0,6,0),recoveryFrameIndex('rise',0,30,.5),recoveryFrameIndex('rise',0,30,1)], [0,1,2,3,4]);
});

test('cleanup removes speckles while retaining separate large details', () => {
 const width=64,height=64,pixels=new Uint8ClampedArray(width*height*4);
 const rectangle=(x,y,w,h)=>{for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++)pixels[(yy*width+xx)*4+3]=255;};
 rectangle(4,20,30,30); rectangle(36,3,12,8); rectangle(60,60,1,1);
 removeTinyComponents(pixels,width,height);
 assert.equal(pixels[(20*width+4)*4+3],255);
 assert.equal(pixels[(3*width+36)*4+3],255);
 assert.equal(pixels[(60*width+60)*4+3],0);
});
