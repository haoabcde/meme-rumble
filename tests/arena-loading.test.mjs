import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { basename } from 'node:path';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import { prepareArenaArt } from './src/web/illustrated-arenas.ts';
    import { arenas } from './src/content/arenas.ts';
    globalThis.prepareArenaArt = prepareArenaArt;
    globalThis.arenas = arenas;
  ` },
  bundle: true, write: false, format: 'iife',
  loader: { '.webp': 'file', '.png': 'file' },
  outdir: 'unused', assetNames: '[name]'
});
const source = outputFiles.find(file => file.path.endsWith('.js')).text;

function fixture() {
  const requests = [];
  const context = {
    Blob, URL, AbortController, setTimeout, clearTimeout,
    fetch: async url => { requests.push(basename(url)); return new Response(new Uint8Array([1])); },
    Image: class { naturalWidth = 1; naturalHeight = 1; async decode() {} },
    __FIGHTER_IMAGES__: new Proxy({}, { get: (_, name) => 'fighter/' + name })
  };
  vm.runInNewContext(source, context);
  assert.deepEqual(requests, []);
  return { ...context, requests };
}

test('each official stage prepares its illustrated layers and applicable moving platform only', async () => {
  const expected = {
    'dorm-roof': ['dorm-rooftop-v2.webp', 'sky-dorm-v1.webp'],
    harbor: ['harbor-illustrated.webp', 'sky-harbor-v1.webp', 'harbor-props.webp'],
    'star-station': ['station-wide-v2.webp', 'sky-station-v1.webp', 'station-kit.webp'],
    'mist-street': ['mist-street-reference.webp', 'sky-mist-v1.webp', 'ground-mist-v1.webp'],
    'layered-street': ['layered-street-high.webp', 'sky-layered-v1.webp', 'ground-layered-v1.webp', 'layered-tree-repair-v1.webp'],
    'spring-village': ['village-selected.webp', 'sky-village-v1.webp', 'ground-village-v1.webp', 'village-tree-repair-v1.webp'],
    'broadcast-ring': ['broadcast-long-master.webp']
  };
  for (const [id, files] of Object.entries(expected)) {
    const { prepareArenaArt, requests } = fixture();
    await prepareArenaArt(id);
    assert.deepEqual(requests.sort(), files.sort(), id);
  }
});

test('legacy and modified demo layouts prepare only their fallback art', async () => {
  const { prepareArenaArt, arenas, requests } = fixture();
  await prepareArenaArt('night-court');
  assert.deepEqual(requests.sort(), ['court-bg.webp', 'court-kit.webp']);
  requests.length = 0;
  const dorm = arenas.find(arena => arena.id === 'dorm-roof');
  await prepareArenaArt({ ...dorm, platforms: [] });
  assert.deepEqual(requests.sort(), ['dorm-bg.webp', 'dorm-campus-dusk.webp', 'dorm-kit.webp']);
  requests.length = 0;
  await prepareArenaArt({ ...dorm, id: 'guest-demo', theme: 'broadcast' });
  assert.deepEqual(requests.sort(), ['banana-arcade-actions.webp', 'broadcast-kit.webp', 'gaga-portrait.webp', 'scenes.png']);
});
