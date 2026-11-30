import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { loadOnlineConfig } from '../scripts/online-config.mjs';
import assert from 'node:assert/strict';
import { createMatch, step } from '../dist/core/match.js';
import { NEUTRAL, MAX_ENERGY } from '../dist/core/types.js';
import { rules, battleRules, onlineBattleRules, testFighter } from '../dist/content/demo.js';
import { roster } from '../dist/content/roster.js';
import { arenas } from '../dist/content/arenas.js';
import { FROG_RULES } from '../dist/core/frog-kit.js';

function pressure(fighter, ruleset, keys = ['A'], direction = 0) {
  const arena = { ...arenas[0], spawn: [400, 490], platforms: [] };
  // Allow slow, single-button pressure to reach a KO at every tested damage multiplier.
  const extendedRound = { ...ruleset, roundSeconds: 180 };
  const config = { fighters: [fighter, fighter], arena, rules: extendedRound };
  const state = createMatch(config);
  state.phase = 'fight';
  const hits = [], ready = [];
  for (let tick = 0; tick < extendedRound.roundSeconds * extendedRound.ticksPerSecond && state.phase === 'fight'; tick++) {
    const [actor, target] = state.fighters;
    const walk = Math.sign(target.x - actor.x);
    const attack = { ...NEUTRAL, x: walk, y: direction, pressed: tick % 18 === 0 ? [keys[(tick / 18) % keys.length]] : [] };
    for (const event of step(state, [attack, NEUTRAL], config)) {
      if (event.kind === 'hit') hits.push(event.amount);
    }
    for (const seat of [0, 1]) {
      if (state.fighters[seat].energy === MAX_ENERGY && ready[seat] === undefined) ready[seat] = target.hp;
    }
  }
  return { hits, ready, energy: state.fighters.map(actor => actor.energy), ko: state.fighters[1].hp === 0 };
}

for (const { fighter } of roster) {
  test(fighter.id + ' basic pressure leaves time to use full meter on both sides', () => {
    const before = pressure(fighter, rules), after = pressure(fighter, battleRules);
    assert.ok(before.ko && after.ko);
    assert.ok(after.hits.length > before.hits.length);
    assert.equal(after.hits[0], before.hits[0] * .35);
    for (const seat of [0, 1]) assert.ok(after.ready[seat] >= 180);
    const mixed = pressure(fighter, battleRules, ['A', 'B', 'A', 'C']);
    assert.ok(mixed.ko);
    const quickerMixed = pressure(fighter, { ...battleRules, energyGainMultiplier: 1 }, ['A', 'B', 'A', 'C']);
    assert.ok(quickerMixed.ko && quickerMixed.ready.every(hp => hp > 0) && quickerMixed.ready.length === 2);
    assert.ok(mixed.energy.every(energy => energy > 0));
    assert.deepEqual(pressure(fighter, { ...battleRules, damageMultiplier: 1 }).hits, before.hits);
  });
}

test('a directional normal and detached tornado both deal 35 percent damage', () => {
  for (const [id, key, direction] of [['gaga', 'A', 1], ['whale', 'C', 0]]) {
    const { fighter } = roster.find(entry => entry.fighter.id === id);
    const before = pressure(fighter, rules, [key], direction).hits[0];
    assert.ok(before > 0);
    assert.equal(pressure(fighter, battleRules, [key], direction).hits[0], before * .35);
  }
});

test('repeated skills and ultimate waves scale damage and meter independently', () => {
  function cast(id, key, separation, ruleset) {
    const { fighter } = roster.find(entry => entry.fighter.id === id);
    const arena = { ...arenas[0], spawn: [600, 600 + separation], platforms: [] };
    const config = { fighters: [fighter, fighter], arena, rules: ruleset };
    const state = createMatch(config);
    state.phase = 'fight';
    if (key === 'ULT') state.fighters[0].energy = MAX_ENERGY;
    const hits = [];
    for (let tick = 0; tick < 260; tick++) {
      const input = tick === 0 ? { ...NEUTRAL, pressed: [key] } : NEUTRAL;
      hits.push(...step(state, [input, NEUTRAL], config).filter(event => event.kind === 'hit').map(event => event.amount));
    }
    return { hits, meter: state.fighters.map(actor => actor.energy) };
  }
  for (const [id, key, separation, count] of [['frog', 'B', 190, 3], ['whale', 'ULT', 500, 12], ['gaga', 'ULT', 200, 1]]) {
    const before = cast(id, key, separation, rules);
    assert.equal(before.hits.length, count);
    if (key === 'ULT') assert.equal(before.meter[0], 0);
    assert.deepEqual(cast(id, key, separation, { ...battleRules, damageMultiplier: 1, energyGainMultiplier: 1 }), before);
    assert.deepEqual(cast(id, key, separation, { ...battleRules, damageMultiplier: .5, energyGainMultiplier: 1 }),
      { ...before, hits: before.hits.map(amount => amount / 2) });
    assert.deepEqual(cast(id, key, separation, battleRules),
      { hits: before.hits.map(amount => amount * .35), meter: before.meter.map(amount => amount / 2) });
  }
});

