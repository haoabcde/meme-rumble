import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const out = new URL('../../deliverables/香蕉猫与咕咕嘎嘎角色交付_20261129/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('技能清单.json', out), 'utf8'));
const audit = JSON.parse(await readFile(new URL('录制与文件校验.json', out), 'utf8'));
assert.deepEqual(manifest.characters.map(c => c.id), ['banana', 'gaga']);
const cards = manifest.characters.flatMap(c => c.skills);
const ids = new Set();
assert.equal(cards.length, 36);

const ff = process.env.GUIDE_FFMPEG ?? 'C:/Users/LL/ffmpeg/bin/ffmpeg.exe';
let bytes = 0;
const reports = [];

for (const s of cards) {
  assert.ok(!ids.has(s.id));
  ids.add(s.id);
  assert.ok(s.p1 && s.p2 && s.description && s.command);
  for (const p of [s.video, s.poster]) {
    assert.ok(!p.startsWith('/') && !p.split('/').includes('..'));
    assert.ok((await stat(new URL(p, out))).size > 1000);
  }
  const a = audit.clips.find(c => c.id === s.id);
  const buffer = await readFile(new URL(s.video, out));
  bytes += buffer.length;
  assert.equal(createHash('sha256').update(buffer).digest('hex'), a.sha256);

  const decoded = spawnSync(ff, [
    '-hide_banner', '-v', 'error', '-progress', 'pipe:1', '-nostats',
    '-i', fileURLToPath(new URL(s.video, out)), '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-'
  ], { encoding: 'utf8' });
  assert.equal(decoded.status, 0, decoded.stderr);
  assert.equal(decoded.stderr.trim(), '');

  if (s.recording.sourceLogicalFps) {
    assert.equal(s.recording.width, 1920);
    assert.equal(s.recording.height, 1080);
    assert.equal(s.recording.sourceLogicalFps, 60);
    assert.equal(a.frameExport.frames, s.recording.sourceFrames);
    assert.deepEqual(a.events, a.frameExport.events);
    const count = Number([...decoded.stdout.matchAll(/^frame=(\d+)$/gm)].at(-1)?.[1]);
    assert.equal(count, s.recording.sourceFrames, 'decoded frame count ' + s.id);
  }
  reports.push({
    id: s.id,
    decoded: true,
    width: s.recording.width,
    height: s.recording.height,
    logicalFps: s.recording.sourceLogicalFps ?? null,
    measuredFps: s.recording.measuredFps ?? null
  });
}

const clipEvents = id => audit.clips.find(c => c.id === id).events;
const hitCount = id => clipEvents(id).filter(e => e.kind === 'hit' && e.source === 0).length;
const hitSum = id => clipEvents(id).filter(e => e.kind === 'hit' && e.source === 0).reduce((v, e) => v + e.damage, 0);

assert.equal(hitCount('banana.combo'), 4);
assert.equal(hitSum('banana.lift'), 85);
assert.ok(clipEvents('banana.slide').some(e => e.kind === 'break'));
assert.equal(hitSum('banana.air'), 40);
assert.ok(hitCount('banana.pressure') >= 2);
assert.equal(hitSum('banana.air-tear'), 72);
assert.ok(hitCount('banana.air-pressure') >= 1);
assert.equal(hitSum('banana.uppercut'), 112);
assert.equal(hitSum('banana.burst'), 96);
assert.equal(hitSum('banana.wave'), 140);
assert.ok(clipEvents('banana.jo-awaken').some(e => e.kind === 'jo-shatter'));
assert.equal(hitCount('banana.jo-combo'), 10);
assert.equal(hitSum('banana.jo-lift'), 92);
assert.ok(clipEvents('banana.jo-slide').some(e => e.kind === 'break'));
assert.equal(hitSum('banana.jo-air-dive'), 96);
assert.ok(clipEvents('banana.jo-sheer-heart').some(e => e.kind === 'kq-detonate'));
assert.equal(hitCount('banana.jo-anti-air'), 3);
assert.ok(clipEvents('banana.jo-kq-bomb').some(e => e.kind === 'kq-plant'));
assert.ok(clipEvents('banana.jo-kq-detonate').some(e => e.kind === 'kq-detonate'));
assert.ok(clipEvents('banana.the-world').some(e => e.kind === 'time-stop-release'));
assert.equal(hitSum('banana.the-world'), 275);

assert.equal(hitCount('gaga.combo'), 5);
assert.equal(hitSum('gaga.lift'), 95);
assert.ok(clipEvents('gaga.slide').some(e => e.kind === 'break'));
assert.equal(hitSum('gaga.air'), 43);
assert.ok(clipEvents('gaga.sword-slash').some(e => e.kind === 'crystal-plant'));
assert.ok(clipEvents('gaga.sword-rise').some(e => e.kind === 'crystal-shatter'));
assert.equal(hitSum('gaga.ground-throw'), 74);
assert.equal(hitSum('gaga.air-throw'), 110);
assert.equal(hitSum('gaga.air-dive'), 94);
assert.ok(clipEvents('gaga.turret').some(e => e.kind === 'turret-fire'));
assert.ok(clipEvents('gaga.howitzer').some(e => e.kind === 'turret-fire'));
assert.ok(clipEvents('gaga.overclock').some(e => e.kind === 'pylon-plant'));
assert.ok(clipEvents('gaga.overclock').filter(e => e.kind === 'turret-fire').length >= 3);
assert.ok(clipEvents('gaga.xiranite-guard').some(e => e.kind === 'parry'));
assert.equal(hitSum('gaga.xiranite-guard'), 118);
assert.ok(clipEvents('gaga.ultimate').some(e => e.kind === 'summon-impact'));
assert.equal(hitSum('gaga.ultimate'), 320);
assert.equal(hitSum('gaga.cannon'), 116);

const result = {
  passed: true,
  characters: 2,
  clips: cards.length,
  posters: cards.length,
  totalVideoBytes: bytes,
  allVideoAndAudioDecoded: true,
  sourceFrameExports: reports.every(r => r.logicalFps === 60),
  checks: reports
};
await writeFile(new URL('素材验收.json', out), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
