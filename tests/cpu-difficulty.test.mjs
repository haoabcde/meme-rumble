import assert from 'node:assert/strict';
import test from 'node:test';
import { arenas } from '../dist/content/arenas.js';
import { battleRules, testFighter } from '../dist/content/demo.js';
import { bananaActionIds } from '../dist/content/fighters/banana.js';
import { roster } from '../dist/content/roster.js';
import { createMatch, step } from '../dist/core/match.js';
import { MAX_ENERGY, MAX_TEARS, NEUTRAL, TEAR_UNITS_PER_POINT } from '../dist/core/types.js';
import { cpuInput } from '../dist/web/cpu.js';

const levels = ['easy', 'normal', 'hard'];
const ring = arenas.find(arena => arena.id === 'broadcast-ring');
const fighter = id => roster.find(entry => entry.fighter.id === id).fighter;

function begin(arena, cpuFighter, longMatch = false) {
  const fighters = [testFighter, cpuFighter];
  const config = {
    rules: battleRules, arena,
    // Keep both sides alive for the whole sample, with ordinary damage and hit stun.
    fighters: longMatch ? fighters.map(definition => ({ ...definition, maxHp: 100_000 })) : fighters
  };
  const state = createMatch(config);
  state.phase = 'fight';
  return { config, state, cpu: state.fighters[1], opponent: state.fighters[0] };
}

function playerInput(tick) {
  const beat = tick % 155;
  if (beat < 28) return { x: 1, y: 0, pressed: [] };
  if (beat === 45) return { x: 0, y: 0, pressed: ['A'] };
  if (beat > 45 && beat < 67) return { x: 0, y: 1, pressed: [] };
  return NEUTRAL;
}

test('three difficulties separate action starts, hits and damage in continuous 30-second fights', () => {
  for (const definition of [testFighter, ...roster.map(entry => entry.fighter)]) {
    for (const scenario of [() => NEUTRAL, playerInput]) {
      const results = levels.map(difficulty => {
        const { config, state, cpu, opponent } = begin(ring, definition, true);
        const startingHp = opponent.hp;
        let attacks = 0;
        let hits = 0;
        for (let tick = 0; tick < 1800; tick++) {
          const previousAttack = cpu.attack;
          const events = step(state, [scenario(tick), cpuInput(state, config, difficulty)], config);
          if (cpu.attack && cpu.attack !== previousAttack) attacks++;
          hits += events.filter(event => event.kind === 'hit' && event.source === 1).length;
        }
        assert.equal(state.phase, 'fight');
        return { attacks, hits, damage: startingHp - opponent.hp };
      });
      const [easy, normal, hard] = results;
      const label = `${definition.id}: ${JSON.stringify(results)}`;
      assert.ok(easy.attacks > 0 && easy.attacks <= normal.attacks * .8, label);
      assert.ok(normal.attacks < hard.attacks && hard.attacks <= 80, label);
      assert.ok(easy.hits < normal.hits && normal.hits < hard.hits, label);
      assert.ok(easy.damage < normal.damage && normal.damage < hard.damage, label);
    }
  }
});

test('CPU waits for a readable windup, with slower guards on easier settings', () => {
  function reaction(level, startup, startFrame = 0) {
    const { config, state, opponent, cpu } = begin(ring, testFighter);
    config.fighters[0] = { ...testFighter, actions: [{ ...testFighter.actions[0], startup }] };
    state.frame = startFrame;
    state.arenaFrame = 33;
    cpu.x = opponent.x + 76;
    step(state, [{ x: 1, y: 0, pressed: ['A'] }, NEUTRAL], config);
    for (let tick = 0; tick < startup; tick++) {
      const response = cpuInput(state, config, level);
      if (response.y === 1 && !response.pressed.length) return opponent.attack.frame;
      step(state, [NEUTRAL, response], config);
    }
    return Infinity;
  }
  assert.deepEqual(levels.map(level => reaction(level, 5)), [Infinity, Infinity, Infinity]);
  assert.deepEqual(levels.map(level => reaction(level, 32)), [Infinity, 14, 9]);
  assert.equal(reaction('easy', 32, 30), 20);
});

test('easy keeps its distance between attacks and lets a player finish a nearby skill windup', () => {
  const { config, state, cpu, opponent } = begin(ring, testFighter);
  cpu.x = opponent.x + 140;
  for (let tick = 0; tick < 20; tick++) {
    assert.deepEqual(cpuInput(state, config, 'easy'), NEUTRAL);
    step(state, [NEUTRAL, NEUTRAL], config);
  }

  cpu.x = opponent.x + 76;
  step(state, [{ x: 1, y: 0, pressed: ['B'] }, NEUTRAL], config);
  assert.equal(opponent.attack.id, 'test-b');
  let landed = false;
  for (let tick = 0; tick < 16 && !landed; tick++) {
    const response = cpuInput(state, config, 'easy');
    assert.equal(response.pressed.length, 0);
    landed = step(state, [NEUTRAL, response], config).some(event => event.kind === 'hit' && event.source === 0);
  }
  assert.ok(landed);
});

test('easy backs away after a close attack, then approaches again at the next opening', () => {
  const { config, state, cpu, opponent } = begin(ring, testFighter);
  cpu.x = opponent.x + 76;
  let attacked = false;
  let backedOff = false;
  let approachedAgain = false;
  for (let frame = 0; frame < 210; frame++) {
    const response = cpuInput(state, config, 'easy');
    if (attacked && response.x === 1 && !response.pressed.length) backedOff = true;
    if (backedOff && response.x === -1 && !response.pressed.length) approachedAgain = true;
    step(state, [NEUTRAL, response], config);
    attacked ||= Boolean(cpu.attack);
  }
  assert.ok(attacked && backedOff && approachedAgain);
});