test('browser prediction and authoritative room share battle pacing and the built compatibility version', async () => {
  assert.equal(battleRules.damageMultiplier, .35);
  assert.equal(battleRules.energyGainMultiplier, .5);
  assert.deepEqual(onlineBattleRules(90, 3), { ...battleRules, roundSeconds: 90, winsToFinish: 3 });
  const root = new URL('../', import.meta.url);
  for (const [path, owner] of [['src/web/game.ts', 'packet'], ['scripts/serve-online.mjs', 'room']]) {
    const entry = await readFile(new URL(path, root), 'utf8');
    assert.ok(entry.includes('rules: onlineBattleRules(' + owner + '.roundSeconds, ' + owner + '.winsToFinish)'));
  }
  const { onlineBuild } = await loadOnlineConfig(root);
  const version = await readFile(new URL('dist/online-version.txt', root), 'utf8');
  assert.equal(version.trim(), onlineBuild);
});

test('box, swept projectile and blast damage scale durability loss for towers, pylons and destructible projectiles', () => {
  function durability(path, multiplier) {
    const { fighter: whale } = roster.find(entry => entry.fighter.id === 'whale');
    const { fighter: banana } = roster.find(entry => entry.fighter.id === 'banana');
    const jab = whale.actions.find(action => action.id === 'common-jab');
    const shot = { ...jab, id: 'fixture-shot', projectile: { kind: path === 'blast' ? 'grenade' : 'wave',
      radius: 12, gravity: 0, blastRadius: 180 } };
    const config = { rules: { ...battleRules, damageMultiplier: multiplier },
      arena: { ...arenas[0], spawn: [600, 1200], platforms: [] },
      fighters: [{ ...whale, actions: [...whale.actions, shot] }, banana] };
    const state = createMatch(config);
    state.phase = 'fight';
    const floor = config.arena.floor;
    const common = { owner: 1, x: 675, y: floor, hp: 150, maxHp: 150, age: 1, facing: -1 };
    const tower = { ...common, kind: 'bolt' };
    const pylon = { ...common, radius: 50, remaining: 300 };
    const orb = { ...common, x: 675, y: floor - 50, id: 1, source: 1, vx: 0, vy: 0, connected: false,
      actionId: banana.actions.find(action => action.projectile?.kind === 'kq-orb').id };
    state.turrets.bolt = tower;
    state.powerPylons = [null, pylon];
    state.projectiles.push(orb);
    if (path === 'box') state.fighters[0].attack = { id: jab.id, frame: jab.startup - 1, connected: false, landed: false };
    else state.projectiles.push({ id: 2, source: 0, actionId: shot.id, facing: 1, connected: false,
      x: path === 'blast' ? 675 : 600, y: floor - (path === 'blast' ? 18 : 50),
      vx: path === 'blast' ? 0 : 110, vy: path === 'blast' ? 20 : 0 });
    step(state, [NEUTRAL, NEUTRAL], config);
    return [tower, pylon, orb].map(target => 150 - target.hp);
  }
  for (const path of ['box', 'sweep', 'blast']) {
    assert.deepEqual(durability(path, 1), [45, 45, 45], path);
    assert.deepEqual(durability(path, .5), [22.5, 22.5, 22.5], path);
    assert.deepEqual(durability(path, .25), [11.25, 11.25, 11.25], path);
    assert.deepEqual(durability(path, 0), [0, 0, 0], path);
  }
});

test('global multiplier respects guard and powered Frog resistance', () => {
  const whale = roster.find(entry => entry.fighter.id === 'whale').fighter;
  const frog = roster.find(entry => entry.fighter.id === 'frog').fighter;
  function contact(damageMultiplier, defense) {
    const config = { rules: { ...battleRules, damageMultiplier },
      arena: { ...arenas[0], spawn: [600, 700], platforms: [] }, fighters: [whale, frog] };
    const state = createMatch(config);
    state.phase = 'fight';
    if (defense === 'powered') state.fighters[1].ascendUntil = 900;
    const defenderInput = defense === 'guard' ? { ...NEUTRAL, y: 1 } : NEUTRAL;
    const events = [];
    for (let i = 0; i < 35; i++) {
      events.push(...step(state, [i === 10 ? { ...NEUTRAL, pressed: ['A'] } : NEUTRAL, defenderInput], config));
    }
    return { hpLoss: 1000 - state.fighters[1].hp, guard: state.fighters[1].guard,
      blocked: events.some(event => event.kind === 'block') };
  }
  const blocked = contact(1, 'guard');
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.hpLoss, 0);
  assert.deepEqual(contact(.5, 'guard'), blocked);
  assert.deepEqual(contact(.25, 'guard'), blocked);
  const powered = contact(1, 'powered');
  assert.ok(powered.hpLoss > 0 && powered.hpLoss < 45);
  assert.ok(Math.abs(contact(.5, 'powered').hpLoss - powered.hpLoss / 2) < .001);
  assert.ok(Math.abs(contact(.25, 'powered').hpLoss - powered.hpLoss / 4) < .001);
  assert.equal(contact(0, 'powered').hpLoss, 0);
});

