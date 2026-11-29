import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeImage } from '../dist/web/image-loader.js';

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
  assert.match(image.src, /_asset_retry=/);
});

test('a failed image can be attempted again after the network recovers', async () => {
  const image = new ImageFixture();
  image.failures = 3;
  await assert.rejects(decodeImage(image));
  image.failures = 0;
  await decodeImage(image);
  assert.equal(image.attempts, 4);
});
