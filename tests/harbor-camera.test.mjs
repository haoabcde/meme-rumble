import test from 'node:test';
import assert from 'node:assert/strict';
import { rules, testFighter } from '../dist/content/demo.js';
import { createMatch, step } from '../dist/core/match.js';
import { NEUTRAL } from '../dist/core/types.js';
import { arenas } from '../dist/content/arenas.js';
import { harbor } from '../dist/content/harbor.js';
import { frameCamera } from '../dist/web/camera.js';

const viewport = { width: 1280, height: 720 };
const standing = (arena, xs = arena.spawn) => xs.map(x => ({ x, y: arena.floor, height: 152, ground: 'floor' }));
const screenY = (y, camera) => (y - camera.y) * camera.zoom;

function assertFightersFit(camera, fighters) {
  for (const fighter of fighters) {
    const x = (fighter.x - camera.x) * camera.zoom;
    const head = screenY(fighter.y - fighter.height, camera);
    const feet = screenY(fighter.y, camera);
    assert.ok(x > 64 && x < viewport.width - 64);
    assert.ok(head >= viewport.height * .19 && feet <= viewport.height * .91 + .01);
  }
}

test('harbor starts on opposite loading approaches and gradually closes the camera at close range', () => {
  const fighters = standing(harbor);
  assert.ok(harbor.spawn[1] - harbor.spawn[0] >= 500);
  for (const [seat, route] of harbor.routes.entries()) {
    const first = harbor.platforms.find(platform => platform.id === route[0]);
    assert.ok(fighters[seat].x > first.left && fighters[seat].x < first.right);
  }

  for (const focus of [false, true]) {
    const distant = frameCamera(harbor, viewport, fighters, null, 1, focus);
    assert.ok(distant.zoom > .85 && distant.zoom < .95);
    const gantry = harbor.platforms.find(platform => platform.id === 'gantry-beam');
    assert.ok(screenY(gantry.y, distant) > 60);
    const midpoint = (harbor.spawn[0] + harbor.spawn[1]) / 2;
    const close = standing(harbor, [midpoint - 36, midpoint + 36]);
    let view = distant;
    for (let frame = 0; frame < 40; frame++) {
      const next = frameCamera(harbor, viewport, close, view, 1, focus);
      assert.ok(next.zoom >= view.zoom && next.zoom - view.zoom < .02);
      assertFightersFit(next, close);
      view = next;
    }
    assert.ok(view.zoom > distant.zoom + .05);
  }
});

test('selectable arenas keep both fighters in frame from the opening reveal into combat', () => {
  for (const arena of arenas) {
    const fighters = standing(arena);
    assert.equal(arena.spawn[1] - arena.spawn[0], 540, arena.id);
    let view = frameCamera(arena, viewport, fighters, null, 1, false, 1);
    for (const id of new Set(arena.routes.flat())) {
      const platform = arena.platforms.find(candidate => candidate.id === id);
      assert.ok(platform.left < view.x + viewport.width / view.zoom && platform.right > view.x);
      assert.ok(screenY(platform.y, view) > viewport.height * .19);
      assert.ok(screenY(platform.y, view) < screenY(arena.floor, view));
    }

    for (let tick = 74; tick >= 0; tick--) {
      const next = frameCamera(arena, viewport, fighters, view, 1, false, tick / 74);
      assert.ok(next.zoom >= view.zoom && next.zoom - view.zoom < .02, arena.id);
      assert.ok(Math.abs(screenY(arena.floor, next) - screenY(arena.floor, view)) < 10, arena.id);
      assertFightersFit(next, fighters);
      view = next;
    }
  }
});

test('both fighters can chase from the opening positions to either side of every arena', () => {
  for (const arena of arenas) {
    const config = { arena, rules, fighters: [testFighter, testFighter], training: true };
    for (const direction of [-1, 1]) {
      const state = createMatch(config);
      while (state.phase === 'ready') step(state, [NEUTRAL, NEUTRAL], config);
      assert.deepEqual(state.fighters.map(fighter => fighter.x), arena.spawn);
      const edge = direction === -1 ? arena.left : arena.right;
      const leader = state.fighters[direction === -1 ? 0 : 1];
      const movement = { ...NEUTRAL, x: direction };
      let view = null;
      for (let frame = 0; frame < 400 && leader.x !== edge; frame++) {
        step(state, [movement, movement], config);
        const fighters = standing(arena, state.fighters.map(fighter => fighter.x));
        assert.ok(state.fighters.every(fighter => fighter.ground === 'floor'));
        view = frameCamera(arena, viewport, fighters, view, 1, false);
        for (const fighter of fighters) {
          const screenX = (fighter.x - view.x) * view.zoom;
          const bodyRadius = testFighter.bodyWidth * view.zoom / 2;
          assert.ok(screenX >= bodyRadius && screenX + bodyRadius <= viewport.width, arena.id);
        }
      }
      assert.equal(leader.x, edge, arena.id);
      const midpoint = (arena.spawn[0] + arena.spawn[1]) / 2;
      const cameraCenter = view.x + viewport.width / (2 * view.zoom);
      assert.ok((cameraCenter - midpoint) * direction > viewport.width / 2, arena.id);
    }
  }
});
