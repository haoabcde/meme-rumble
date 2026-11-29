import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { listSoundBank } from '../scripts/sound-bank.mjs';

test('standalone bundle embeds every common sound and music track as a playable audio data URL', async () => {
  const root = new URL('../', import.meta.url);
  const bundle = await readFile(new URL('dist/game.bundle.js', root), 'utf8');
  for (const bank of ['gaga', 'banana', 'bgm']) {
    const entries = await listSoundBank(root, 'assets/audio/' + bank + '/', ['.wav', '.mp3']);
    assert.ok(entries.length > 0);
    for (const [key, file, path] of entries) {
      const mime = file.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
      const data = await readFile(path);
      const url = 'data:' + mime + ';base64,' + data.toString('base64');
      assert.ok(bundle.includes(JSON.stringify(url)), bank + '/' + key);
    }
  }
});