test('CPU will not retreat off a shared platform', () => {
  const arena = arenas.find(stage => stage.id === 'dorm-roof');
  const { config, state, cpu, opponent } = begin(arena, testFighter);
  const deck = arena.platforms.find(platform => !platform.travel);
  Object.assign(cpu, { x: deck.right - 4, y: deck.y, ground: deck.id });
  Object.assign(opponent, { x: cpu.x - 76, y: deck.y, ground: deck.id });
  for (let frame = 0; frame < 8; frame++) step(state, [NEUTRAL, cpuInput(state, config, 'easy')], config);
  assert.equal(cpu.ground, deck.id);
  assert.equal(cpu.x, deck.right - 4);
});

test('hard can act on a missed slow move after a short delay outside the normal attack window', () => {
  const { config, state, cpu, opponent } = begin(ring, testFighter);
  cpu.x = opponent.x + 90;
  state.frame = state.arenaFrame = 29;
  const strike = testFighter.actions.find(action => action.id === 'test-b');
  opponent.attack = { id: strike.id, frame: strike.startup + strike.active + 5, connected: true, landed: false };
  assert.deepEqual(cpuInput(state, config, 'hard').pressed, []);
  opponent.attack.frame++;
  assert.deepEqual(cpuInput(state, config, 'normal').pressed, []);
  assert.deepEqual(cpuInput(state, config, 'hard').pressed, ['A']);
  opponent.attack.landed = true;
  assert.deepEqual(cpuInput(state, config, 'hard').pressed, []);
});

test('special attacks use their difficulty openings even with ample resources and valid spacing', () => {
  for (const { fighter: definition } of roster) {
    const { id } = definition;
    const { config, state, cpu, opponent } = begin(ring, fighter(id));
    cpu.x = opponent.x + 400;
    cpu.energy = MAX_ENERGY;
    const selected = levels.map(level => {
      let starts = 0;
      for (let tick = 0; tick < 432; tick++) {
        state.arenaFrame = state.frame = tick;
        if (cpuInput(state, config, level).pressed.some(button => button === 'B' || button === 'C' || button === 'ULT')) starts++;
      }
      return starts;
    });
    assert.ok(selected[0] > 0 && selected[0] < selected[1] && selected[1] < selected[2], `${id}: ${selected}`);
  }
});

test('each CPU fighter can cast a regular skill and spend a full meter on its real ultimate', () => {
  for (const { fighter: definition } of roster) {
    for (const [energy, slot] of [[0, 'B'], [MAX_ENERGY, 'ULT']]) {
      const { config, state, cpu, opponent } = begin(ring, definition);
      cpu.x = opponent.x + 400;
      cpu.energy = energy;
      state.arenaFrame = 14;
      const response = cpuInput(state, config);
      const events = step(state, [NEUTRAL, response], config);
      if (slot === 'ULT') {
        assert.deepEqual(response.pressed, ['ULT'], definition.id);
        assert.equal(cpu.energy, 0, definition.id);
      } else {
        assert.ok(cpu.attack || events.some(event => event.kind === 'swing'), definition.id);
        assert.ok(response.pressed.some(key => key === 'B' || key === 'C'), definition.id);
      }
    }
  }
});

test('the CPU limits sustained banana spray without changing player-held spray', () => {
  const durations = [...levels, 'player'].map(level => {
    const { config, state, cpu, opponent } = begin(ring, fighter('banana'), true);
    cpu.x = opponent.x + 250;
    cpu.tearUnits = MAX_TEARS * TEAR_UNITS_PER_POINT;
    const held = { x: 0, y: 0, pressed: [], held: ['B'] };
    step(state, [NEUTRAL, { ...held, pressed: ['B'] }], config);
    assert.equal(cpu.attack.id, bananaActionIds.pressure);
    let sustained = 0;
    for (let tick = 0; tick < 240 && cpu.attack?.id === bananaActionIds.pressure; tick++) {
      step(state, [NEUTRAL, level === 'player' ? held : cpuInput(state, config, level)], config);
      sustained = Math.max(sustained, cpu.attack?.sustainedFrames ?? 0);
    }
    return sustained;
  });
  assert.deepEqual(durations.slice(0, 3), [12, 30, 48]);
  assert.ok(durations[3] > durations[2]);
});

test('all difficulties can land a hit on the opening route or chase to the arena edge', () => {
  for (const arena of arenas) for (const level of levels) {
    const { config, state, cpu, opponent } = begin(arena, fighter('whale'));
    const platform = arena.platforms.find(candidate => candidate.id === arena.routes[0].at(-1));
    if (platform) {
      Object.assign(opponent, { x: (platform.left + platform.right) / 2, y: platform.y, ground: platform.id });
    } else {
      opponent.x = arena.left;
    }

    let attacked = false;
    let reached = !platform;
    for (let tick = 0; tick < 720 && !(attacked && reached); tick++) {
      const events = step(state, [NEUTRAL, cpuInput(state, config, level)], config);
      attacked ||= events.some(event => event.kind === 'hit' && event.source === 1);
      reached ||= cpu.ground === platform?.id;
    }
    assert.ok(attacked && reached, `${arena.id} / ${level}`);
  }
});