test('each roster fighter earns half the previous energy on a landed normal and on taking damage', () => {
  for (const { fighter } of roster) {
    function normal(ruleset) {
      const config = {
        rules: ruleset, arena: { ...arenas[0], spawn: [600, 680], platforms: [] }, fighters: [fighter, fighter]
      };
      const state = createMatch(config);
      state.phase = 'fight';
      for (let tick = 0; tick < 60; tick++) {
        const events = step(state, [tick === 0 ? { ...NEUTRAL, pressed: ['A'] } : NEUTRAL, NEUTRAL], config);
        const hit = events.find(event => event.kind === 'hit');
        if (hit) return {
          damage: hit.amount,
          energy: state.fighters.map(actor => actor.energy),
          characterResources: state.fighters.map(actor => [actor.whaleMana, actor.tearUnits])
        };
      }
      assert.fail(fighter.id + ' did not land its first normal');
    }
    const restored = normal({ ...battleRules, energyGainMultiplier: 1 });
    assert.ok(restored.energy.every(value => value > 0), fighter.id);
    assert.deepEqual(normal(battleRules), { ...restored, energy: restored.energy.map(value => value / 2) }, fighter.id);
    assert.deepEqual(normal(onlineBattleRules(90, 3)), normal(battleRules), fighter.id);
  }
});

test('half-point awards accumulate after two real low-meter hits', () => {
  const fighter = {
    ...testFighter, ultimateGain: { onHit: 1, onHurt: 1 },
    actions: testFighter.actions.map(action => ({ ...action, energyGain: 1 }))
  };
  const config = {
    rules: { ...battleRules, combatPacing: undefined },
    arena: { ...arenas[0], spawn: [600, 680], platforms: [] },
    fighters: [fighter, fighter]
  };
  const state = createMatch(config);
  state.phase = 'fight';
  const awards = [];
  for (let tick = 0; tick < 120 && awards.length < 2; tick++) {
    const events = step(state, [{ ...NEUTRAL, x: 1, pressed: tick % 30 === 0 ? ['A'] : [] }, NEUTRAL], config);
    if (events.some(event => event.kind === 'hit')) awards.push(state.fighters.map(actor => actor.energy));
  }
  assert.deepEqual(awards, [[.5, .5], [1, 1]]);
});

test('Banana cry halves public energy while retaining tears and Frog evasion halves its reward', () => {
  const banana = roster.find(entry => entry.fighter.id === 'banana').fighter;
  const frog = roster.find(entry => entry.fighter.id === 'frog').fighter;
  function setup(fighter, multiplier, distance) {
    const config = {
      rules: { ...battleRules, energyGainMultiplier: multiplier },
      arena: { ...arenas[0], spawn: [600, 600 + distance], platforms: [] },
      fighters: [fighter, testFighter]
    };
    const state = createMatch(config);
    state.phase = 'fight';
    return { config, state };
  }
  function cry(multiplier, untilFull = false) {
    const { config, state } = setup(banana, multiplier, 500);
    const [actor] = state.fighters;
    actor.tearUnits = 0;
    let ticks = 0;
    const limit = untilFull ? 3600 : 30;
    while (ticks < limit && actor.energy < MAX_ENERGY) {
      step(state, [{ ...NEUTRAL, held: ['C'], pressed: ticks === 0 ? ['C'] : [] }, NEUTRAL], config);
      ticks++;
    }
    if (untilFull) {
      assert.equal(actor.energy, MAX_ENERGY);
      return ticks;
    }
    return { tears: actor.tearUnits, energy: actor.energy };
  }
  const restoredCry = cry(1);
  assert.deepEqual(cry(.5), { ...restoredCry, energy: restoredCry.energy / 2 });
  assert.equal(restoredCry.energy, 9);
  assert.equal(cry(.5, true), cry(1, true) * 2);

  function evade(multiplier) {
    const { config, state } = setup(frog, multiplier, 90);
    const [defender, attacker] = state.fighters;
    step(state, [{ ...NEUTRAL, pressed: ['C'], held: ['C'] }, NEUTRAL], config);
    attacker.attack = { id: 'test-a', frame: 4, connected: false, landed: false };
    const events = step(state, [{ ...NEUTRAL, held: ['C'] }, NEUTRAL], config);
    assert.ok(events.some(event => event.kind === 'parry' && event.source === 0));
    assert.equal(defender.hp, frog.maxHp);
    return defender.energy;
  }
  assert.equal(evade(1), FROG_RULES.warpGain);
  assert.equal(evade(.5), FROG_RULES.warpGain / 2);
});
