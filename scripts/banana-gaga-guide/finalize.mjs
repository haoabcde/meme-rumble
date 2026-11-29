import { readFile, writeFile, mkdir, stat, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { skills, characters, commonControls, revisions } from './catalog.mjs';
import { roster } from '../../dist/content/roster.js';

const root = new URL('../../', import.meta.url);
const out = new URL('deliverables/香蕉猫与咕咕嘎嘎角色交付_20261129/', root);
const raw = new URL('output/香蕉猫与咕咕嘎嘎录制_20261129/', root);
const hd = new URL('output/香蕉猫与咕咕嘎嘎高清_20261129/', root);
const ff = process.env.GUIDE_FFMPEG ?? 'C:/Users/LL/ffmpeg/bin/ffmpeg.exe';
const hq = process.argv.includes('--hd');

const manifest = {
  schemaVersion: 1,
  title: '香蕉猫与咕咕嘎嘎技能说明',
  date: '2026-11-29',
  source: {
    revision: revisions.baseline,
    branch: revisions.branch,
    scope: ['banana', 'gaga'],
    map: 'harbor',
    speed: 1,
    note: '基于最新主线 origin/main (4bc60dc) 录制，补充香蕉猫与咕咕嘎嘎双角色技能素材。'
  },
  commonControls,
  characters: characters.map(c => ({ ...c, skills: [] }))
};

function run(args) {
  const r = spawnSync(ff, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw Error(r.stderr);
}

function posterTime(s, stats) {
  const hit = stats.events.filter(e => e.kind === 'hit' && e.source === 0 && (e.damage ?? 0) > 0).at(-1);
  const parry = stats.events.find(e => e.kind === 'parry');
  if (s.scenario === 'jo-awaken') return 1.5;
  if (s.scenario === 'the-world') return 2.8;
  if (s.scenario === 'ultimate' && s.character === 'gaga') return 1.85;
  if (s.scenario === 'cry') return 1.1;
  if (s.scenario === 'jo-sheer-heart') return 2.1;
  if (s.scenario === 'overclock') return 2.0;
  if (s.scenario === 'turret' || s.scenario === 'howitzer') return 2.6;
  if (parry) return parry.tick / 60 + 0.14;
  if (hit) return Math.min(s.seconds - 0.15, hit.tick / 60 + 0.04);
  return 0.65;
}

const audit = [];
for (const s of skills) {
  const owner = manifest.characters.find(c => c.id === s.character);
  const n = String(owner.skills.length + 1).padStart(2, '0');
  const base = n + '_' + s.name;
  const video = 'videos/' + owner.name + '/' + base + '.mp4';
  const poster = 'posters/' + owner.name + '/' + base + '.jpg';
  await mkdir(new URL('videos/' + owner.name + '/', out), { recursive: true });
  await mkdir(new URL('posters/' + owner.name + '/', out), { recursive: true });

  const input = new URL(s.id + '.webm', raw);
  const stats = JSON.parse(await readFile(new URL(s.id + '.json', raw), 'utf8'));
  const hdStats = hq ? JSON.parse(await readFile(new URL(s.id + '.json', hd), 'utf8')) : undefined;

  if (hq) {
    if (JSON.stringify(stats.events) !== JSON.stringify(hdStats.events)) {
      throw Error('高清导出与原实机事件不符 ' + s.id);
    }
    await copyFile(new URL(s.id + '.mp4', hd), new URL(video, out));
  } else if (!process.argv.includes('--posters-only')) {
    run([
      '-i', fileURLToPath(input), '-map', '0:v:0', '-map', '0:a:0',
      '-vf', 'fps=60', '-c:v', 'h264_nvenc', '-b:v', '2400k', '-maxrate', '4000k', '-bufsize', '8000k',
      '-pix_fmt', 'yuv420p', '-fps_mode', 'cfr', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
      fileURLToPath(new URL(video, out))
    ]);
  }

  const at = posterTime(s, stats);
  run(['-ss', String(at), '-i', fileURLToPath(new URL(video, out)), '-frames:v', '1', '-q:v', '3', fileURLToPath(new URL(poster, out))]);

  const actionDefs = roster.find(r => r.fighter.id === s.character).fighter.actions;
  const card = {
    ...s,
    video,
    poster,
    recording: hq
      ? {
          width: 1920,
          height: 1080,
          encodedFps: 60,
          sourceLogicalFps: 60,
          sourceFrames: hdStats.frames,
          seconds: s.seconds,
          hasAudio: true,
          method: '从主线场景逐帧PNG直出，H.264 高画质单次编码；较近取景，原实机声音'
        }
      : {
          width: 1280,
          height: 720,
          encodedFps: 60,
          measuredFps: Math.round(stats.fps * 10) / 10,
          wallSeconds: Math.round(stats.wallSeconds * 100) / 100,
          hasAudio: true
        },
    actions: (s.actionIds ?? []).map(id => {
      const a = actionDefs.find(act => act.id === id);
      if (!a) throw Error('unknown action ' + id);
      return {
        id: a.id,
        slot: a.slot,
        posture: a.posture,
        direction: a.direction ?? null,
        startup: a.startup,
        active: a.active,
        recovery: a.recovery,
        damage: a.damage ?? null,
        chainAfter: a.chain?.open ?? a.chainAfter ?? null
      };
    })
  };
  delete card.scenario;
  delete card.seconds;
  owner.skills.push(card);

  audit.push({
    ...stats,
    ...(hq ? { frameExport: hdStats } : {}),
    video,
    bytes: (await stat(new URL(video, out))).size,
    sha256: createHash('sha256').update(await readFile(new URL(video, out))).digest('hex')
  });
  console.log('exported', s.id);
}

await writeFile(new URL('技能清单.json', out), JSON.stringify(manifest, null, 2) + '\n');
await writeFile(new URL('录制与文件校验.json', out), JSON.stringify({
  revisions,
  recordingMethod: hq
    ? '最新主线场景每逻辑帧以PNG直接送入一次H.264高画质编码，1920×1080较近取景，60帧正常速度；音轨复用此前实机录制，事件逐帧一致。'
    : '实时canvas.captureStream(60)与游戏声音总线；正常速度、固定演示初始状态；H.264/AAC转码，不加速、不生成补帧。',
  clips: audit
}, null, 2) + '\n');

let md = '# 香蕉猫与咕咕嘎嘎玩家技能说明\n\n以下为基于主线 `4bc60dc` 的默认按键。P2 使用数字小键盘：1 普攻、2 跳跃、3 冲刺、4 进攻技、5 特色技、6 大招。若修改键位，以游戏设置为准。方向＋技能表示先按住方向，再按技能键。跳跃与向上方向是两个不同按键。普通技能不消耗大招气，仍受起手、收招、眼泪或冷却限制。\n\n## 通用操作\n\n| 操作 | P1 | P2 |\n| --- | --- | --- |\n' +
  commonControls.map(r => `| ${r.name} | ${r.p1} | ${r.p2} |`).join('\n') + '\n';

for (const c of manifest.characters) {
  md += '\n## ' + c.name + '\n\n' + c.tagline + '\n';
  for (const s of c.skills) {
    md += '\n### ' + s.name + '\n\n' +
      'P1：' + s.p1 + '。P2：' + s.p2 + '。' + (s.cost ? '消耗：' + s.cost + '。' : '') + '\n\n' +
      s.description + '\n\n' +
      (s.tips?.length ? s.tips.join(' ') + '\n\n' : '') +
      '[观看演示](' + s.video + ')\n';
  }
}
await writeFile(new URL('玩家技能说明.md', out), md);

const data = JSON.stringify(manifest).replace(/</g, '\\u003c');
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>香蕉猫与咕咕嘎嘎 · 技能说明</title><style>*{box-sizing:border-box}body{margin:0;color:#dfeaf4;background:#0d1420;font:16px/1.7 Microsoft YaHei,sans-serif}main{max-width:1380px;margin:auto;padding:26px}h1{font-size:28px;margin:0}p{margin:8px 0;color:#b1c4d3}button{border:1px solid #405c71;border-radius:7px;color:#dfeaf4;background:#1c2a3a;padding:10px 16px;cursor:pointer;font:inherit}button[aria-pressed=true]{background:#235571;border-color:#83d8ed}nav{display:flex;gap:10px;margin:20px 0}.layout{display:grid;grid-template-columns:280px 1fr;gap:24px}aside{display:flex;flex-direction:column;gap:8px;max-height:740px;overflow:auto}aside button{text-align:left}small{display:block;color:#99b0c3}article{padding:22px;background:#152130;border:1px solid #2e4256;border-radius:12px}h2{margin:0 0 12px;font-size:23px}video{display:block;width:100%;image-rendering:pixelated;aspect-ratio:16/9;background:#060a10;border-radius:8px}#keys{color:#cce7ff;margin:16px 0}#description{color:#e1ebf2}#tips{color:#a9bccb}details{border-top:1px solid #324558;margin-top:20px;padding-top:14px}table{width:100%;border-collapse:collapse}td,th{padding:8px;text-align:left;border-bottom:1px solid #2a3e50}a{color:#91d9ed}.foot{font-size:13px;margin-top:24px}@media(max-width:850px){main{padding:16px}.layout{grid-template-columns:1fr}aside{max-height:240px}article{padding:14px}}</style><main><h1>操作说明 · 香蕉猫与咕咕嘎嘎</h1><p>选择角色和招式，查看释放方式、技能效果与正常速度技能短片。</p><nav id="characters"></nav><div class="layout"><aside id="skills" aria-label="技能列表"></aside><article><h2 id="name"></h2><video id="video" controls muted playsinline preload="metadata" aria-label="技能演示视频"></video><p id="keys"></p><p id="description"></p><ul id="tips"></ul><p><a id="download">单独打开本段视频</a></p></article></div><details><summary>通用操作与按键说明</summary><table><thead><tr><th>操作</th><th>P1</th><th>P2</th></tr></thead><tbody id="controls"></tbody></table><p>P2 使用数字小键盘：1 普攻、2 跳跃、3 冲刺、4 进攻技、5 特色技、6 大招。方向键与跳跃键分开。组合技先按住方向，再按技能；改键后按游戏实际绑定显示。</p></details><p class="foot">主线 4bc60dc 双角色技能素材预览，默认静音，需声音时打开视频音量。与“大肥鱼与奶蛙角色交付_20261126”配套补齐四角色。</p></main><script>const data=${data};let selected;const $=s=>document.querySelector(s);function show(s){selected=s;$('#name').textContent=s.name;const v=$('#video');v.pause();v.src=s.video;v.poster=s.poster;v.load();$('#keys').textContent='P1：'+s.p1+'　｜　P2：'+s.p2+(s.cost?'　｜　'+s.cost:'');$('#description').textContent=s.description;$('#tips').replaceChildren(...(s.tips??[]).map(t=>{const li=document.createElement('li');li.textContent=t;return li}));$('#download').href=s.video;document.querySelectorAll('[data-skill]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.skill===s.id)));}function select(c){document.querySelectorAll('[data-character]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.character===c.id)));$('#skills').replaceChildren(...c.skills.map(s=>{const b=document.createElement('button');b.dataset.skill=s.id;b.textContent=s.name;const small=document.createElement('small');small.textContent=s.category;b.append(small);b.onclick=()=>show(s);return b}));show(c.skills[0]);}data.characters.forEach(c=>{const b=document.createElement('button');b.textContent=c.name;b.dataset.character=c.id;b.onclick=()=>select(c);$('#characters').append(b)});data.commonControls.forEach(r=>{const tr=document.createElement('tr');for(const text of [r.name,r.p1,r.p2]){const td=document.createElement('td');td.textContent=text;tr.append(td)}$('#controls').append(tr)});select(data.characters[0]);</script></html>`;
await writeFile(new URL('index.html', out), html);
console.log('finished', skills.length, 'clips');
