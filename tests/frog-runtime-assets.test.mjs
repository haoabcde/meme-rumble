import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
test('Whale and Frog actual runtime pose banks preserve the user-approved 3232cb4 drawings',async()=>{
 const inventory=JSON.parse(await readFile('tests/fixtures/角色定稿图集_20261127.json','utf8'));
 for(const asset of inventory.banks){
  const renderer=await readFile(asset.renderer,'utf8');
  assert.ok(renderer.includes("import "+asset.variable+" from '../../"+asset.source+"'"),asset.renderer+':'+asset.variable);
  assert.equal(createHash('sha256').update(await readFile(asset.source)).digest('hex'),asset.sha256,asset.source);
 }
});
