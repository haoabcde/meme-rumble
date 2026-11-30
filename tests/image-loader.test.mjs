import test from 'node:test';
import assert from 'node:assert/strict';
import { assetImage, decodeImage, trackImageLoads } from '../dist/web/image-loader.js';

class ImageFixture {
  src = 'https://example.test/art.webp';
  currentSrc = this.src;
  naturalWidth = 0;
  naturalHeight = 0;
  attempts = 0;
  failures = 0;
  removeAttribute() { this.src = ''; }
  async decode() {
    this.attempts++;
    if (this.attempts <= this.failures) throw new Error('temporary network error');
    this.naturalWidth = 64;
    this.naturalHeight = 64;
  }
}

test('image decoding retries a transient failure and shares concurrent work', async () => {
  const image = new ImageFixture();
  image.failures = 1;
  const first = decodeImage(image);
  assert.equal(decodeImage(image), first);
  await first;
  assert.equal(image.attempts, 2);
  assert.equal(image.src, 'https://example.test/art.webp');
});

test('a failed image can be attempted again after the network recovers', async () => {
  const image = new ImageFixture();
  image.failures = 3;
  await assert.rejects(decodeImage(image));
  image.failures = 0;
  await decodeImage(image);
  assert.equal(image.attempts, 4);
});

test('managed images share a bounded queue, stream byte counts and prioritize the current selection', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    requested.push(url);
    return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new Uint8Array([1, 2]));
      finish.set(url, () => { controller.enqueue(new Uint8Array([3])); controller.close(); });
    } }), { headers: { 'Content-Length': '3' } });
  });
  const previousImage = globalThis.Image;
  globalThis.Image = ImageFixture;
  t.after(() => { globalThis.Image = previousImage; });
  const finish = new Map();
  const requested = [];
  const urls = ['a','b','c','d','e','f','unused'].map(key => '/images/' + key);
  const images = urls.map(url => assetImage(url));
  assert.equal(images[0], assetImage(urls[0]));
  assert.deepEqual(requested, []);
  const jobs = images.slice(0, 6).map(decodeImage);
  const snapshots = [];
  const selected = trackImageLoads(() => decodeImage(images[5]), s => snapshots.push(s.files));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requested, urls.slice(0, 4));
  assert.equal(snapshots[0][0].state, 'queued');
  finish.get(urls[0])();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requested.at(-1), urls[5]);
  assert.ok(snapshots.some(files => files.length === 1 && files[0].loadedBytes === 2 && files[0].totalBytes === 3));
  finish.get(urls[5])();
  await selected;
  assert.equal(snapshots.at(-1)[0].state, 'ready');
  await new Promise(resolve => setImmediate(resolve));
  for (const index of [1,2,3,4]) finish.get(urls[index])();
  await Promise.all(jobs);
  await decodeImage(images[5]);
  assert.equal(requested.length, 6);
});

test('streaming retries a failed file while a successful sibling stays cached', async t => {
  const requests = new Map();
  let recovered = false;
  t.mock.method(globalThis, 'fetch', async url => {
    requests.set(url, (requests.get(url) || 0) + 1);
    if (url.endsWith('bad') && !recovered) return new Response('', { status: 503 });
    return new Response(new Uint8Array([1,2]));
  });
  const previousImage = globalThis.Image;
  globalThis.Image = ImageFixture;
  t.after(() => { globalThis.Image = previousImage; });
  const urls = ['/recovery/good','/recovery/bad'];
  const start = () => Promise.all(urls.map(url => decodeImage(assetImage(url))));
  let last;
  await assert.rejects(trackImageLoads(start, state => { last = state; }));
  assert.deepEqual(last.files.map(file => file.state), ['ready','failed']);
  recovered = true;
  await trackImageLoads(start, state => { last = state; });
  assert.deepEqual(last.files.map(file => file.state), ['ready','ready']);
  assert.deepEqual([...requests.values()], [1,4]);
});

test('a stalled decoder releases its slot and retries without fetching the file again', async t => {
  const previous = globalThis.Image;
  class StalledDecoder extends ImageFixture {
    async decode() {
      if (!this.attempts++) return new Promise(() => {});
      this.naturalWidth = this.naturalHeight = 64;
    }
  }
  globalThis.Image = StalledDecoder;
  t.after(() => { globalThis.Image = previous; });
  let fetched = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetched++;
    return new Response(new Uint8Array([1]));
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const image = assetImage('/stalled-decoder.webp');
  const task = decodeImage(image);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(60_000);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(250);
  await task;
  assert.equal(fetched, 1);
  assert.equal(image.attempts, 2);
});

test('a failed group still reports a slower sibling finishing', async t => {
  const previous = globalThis.Image;
  globalThis.Image = ImageFixture;
  t.after(() => { globalThis.Image = previous; });
  let finishSlow;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('failed')) return new Response('', { status: 503 });
    return new Promise(resolve => { finishSlow = () => resolve(new Response(new Uint8Array([1]))); });
  });
  const slow = assetImage('/sibling/slow');
  const failed = assetImage('/sibling/failed');
  let states;
  await assert.rejects(trackImageLoads(() => Promise.all([decodeImage(failed), decodeImage(slow)]),
    snapshot => { states = snapshot.files.map(file => file.state); }));
  assert.deepEqual(states, ['failed','loading']);
  finishSlow();
  await decodeImage(slow);
  assert.deepEqual(states, ['failed','ready']);
});
