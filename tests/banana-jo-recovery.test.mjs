import assert from 'node:assert/strict';
import test from 'node:test';
import { bananaJoRecovery, bananaJoRecoilSupport } from '../dist/web/banana-jo-recovery.js';

const sample = (phase, { vy = 0, gap = 0, age = 0, rise = 0, reduced = false } = {}) =>
  bananaJoRecovery(phase, vy, gap, age, rise, reduced);

test('JO tilts during descent and meets the same angle at impact and on the floor', () => {
  const launched = sample('fall', { vy: -17, gap: 0 });
  const apex = sample('fall', { gap: 160 });
  const descending = sample('fall', { vy: 14, gap: 75 });
  const approaching = sample('fall', { vy: 19, gap: 20 });
  const impact = sample('fall', { vy: 23 });
  const down = sample('down');
  assert.ok(launched.angle > apex.angle);
  assert.ok(apex.angle > descending.angle);
  assert.ok(descending.angle > approaching.angle);
  assert.ok(approaching.angle > impact.angle);
  assert.equal(impact.angle, down.angle);
  assert.ok(Number.isFinite(bananaJoRecoilSupport(down.angle)));
  assert.ok(down.squash < sample('down', { age: 4 }).squash);
  assert.equal(sample('down', { age: 7 }).squash, 1);
  assert.equal(sample('down', { reduced: true }).squash, 1);
});

test('JO starts rising from the resting pose and finishes on the idle pose', () => {
  const down = sample('down', { age: 20 });
  assert.deepEqual(sample('rise'), down);
  const braced = sample('rise', { rise: .5 });
  assert.ok(braced.angle > down.angle);
  assert.equal(braced.brace, 1);
  assert.equal(braced.idle, 0);
  const returning = sample('rise', { rise: .85 });
  assert.ok(returning.idle > 0 && returning.idle < 1);
  assert.equal(sample('rise', { rise: 1 }).idle, 1);
});
