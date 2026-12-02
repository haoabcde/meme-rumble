import { floorImpact, landingImpact, segmentBoxTime } from './projectile.js';
import { damagePowerPylon, damageTurret, deployTurret, opposingPylon, opposingTurrets, plantPowerPylon, pylonBox, stepPowerPylons, stepTurrets, turretBox, turretBuildTicks } from './turret.js';
import { aimSummon, dijiangTip, summonArea, summonCatchRadius, summonCutInFrames, summonFallFrames,
  summonImpactFrames } from './summon.js';
import type {
  ActionDefinition, ArenaDefinition, Attack, Box, Command, CombatEvent, Direction, Duo, FighterAction, FighterDefinition, FighterState,
  HitWindow, InputFrame, MatchConfig, MatchState, ProjectileDefinition, Recovery, RoundResult, Ruleset, Side, Projectile, Stick, Summon,
  TurretKind, UltimateUnavailable, ImpactTier
} from './types.js';
import { platformAt, platformContact, platformOffset } from './terrain.js';
import { DEFAULT_KNOCKDOWN_FRAMES, DEFAULT_RISE_FRAMES, isAttack, MAX_ENERGY, MAX_TEARS, MAX_WHALE_MANA, NEUTRAL, TEAR_UNITS_PER_POINT, turretKinds } from './types.js';
import { updateActorPresentation } from './actor-presentation.js';
import { awardEnergy } from './energy.js';
import { entityContacts, removeContactEntity, resolveContactEntity, updateEntities, spawnEntities } from './entities.js';
import { destructibleEntityBox, startWhale, cinematicOwner, WHALE_RULES, riceRoll } from './whale-kit.js';
import { frogAction, frogCanStart, startFrog, finishAscension, tickAscension, frogPowered, frogCrouching, warpFrog, settleFrogWarp, startFrogDodge, FROG_RULES } from './frog-kit.js';

const seats = [0, 1] as const;
const slotPriority = ['ULT', 'C', 'B', 'A'] as const;
const normalToSkillBuffer = 12;
const roundOverLandingHold = 12;
const roundOverMaxExtraTicks = 60;
const other = (seat: 0 | 1) => seat === 0 ? 1 : 0;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const buildWave = {
  id: 'turret-build-wave', damage: 45, hitstun: 18, blockstun: 12, guardCost: 12,
  push: 18, lift: 0, stop: 3, impact: 'medium'
} as const;
type Position = Pick<FighterState, 'x' | 'y'>;
const cryEnergyPer10Ticks = 3;
const cryUnitsPerTick = 24;
const turretCooldownTicks = 180;
const pylonCooldownTicks = 360;
const gagaSwordCooldownTicks = 30;
const remoteDetonateRange = 900;
const sprayUnitsPerTick = 20;
const sprayHitInterval = 10;
const spraySpeed = .45;
const slowedSpeed = .55;

function projectileHurtbox(projectile: Projectile, kind: ProjectileDefinition['kind']): Box | undefined {
  if ((projectile.hp ?? 0) <= 0) return undefined;
  if (kind === 'sheer-heart') return { x: projectile.x - 30, y: projectile.y - 64, w: 60, h: 64 };
  if (kind === 'kq-orb') return { x: projectile.x - 24, y: projectile.y - 24, w: 48, h: 48 };
  return undefined;
}

function projectileKindFor(config: MatchConfig, projectile: Projectile) {
  return config.fighters[projectile.source].actions.filter(isAttack)
    .find(move => move.id === projectile.actionId)?.projectile?.kind;
}

interface DestructibleTracker {
  hitTurrets?: TurretKind[];
  hitTurretGroups?: string[];
  hitPylon?: boolean;
  hitPylonGroups?: string[];
  hitProjectiles?: number[];
  hitEntities?: number[];
}

function attackDamage(amount: number, rules: Ruleset) {
  return amount * (rules.damageMultiplier ?? 1);
}

function damageDestructiblesInBoxes(
  state: MatchState, config: MatchConfig, source: 0 | 1, boxes: Box[], damage: number,
  tracker: DestructibleTracker, events: CombatEvent[], group?: string
) {
  const dmg = attackDamage(Math.max(1, Math.round(damage)), config.rules);
  for (const turret of opposingTurrets(state, source)) {
    const key = `${turret.kind}:${group ?? ''}`;
    if (group === undefined ? tracker.hitTurrets?.includes(turret.kind) : tracker.hitTurretGroups?.includes(key)) continue;
    const box = turretBox(turret);
    if (!boxes.some(hit => overlap(hit, box))) continue;
    if (group === undefined) (tracker.hitTurrets ??= []).push(turret.kind);
    else (tracker.hitTurretGroups ??= []).push(key);
    damageTurret(state, turret, events, dmg);
  }
  const pylon = opposingPylon(state, source);
  const alreadyHitPylon = group === undefined ? tracker.hitPylon : tracker.hitPylonGroups?.includes(group);
  if (pylon && !alreadyHitPylon && boxes.some(hit => overlap(hit, pylonBox(pylon)))) {
    if (group === undefined) tracker.hitPylon = true;
    else (tracker.hitPylonGroups ??= []).push(group);
    damagePowerPylon(state, pylon, events, dmg);
  }
  state.projectiles = state.projectiles.filter(proj => {
    if (proj.source === source || (proj.hp ?? 0) <= 0) return true;
    const kind = projectileKindFor(config, proj);
    const box = projectileHurtbox(proj, kind);
    if (!box || (proj.id !== undefined && tracker.hitProjectiles?.includes(proj.id))) return true;
    if (!boxes.some(hit => overlap(hit, box))) return true;
    if (proj.id !== undefined) (tracker.hitProjectiles ??= []).push(proj.id);
    proj.hp = Math.max(0, proj.hp! - dmg);
    if (proj.hp === 0) {
      events.push({ kind: 'whiff', source: proj.source, x: proj.x, y: proj.y, actionId: proj.actionId });
      return false;
    }
    return true;
  });
  if (state.entities?.length) {
    state.entities = state.entities.filter(entity => {
      if (entity.owner === source) return true;
      const box = destructibleEntityBox(entity);
      if (!box || tracker.hitEntities?.includes(entity.id)) return true;
      if (!boxes.some(hit => overlap(hit, box))) return true;
      (tracker.hitEntities ??= []).push(entity.id);
      entity.hp = Math.max(0, entity.hp! - dmg);
      if (entity.hp === 0) {
        events.push({ kind: 'whiff', source: entity.owner, x: entity.x, y: entity.y, actionId: entity.definition.id });
        return false;
      }
      return true;
    });
  }
}

function damageDestructiblesInRadius(
  state: MatchState, config: MatchConfig, source: 0 | 1, x: number, centerY: number, radius: number,
  damage: number, events: CombatEvent[]
) {
  const dmg = attackDamage(Math.max(1, Math.round(damage)), config.rules);
  for (const tower of opposingTurrets(state, source)) {
    const point = closestPoint(turretBox(tower), x, centerY);
    if (Math.hypot(point.x - x, point.y - centerY) < radius) damageTurret(state, tower, events, dmg);
  }
  const pylon = opposingPylon(state, source);
  if (pylon) {
    const point = closestPoint(pylonBox(pylon), x, centerY);
    if (Math.hypot(point.x - x, point.y - centerY) < radius) damagePowerPylon(state, pylon, events, dmg);
  }
  state.projectiles = state.projectiles.filter(proj => {
    if (proj.source === source || (proj.hp ?? 0) <= 0) return true;
    const box = projectileHurtbox(proj, projectileKindFor(config, proj));
    if (!box) return true;
    const point = closestPoint(box, x, centerY);
    if (Math.hypot(point.x - x, point.y - centerY) >= radius) return true;
    proj.hp = Math.max(0, proj.hp! - dmg);
    if (proj.hp === 0) {
      events.push({ kind: 'whiff', source: proj.source, x: proj.x, y: proj.y, actionId: proj.actionId });
      return false;
    }
    return true;
  });
  if (state.entities?.length) {
    state.entities = state.entities.filter(entity => {
      if (entity.owner === source) return true;
      const box = destructibleEntityBox(entity);
      if (!box) return true;
      const point = closestPoint(box, x, centerY);
      if (Math.hypot(point.x - x, point.y - centerY) >= radius) return true;
      entity.hp = Math.max(0, entity.hp! - dmg);
      if (entity.hp === 0) {
        events.push({ kind: 'whiff', source: entity.owner, x: entity.x, y: entity.y, actionId: entity.definition.id });
        return false;
      }
      return true;
    });
  }
}

function addTearUnits(fighter: FighterState, change: number) {
  if (fighter.tearUnits === undefined) return;
  fighter.tearUnits = clamp(fighter.tearUnits + change, 0, MAX_TEARS * TEAR_UNITS_PER_POINT);
}

function isHeld(input: InputFrame, key: ActionDefinition['slot']) {
  return input.held?.includes(key) ?? input.pressed.includes(key);
}

function carriedBySummon(state: MatchState, seat: 0 | 1) {
  const summon = state.summon;
  return Boolean(summon?.carry && summon.source !== seat && (summon.phase === 'fall' || summon.frame === 0));
}

function diveCarrierFor(state: MatchState, config: MatchConfig, seat: 0 | 1) {
  const carrier = other(seat);
  const attacker = state.fighters[carrier];
  const action = attackFor(config, state, carrier);
  return attacker.attack?.diveCarry && isAttack(action) && action.dive &&
    attacker.attack.frame >= action.startup && attacker.attack.frame < action.startup + action.active
    ? carrier : undefined;
}

function spawn(config: MatchConfig, seat: 0 | 1, round: number): FighterState {
  const side = round % 2 ? seat : other(seat);
  const definition = config.fighters[seat];
  return {
    x: config.arena.spawn[side], y: config.arena.floor, vy: 0, facing: side === 0 ? 1 : -1,
    ground: 'floor', ignorePlatform: null, hp: definition.maxHp,
    energy: 0, slow: 0,
    ...(definition.usesTears ? { tearUnits: 60 * TEAR_UNITS_PER_POINT } : {}),
    ...(definition.id === 'whale' ? { whaleMana: 60 } : {}),
    guard: config.rules.guardMax, guardWait: 0, guardBreak: 0, hitstun: 0, blockstun: 0,
    push: 0, dash: 0, dashActive: false, airActionUsed: false, airJumpUsed: false, airDashUsed: false, guarding: false, attack: null, buffer: [], combo: 0, controlled: 0,
    recovery: null, moving: false
  };
}

export function createMatch(config: MatchConfig): MatchState {
  return {
    randomState: (config.randomSeed ?? 0x6d2b79f5) >>> 0 || 1,
    frame: 0, arenaFrame: 0, remaining: config.rules.roundSeconds * config.rules.ticksPerSecond,
    freeze: 0, comboFreeze: 0, phase: 'ready', phaseTicks: 120, round: 1,
    wins: [0, 0], draws: 0, fighters: [spawn(config, 0, 1), spawn(config, 1, 1)],
    projectiles: [], turrets: { bolt: null, howitzer: null }, powerPylons: [null, null],
    result: null, winner: null
  };
}

export function actionFor(config: MatchConfig, state: MatchState, seat: 0 | 1) {
  const id = state.fighters[seat].attack?.id;
  return frogAction(config.fighters[seat].actions.find(action => action.id === id),state.fighters[seat],state);
}

export function isActiveFrame(action: FighterAction, frame: number) {
  return frame >= action.startup && frame < action.startup + action.active;
}

function hitWindowsFor(action: ActionDefinition, frame: number): HitWindow[] {
  return action.hitTimeline?.filter(window => frame >= window.from && frame < window.to) ??
    [{ from: action.startup, to: action.startup + action.active, group: '', boxes: [action.hitbox] }];
}

export function hitRegionsFor(action: FighterAction | undefined, frame: number): Box[] {
  if (!action || 'counterTo' in action || !isActiveFrame(action, frame)) return [];
  return hitWindowsFor(action, frame).flatMap(window => window.boxes);
}

export function hurtRegionsFor(definition: FighterDefinition, action: FighterAction | undefined, frame: number): Box[] {
  if (!action?.hurtTimeline || frame < 0 || frame >= action.startup + action.active + action.recovery) {
    return [definition.hurtbox];
  }
  return action.hurtTimeline.flatMap(window => frame >= window.from && frame < window.to ? window.boxes : []);
}

export function worldBox(box: Box, x: number, y: number, facing: Side): Box {
  return {
    x: x + (facing === 1 ? box.x : -box.x - box.w),
    y: y + box.y,
    w: box.w, h: box.h
  };
}

function overlap(a: Box, b: Box) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function attackFor(config: MatchConfig, state: MatchState, seat: 0 | 1) {
  const action = actionFor(config, state, seat);
  return isAttack(action) ? action : undefined;
}

function queueInputs(state: MatchState, inputs: Duo<InputFrame>, config: MatchConfig) {
  for (const seat of seats) {
    if (carriedBySummon(state, seat)) continue;
    const fighter = state.fighters[seat];
    const opponent = state.fighters[other(seat)];
    const input = inputs[seat];
    const action = attackFor(config, state, seat);
    // Offensive follow-ups keep the press's direction through hitstop and recovery.
    // Releasing down while defending still drops a queued crouching attack.
    const attacking = fighter.attack && !fighter.hitstun && !fighter.blockstun &&
      !fighter.guardBreak && !fighter.recovery && !fighter.launched;
    if (input.y !== 1 && !attacking) {
      fighter.buffer = fighter.buffer.filter(command => !(command.down && ['A', 'B', 'C'].includes(command.key)));
    }
    if (!input.pressed.length) continue;
    const keys = [...new Set([...(input.held ?? []), ...input.pressed])];
    for (const [index, key] of input.pressed.entries()) {
      const sampled = input.sampled;
      const { x, y } = (Array.isArray(sampled) ? sampled[index] :
        (sampled as Partial<Record<Command['key'], Stick>> | undefined)?.[key]) ?? input;
      if (action?.channel && fighter.attack!.frame < action.startup + action.active &&
          (key === action.slot || key === 'dash') &&
          !(action.channel === 'cry' && key === 'C' && y === -1)) continue;
      const directions: Direction[] = [];
      if (y) directions.push(y === -1 ? 'up' : 'down');
      else if (x) {
        // Ground chords keep their meaning even after walking away from the opponent.
        const forward = fighter.ground ? sideToward(fighter, opponent) : fighter.facing;
        directions.push(x === forward ? 'forward' : 'back');
      }
      const responsiveFighter = ['frog', 'whale', 'banana'].includes(config.fighters[seat].id);
      const skillFollowup = attacking && action?.slot === 'A' && (key === 'B' || key === 'C' || (responsiveFighter && key === 'ULT'));
      const remaining = skillFollowup ? Math.max(config.rules.inputBuffer, responsiveFighter ? 18 : normalToSkillBuffer) : config.rules.inputBuffer;
      fighter.buffer.push({
        key, keys, x, directions, down: y === 1, sampledAt: state.frame, remaining
      });
    }
    bufferChain(fighter, action, config.fighters[seat].actions);
  }
}

function matchesCommand(action: FighterAction, command: Command) {
  return action.slot === command.key &&
    (!action.direction || command.directions.includes(action.direction)) &&
    action.comboKeys?.every(key => command.keys?.includes(key)) !== false;
}

function bufferChain(f: FighterState, action: ActionDefinition | undefined, moves: FighterAction[]) {
  const attack = f.attack;
  if (!attack || !action?.chain || attack.frame >= action.chain.close || !f.ground) return;
  const queued = attack.queuedChain ?? [];
  const last = queued.length ? moves.find(move => move.id === queued.at(-1)) : action;
  const directional = moves.filter(move => move.direction && move.posture !== 'air' && !move.linkOnly);
  let link = isAttack(last) ? last.chain : undefined;
  while (link) {
    const { actionId } = link;
    const next = moves.find(move => move.id === actionId);
    if (!next) break;
    const index = f.buffer.findIndex(command => command.key === next.slot &&
      !directional.some(move => matchesCommand(move, command)));
    if (index < 0) break;
    f.buffer.splice(index, 1);
    queued.push(next.id);
    link = isAttack(next) ? next.chain : undefined;
  }
  if (queued.length) attack.queuedChain = queued;
}

function emitSwing(f: FighterState, action: ActionDefinition, seat: 0 | 1, events: CombatEvent[]) {
  events.push({ kind: 'swing', source: seat, x: f.x, y: f.y, actionId: action.id, facing: f.facing });
}

function cancelControl(fighter: FighterState) {
  fighter.attack = null;
  delete fighter.frogFollowup;
  fighter.dash = 0;
  fighter.dashActive = false;
  fighter.guarding = false;
  fighter.moving = false;
  fighter.buffer = [];
  delete fighter.pendingCounter;
}

export function clearBufferedInputs(state: MatchState) {
  for (const fighter of state.fighters) {
    fighter.buffer = [];
    delete fighter.pendingCounter;
    if (fighter.attack) delete fighter.attack.queuedChain;
  }
}

function startLaunched(fighter: FighterState) {
  cancelControl(fighter);
  fighter.launched = true;
}

function startKnockdown(fighter: FighterState, recovery: Recovery = { phase: 'fall' }) {
  const facing = recovery.facing ?? fighter.reaction?.facing ?? fighter.facing;
  cancelControl(fighter);
  delete fighter.launched;
  delete fighter.reaction;
  fighter.recovery = { ...recovery, facing };
  fighter.hitstun = 0;
  fighter.blockstun = 0;
  fighter.combo = 0;
  fighter.controlled = 0;
}

export function recoveryDuration(frames: number | undefined, defaultFrames: number) {
  return frames && Number.isInteger(frames) && frames > 0 ? frames : defaultFrames;
}

function landKnockdown(fighter: FighterState, seat: 0 | 1, rules: Ruleset, events: CombatEvent[], fromAir = false) {
  startKnockdown(fighter, { facing: fighter.recovery?.facing, phase: 'down', remaining: recoveryDuration(rules.knockdownFrames, DEFAULT_KNOCKDOWN_FRAMES) });
  fighter.push = 0;
  delete fighter.pushAccent;
  events.push({ kind: 'knockdown', source: seat, x: fighter.x, y: fighter.y, ...(fromAir && { reaction: 'air' as const }) });
}

function advanceRecovery(fighter: FighterState, seat: 0 | 1, rules: Ruleset, events: CombatEvent[]) {
  const recovery = fighter.recovery;
  if (!recovery) return false;
  if (recovery.phase === 'fall' || --recovery.remaining > 0) return true;
  if (recovery.phase === 'down') {
    fighter.recovery = { ...recovery, phase: 'rise', remaining: recoveryDuration(rules.riseFrames, DEFAULT_RISE_FRAMES) };
    events.push({ kind: 'rise', source: seat, x: fighter.x, y: fighter.y });
    return true;
  }
  fighter.recovery = null;
  return false;
}

function startAction(f: FighterState, action: FighterAction, seat: 0 | 1, events: CombatEvent[],
  energyCost = 0, queuedChain?: string[]) {
  const attack = isAttack(action) ? action : undefined;
  const tearCost = attack?.tearCost ?? 0;
  if (tearCost > 0 && (f.tearUnits ?? 0) < tearCost * TEAR_UNITS_PER_POINT) {
    events.push({ kind: 'tears-short', source: seat, x: f.x, y: f.y, actionId: action.id, amount: tearCost });
    return false;
  }
  const cost = energyCost;
  if (f.energy < cost) {
    events.push({ kind: 'ultimate-no-energy',
      source: seat, x: f.x, y: f.y, actionId: action.id, amount: cost });
    return false;
  }
  const prevLanded = f.attack?.landed;
  f.energy -= cost;
  if (tearCost) addTearUnits(f, -tearCost * TEAR_UNITS_PER_POINT);
  f.attack = {
    id: action.id, frame: 0, connected: false, landed: false,
    ...((attack?.awakenJo || attack?.frog === 'ascend') && cost > 0 && { refundableEnergy: cost }),
    ...(attack?.cinematicFreeze && { cinematicFreezeUntil: attack.startup }),
    ...(prevLanded && { prevLanded: true })
  };
  if (queuedChain?.length) f.attack.queuedChain = queuedChain;
  f.guarding = false;
  f.dash = 0;
  delete f.reaction;
  if (action.slot !== 'ULT' && (!attack?.swingOnActive || attack.startup <= (attack.swingLead ?? 0))) {
    events.push({ kind: 'swing', source: seat, x: f.x, y: f.y, actionId: action.id, facing: f.facing });
  }
  if (action.id === 'gaga-xiranite-burst') {
    events.push({ kind: 'xiranite-burst', source: seat, x: f.x, y: f.y, actionId: action.id, facing: f.facing });
  }
  return true;
}

function advanceAttack(fighter: FighterState, attack: Attack, action: ActionDefinition, input: InputFrame) {
  const end = action.startup + action.active;
  if (action.channel && attack.frame < end) {
    if (!isHeld(input, action.slot)) attack.released = true;
    if (!attack.released && attack.frame === end - 1) {
      if (action.channel === 'cry') return;
      const zeroTearCost = (action.tearCost ?? 0) === 0;
      if (!zeroTearCost) addTearUnits(fighter, -sprayUnitsPerTick);
      if (zeroTearCost ? (attack.sustainedFrames ?? 0) < 42 : fighter.tearUnits) {
        attack.sustainedFrames = (attack.sustainedFrames ?? 0) + 1;
        if (attack.sustainedFrames % sprayHitInterval === 0) {
          attack.connected = false;
          delete attack.connectedGroups;
        }
        return;
      }
    }
  }
  attack.frame++;
}

function summonEvent(summon: Summon, kind: CombatEvent['kind']): CombatEvent {
  const { source, x, y, facing, actionId } = summon;
  return { kind, source, x, y, facing, actionId };
}

function cinematicEntrance(state: MatchState, config: MatchConfig) {
  for (const seat of seats) {
    const action = attackFor(config, state, seat);
    if (action?.cinematicFreeze && state.fighters[seat].attack!.frame < action.startup) return { seat, action };
  }
}

export type UltimateDirection = 'up' | 'down';

export interface UltimateAvailability {
  action?: ActionDefinition;
  cost: number;
  reason?: UltimateUnavailable;
}

const postureMatches = (action: FighterAction, fighter: FighterState) =>
  action.posture === 'any' || (action.posture === 'ground') === Boolean(fighter.ground);

const exclusiveUltimate = (action: ActionDefinition) =>
  action.cinematicFreeze || action.cutIn || action.summon || action.timeStop;

export function ultimateAvailability(state: MatchState, config: MatchConfig, seat: 0 | 1,
  direction?: UltimateDirection, keys: readonly Command['key'][] = []): UltimateAvailability {
  const fighter = state.fighters[seat];
  const definition = config.fighters[seat];
  const matching = definition.actions.filter(isAttack).filter(action => action.slot === 'ULT' &&
    !(fighter.joAwakened && action.awakenJo) && (!action.requiresJo || fighter.joAwakened) &&
    action.direction === direction && action.comboKeys?.every(key => keys.includes(key)) !== false);
  const action = (fighter.joAwakened ? matching.find(move => move.requiresJo && postureMatches(move, fighter)) : undefined) ??
    matching.find(move => postureMatches(move, fighter)) ?? matching[0];
  if (!action) return { cost: 0, reason: 'unbound' };
  const cost = action.energyCost ?? definition.ultimateCost ?? 0;
  const check = { action, cost };
  if (state.cutIn || state.timeStop || state.summon?.phase === 'cut-in' || cinematicEntrance(state, config)) {
    return { ...check, reason: 'cinematic' };
  }
  if (!postureMatches(action, fighter)) return { ...check, reason: action.posture === 'air' ? 'air' : 'ground' };
  const current = attackFor(config, state, seat);
  const canCancel = fighter.attack?.landed && (current?.cancelOnHit?.includes(action.id) ||
    current?.cancelOnHit?.includes('ULT'));
  const canCancelCry = action.cutIn && current?.channel === 'cry';
  if (state.phase !== 'fight' || state.freeze > 0 || fighter.hp <= 0 || fighter.launched || fighter.hitstun ||
      fighter.blockstun || fighter.guardBreak || fighter.recovery || fighter.pendingCounter ||
      carriedBySummon(state, seat) || (fighter.attack ? !canCancel && !canCancelCry : action.linkOnly) ||
      ((action.cutIn || action.summon || action.timeStop) && (fighter.dash || fighter.push)) || !frogCanStart(action, fighter, state)) {
    return { ...check, reason: 'recovery' };
  }
  const pendingCutIn = seats.some(source => {
    const pending = attackFor(config, state, source)?.cutIn;
    return pending && state.fighters[source].attack!.frame < pending.at;
  });
  // A frozen entrance must not start on top of an already committed cut-in.
  if (((action.cutIn || action.summon || action.timeStop) && (state.summon || state.timeStop || pendingCutIn)) ||
      (action.cinematicFreeze && pendingCutIn)) return { ...check, reason: 'cinematic' };
  if (fighter.energy < cost) return { ...check, reason: 'energy' };
  if ((fighter.tearUnits ?? 0) < (action.tearCost ?? 0) * TEAR_UNITS_PER_POINT) {
    return { ...check, reason: 'tears' };
  }
  return check;
}

function rejectUltimate(fighter: FighterState, seat: 0 | 1, events: CombatEvent[],
  reason: UltimateUnavailable, action?: ActionDefinition, cost?: number) {
  const detail = { source: seat, x: fighter.x, y: fighter.y, actionId: action?.id, ultimateReason: reason };
  if (reason === 'energy') events.push({ ...detail, kind: 'ultimate-no-energy', amount: cost });
  else if (reason === 'tears') events.push({ ...detail, kind: 'tears-short', amount: action?.tearCost });
  else if (action?.cutIn && (reason === 'ground' || reason === 'recovery')) {
    events.push({ ...detail, kind: 'wave-unavailable', requirement: reason });
  } else events.push({ ...detail, kind: 'ultimate-unavailable' });
}

function startUltimates(state: MatchState, config: MatchConfig, events: CombatEvent[]) {
  const requests = seats.flatMap(seat => {
    const fighter = state.fighters[seat];
    const command = fighter.buffer.find(item => item.key === 'ULT');
    if (!command) return [];
    const direction = command.directions.find((item): item is UltimateDirection => item === 'up' || item === 'down');
    const { action, cost, reason } = ultimateAvailability(state, config, seat, direction, command.keys);
    // Retain a buffered command briefly while waiting for an ordinary cancel window.
    const bufferedNormal = ['frog', 'whale', 'banana'].includes(config.fighters[seat].id) &&
      attackFor(config, state, seat)?.slot === 'A' && !fighter.hitstun && !fighter.blockstun &&
      !fighter.guardBreak && !fighter.recovery && !fighter.launched;
    if (reason === 'recovery' && action && (!exclusiveUltimate(action) || bufferedNormal) && command.remaining > 1) return [];
    fighter.buffer = fighter.buffer.filter(item => item !== command);
    if (reason) {
      if (action || config.fighters[seat].actions.some(move => move.slot === 'ULT')) {
        rejectUltimate(fighter, seat, events, reason, action, cost);
      }
      return [];
    }
    return action ? [{ seat, fighter, command, action, cost }] : [];
  });

  let selected = requests;
  if (requests.length === 2 && requests.some(({ action }) => exclusiveUltimate(action))) {
    // A higher-cost request claims an exclusive entrance. Equal costs clash and neither pays.
    const [first, second] = requests;
    selected = first.cost === second.cost ? [] : [first.cost > second.cost ? first : second];
    for (const request of requests) {
      if (!selected.includes(request)) rejectUltimate(request.fighter, request.seat, events, 'contested', request.action);
    }
  }
  for (const { seat, fighter, command, action, cost } of selected) {
    const target = state.fighters[other(seat)];
    if (!fighter.attack && !fighter.dash && command.x) fighter.facing = command.x;
    startAction(fighter, action, seat, events, cost);
    startFrog(action, fighter, state, config, seat);
    fighter.buffer = fighter.buffer.filter(item => item.sampledAt !== command.sampledAt);
    fighter.moving = false;
    if (exclusiveUltimate(action)) {
      delete fighter.walk;
      clearBufferedInputs(state);
    }
    const { facing, x, y } = fighter;
    if (action.timeStop) {
      const range = action.timeStop.range;
      const dist = Math.hypot(target.x - fighter.x, (target.y - 60) - (fighter.y - 60));
      const inRange = range === undefined || (dist <= range && !protectedFromHit(state, config, other(seat)));
      if (inRange) {
        state.timeStop = {
          source: seat, actionId: action.id, frame: 0,
          teleportAt: action.timeStop.teleportAt,
          flickAt: action.timeStop.flickAt,
          releaseAt: action.timeStop.releaseAt
        };
      } else if (fighter.attack) {
        // Out-of-range or guarded against invulnerability: whiff cleanly into recovery.
        fighter.attack.frame = action.startup + action.active;
        events.push({ kind: 'whiff', source: seat, x, y, actionId: action.id, facing });
      }
      events.push({ kind: 'time-stop-start', source: seat, x, y, facing, actionId: action.id });
    } else if (action.cutIn) {
      events.push({ kind: 'wave-windup', source: seat, actionId: action.id, x, y, facing });
    }
    if (action.summon) {
      state.summon = {
        source: seat, actionId: action.id, ...aimSummon(config.arena, target, sideToward(fighter, target), state.arenaFrame),
        phase: 'cut-in', frame: 0
      };
      events.push(summonEvent(state.summon, 'summon-start'));
    }
    events.push({ kind: 'ultimate', source: seat, x, y, actionId: action.id, impactTier: 'ultimate' });
    for (const cue of action.audioTimeline ?? []) {
      if (cue.frame === 0) events.push({ kind: 'action-audio', source: seat, x, y,
        actionAudio: { attack: fighter.attack!, cue } });
    }
  }
  return {
    started: selected.map(request => request.seat),
    paused: Boolean(state.timeStop || state.summon?.phase === 'cut-in' || cinematicEntrance(state, config))
  };
}

function beginActionCutIn(state: MatchState, config: MatchConfig, events: CombatEvent[]) {
  for (const source of seats) {
    const fighter = state.fighters[source];
    const action = attackFor(config, state, source);
    if (!action?.cutIn || fighter.attack?.frame !== action.cutIn.at) continue;
    if (action.awakenJo) {
      fighter.joAwakened = true;
      delete fighter.attack!.refundableEnergy;
    }
    state.cutIn = { source, frame: 0, duration: action.cutIn.duration };
    clearBufferedInputs(state);
    events.push({ kind: 'wave-cut-in', source, actionId: action.id, x: fighter.x, y: fighter.y,
      facing: fighter.facing });
    return;
  }
}

function updateGuardWindow(fighter: FighterState, input: InputFrame, windowFrames: number) {
  if (input.y !== 1) {
    delete fighter.guardCounterLeft;
  } else if (!fighter.guarding || fighter.blockstun > 0) {
    fighter.guardCounterLeft = 0;
  } else {
    fighter.guardCounterLeft = fighter.guardCounterLeft === undefined
      ? windowFrames : Math.max(0, fighter.guardCounterLeft - 1);
  }
}

function sideToward(fighter: FighterState, opponent: FighterState): Side {
  return fighter.x === opponent.x ? fighter.facing : fighter.x < opponent.x ? 1 : -1;
}

function updateControl(
  state: MatchState, config: MatchConfig, seat: 0 | 1, input: InputFrame, events: CombatEvent[], justStarted: boolean
) {
  const f = state.fighters[seat];
  const opponent = state.fighters[other(seat)];
  const definition = config.fighters[seat];
  const wasMoving=f.moving;
  f.moving = false;
  if(f.hp<=0){f.attack=null;f.guarding=false;f.dash=0;return;}
  for (const counter of ['hitstun', 'blockstun', 'guardWait', 'slow'] as const) {
    if (f[counter] > 0) f[counter]--;
  }
  if (f.bombMark && --f.bombMark.remaining <= 0) delete f.bombMark;
  if (f.crystalMark && --f.crystalMark.remaining <= 0) delete f.crystalMark;
  if (f.guardBreak > 0 && --f.guardBreak === 0) {
    f.guard = Math.ceil(config.rules.guardMax / 2);
    f.guardWait = config.rules.guardDelay;
  }
  if (advanceRecovery(f, seat, config.rules, events)) return;
  if (justStarted) return;

  const locked = f.launched || f.hitstun > 0 || f.blockstun > 0 || f.guardBreak > 0;
  if (locked && f.combo > 0 && ++f.controlled >= config.rules.comboControlLimit) {
    if (f.ground) landKnockdown(f, seat, config.rules, events);
    else {
      startKnockdown(f);
      f.vy = Math.max(0, f.vy);
    }
    return;
  }
  if (f.reaction) {
    f.reaction.elapsed++;
    const landing = f.reaction.landedAt;
    if ((!f.hitstun && f.ground && (landing === undefined || f.reaction.elapsed - landing >= 5))) {
      delete f.reaction;
    }
  }

  if (f.launched) return;
  if (!locked) {
    f.combo = 0;
    f.controlled = 0;
  }
  if (f.pendingCounter) {
    const counter = definition.actions.find(action => action.id === f.pendingCounter);
    if (counter) startAction(f, counter, seat, events);
    delete f.pendingCounter;
    return;
  }


  let previousAction = actionFor(config, state, seat);
  if(f.attack?.id==='frog-crouch'){
    if(!locked&&f.ground&&input.held?.includes('C')){f.push=0;f.guarding=false;return;}
    f.attack=null;previousAction=undefined;
  }
  if (f.attack && previousAction) {
    const oldFrame = f.attack.frame;
    if (isAttack(previousAction)) {
      advanceAttack(f, f.attack, previousAction, input);
      if (previousAction.swingOnActive && f.attack.frame !== oldFrame) {
        if (f.attack.frame === previousAction.startup - (previousAction.swingLead ?? 0)) {
          emitSwing(f, previousAction, seat, events);
        } else if ((previousAction.standAttack === 'ora' || previousAction.standAttack === 'upper-ora') &&
          previousAction.hitTimeline?.some(window => window.from === f.attack!.frame)) {
          events.push({
            kind: 'swing', source: seat, x: f.x, y: f.y, facing: f.facing,
            actionId: previousAction.id, heavy: f.attack.frame >= 36
          });
        }
      }
    } else {
      f.attack.frame++;
    }
    const special = isAttack(previousAction) &&
      (previousAction.summon || previousAction.projectile || previousAction.channel || previousAction.detonateBomb);
    if (!special && f.attack.frame >= previousAction.startup + previousAction.active && !f.attack.connected) {
      events.push({ kind: 'whiff', source: seat, x: f.x, y: f.y });
      f.attack.connected = true;
    }
    if (f.attack.frame >= previousAction.startup + previousAction.active + previousAction.recovery + (f.attack.blockedRecovery ?? 0)) {
      f.attack = null;
      previousAction = undefined;
    }
  }

  if(f.frogFollowup){
    if(locked||!frogPowered(f,state)){delete f.frogFollowup;}
    else if(!f.attack||(f.attack.id==='frog-evade'&&f.attack.frame>=12)){
      delete f.frogFollowup;
      const laugh=definition.actions.find(a=>'frog' in a&&a.frog==='laugh') as ActionDefinition;
      f.buffer=[];startFrog(laugh,f,state,config,seat);startAction(f,laugh,seat,events);return;
    }
  }

  if (locked) {
    f.guarding = f.blockstun > 0 && f.guardBreak === 0 && f.hitstun === 0;
    return;
  }

  // Resolve Gaga's platform drop before her down+attack slide when both
  // buttons arrive together, or jump follows the slide before it becomes active.
  const dropCommand = f.buffer.find(command => command.key === 'jump' && command.down);
  const earlySlide = f.attack?.id === 'gaga-belly-slide' && previousAction &&
    f.attack.frame < previousAction.startup;
  if (definition.id === 'gaga' && dropCommand && f.ground && f.ground !== 'floor' &&
      (!f.attack || earlySlide)) {
    f.buffer = f.buffer.filter(command => command !== dropCommand &&
      !(command.key === 'A' && command.down && command.sampledAt === dropCommand.sampledAt));
    f.attack = null;
    delete f.reaction;
    f.ignorePlatform = f.ground;
    f.vy = 2;
    f.jumpCount = 0;
    f.secondApex = false;
    f.jumpOriginY = f.y;
    events.push({ kind: 'drop', source: seat, x: f.x, y: f.y });
    f.ground = null;
    f.guarding = false;
    f.dash = 0;
    return;
  }

  // A held crouch is a live intent, not a short press buffer. It becomes
  // eligible on the exact tick recovery ends, without cancelling the attack.
  if (definition.id === 'frog' && !f.attack && f.ground && !f.dash &&
      input.y !== -1 && input.held?.includes('C')) {
    const crouch = definition.actions.find(action => 'frog' in action && action.frog === 'crouch');
    if (crouch && frogCanStart(crouch, f, state) && startAction(f, crouch, seat, events)) {
      f.buffer = f.buffer.filter(command => command.key !== 'C');
      return;
    }
  }

  const chain = isAttack(previousAction) ? previousAction.chain : undefined;
  const currentAttack = f.attack;
  if (f.ground && currentAttack && chain && (!chain.requiresHit || currentAttack.landed) &&
    currentAttack.frame >= chain.open &&
    currentAttack.frame <= chain.close && currentAttack.queuedChain?.[0] === chain.actionId) {
    const next = definition.actions.find(action => action.id === chain.actionId);
    if (next && startAction(f, next, seat, events, 0, currentAttack.queuedChain.slice(1))) return;
    delete currentAttack.queuedChain;
  }

  const cancels = f.attack?.landed ? previousAction?.cancelOnHit : undefined;
  const canChain = f.attack && isAttack(previousAction) && (f.attack.guardLinked ||
    (previousAction.chainAfter !== undefined && f.attack.frame >= previousAction.chainAfter));
  const postureMoves = definition.actions.filter(action =>
    action.slot !== 'ULT' && !(isAttack(action) && (action.summon || action.cutIn || action.timeStop)) &&
    !(isAttack(action) && action.requiresNormal && f.joAwakened) &&
    !(isAttack(action) && action.requiresJo && !f.joAwakened) && postureMatches(action, f));
  const candidates = postureMoves.filter(action =>
    (f.attack ? (isAttack(previousAction) && previousAction.channel === 'cry' && action.id === 'banana-tilting-tear-sea') || cancels?.includes(action.id) || cancels?.includes(action.slot) ||
      (canChain && action.linkOnly && action.slot === previousAction?.slot && previousAction.cancelOnHit?.includes(action.id))
      : !action.linkOnly)
  );
  candidates.sort((a, b) => (b.comboKeys?.length ?? 0) - (a.comboKeys?.length ?? 0) ||
    Number(Boolean(b.direction)) - Number(Boolean(a.direction)) ||
    slotPriority.indexOf(a.slot) - slotPriority.indexOf(b.slot));
  for (const candidate of candidates) {
    const chordSize = candidate.comboKeys?.length ?? 0;
    const command = f.buffer.find(item => matchesCommand(candidate, item) &&
      (candidate.direction || !postureMoves.some(move => move.direction && !move.linkOnly &&
        (move.comboKeys?.length ?? 0) >= chordSize && matchesCommand(move, item))));
    if (!command) continue;
    let action = candidate;
    if (f.joAwakened && isAttack(candidate)) {
      const hasActiveBomb = Boolean(candidate.joDetonateReplacement) &&
        (opponent.bombMark?.source === seat ||
          state.projectiles.some(p => p.source === seat && p.actionId === candidate.joReplacement));
      const targetId = hasActiveBomb ? candidate.joDetonateReplacement : candidate.joReplacement;
      if (targetId) action = definition.actions.find(move => move.id === targetId) ?? candidate;
    }
    if (isAttack(action) && action.projectile?.kind === 'sheer-heart' &&
        state.projectiles.some(p => p.source === seat && p.actionId === action.id)) {
      f.buffer = f.buffer.filter(item => item !== command);
      continue;
    }
    if (action.id === 'banana-tilting-tear-sea' && (f.bananaWaveCooldownUntil ?? 0) > state.arenaFrame) {
      events.push({ kind: 'skill-unavailable', source: seat, x: f.x, y: f.y, actionId: action.id, requirement: 'recovery' });
      f.buffer = f.buffer.filter(item => item.sampledAt !== command.sampledAt);
      return;
    }
    const turretKind = isAttack(action) ? action.projectile?.turret : undefined;
    if (turretKind && (f.turretCooldownUntil?.[turretKind] ?? 0) > state.arenaFrame) {
      events.push({ kind: 'skill-unavailable', source: seat, x: f.x, y: f.y, actionId: action.id, requirement: 'recovery' });
      f.buffer = f.buffer.filter(item => item.sampledAt !== command.sampledAt);
      return;
    }
    if (isAttack(action) && action.plantPylon && (f.pylonCooldownUntil ?? 0) > state.arenaFrame) {
      events.push({ kind: 'skill-unavailable', source: seat, x: f.x, y: f.y, actionId: action.id, requirement: 'recovery' });
      f.buffer = f.buffer.filter(item => item.sampledAt !== command.sampledAt);
      return;
    }
    if (action.id === 'gaga-sword-slash' && (f.gagaSwordCooldownUntil ?? 0) > state.arenaFrame) {
      events.push({ kind: 'skill-unavailable', source: seat, x: f.x, y: f.y, actionId: action.id, requirement: 'recovery' });
      f.buffer = f.buffer.filter(item => item.sampledAt !== command.sampledAt);
      return;
    }
    if (!frogCanStart(action, f, state)) {
      events.push({ kind: 'skill-unavailable', source: seat, x: f.x, y: f.y, actionId: action.id,
        requirement: f.ground ? 'recovery' : 'ground' });
      f.buffer = f.buffer.filter(item => item.sampledAt !== command.sampledAt);
      return;
    }
    if (isAttack(action) && (action.whaleManaCost ?? 0) > (f.whaleMana ?? 0)) {
      events.push({ kind:'skill-unavailable', source:seat, x:f.x, y:f.y, actionId:action.id, requirement:'mana' });
      f.buffer = f.buffer.filter(item => item.sampledAt !== command.sampledAt);
      return;
    }
    const selectedId = isAttack(action) ? startWhale(action, f, state) : action.id;
    const selectedAction = definition.actions.find(move => move.id === selectedId) ?? action;
    if (!f.attack && !f.dash && command.x) {
      f.facing = action.direction === 'back' ? sideToward(f, opponent) : command.x;
    }
    if (!startAction(f, selectedAction, seat, events, isAttack(selectedAction) ? selectedAction.energyCost ?? 0 : 0)) {
      f.buffer = f.buffer.filter(item => item !== command);
      continue;
    }
    if (isAttack(action) && action.whaleManaCost) f.whaleMana = (f.whaleMana ?? 0) - action.whaleManaCost;
    if (selectedId === 'whale-eat' && f.whaleMana !== undefined) f.whaleMana = MAX_WHALE_MANA;
    if (selectedId === 'banana-tilting-tear-sea') f.bananaWaveCooldownUntil = state.arenaFrame + 60;
    if (turretKind) (f.turretCooldownUntil ??= {})[turretKind] = state.arenaFrame + turretCooldownTicks;
    if (isAttack(selectedAction) && selectedAction.plantPylon) f.pylonCooldownUntil = state.arenaFrame + pylonCooldownTicks;
    if (selectedId === 'gaga-sword-slash' && isAttack(selectedAction)) {
      f.gagaSwordCooldownUntil = state.arenaFrame + selectedAction.startup + selectedAction.active + selectedAction.recovery + gagaSwordCooldownTicks;
    }
    if (definition.id === 'frog' && isAttack(action)) startFrog(action, f, state, config, seat);
    const attack = isAttack(action) ? action : undefined;
    if (attack?.channel && !isHeld(input, action.slot)) f.attack!.released = true;
    f.buffer = f.buffer.filter(item => item !== command &&
      (item.sampledAt !== command.sampledAt || (attack?.chain && item.key === action.slot)));
    bufferChain(f, attack, definition.actions);
    return;
  }
  const bound=(f.bindUntil??0)>state.arenaFrame;
  const jump = bound ? undefined : f.buffer.find(command => command.key === 'jump');
  const dropping = Boolean(jump?.down && f.ground && f.ground !== 'floor');
  if (f.ground && jump && (!f.attack || (!dropping && cancels?.includes('jump')))) {
    f.buffer = f.buffer.filter(item => item.sampledAt !== jump.sampledAt || item.key === 'dash');
    if (!dropping && jump.x) f.facing = jump.x;
    f.attack = null;
    delete f.reaction;
    f.ignorePlatform = dropping ? f.ground : null;
    f.vy = dropping ? 2 : -definition.jump;
    f.jumpCount=dropping?0:1;f.secondApex=false;f.jumpOriginY=f.y;
    events.push({ kind: dropping ? 'drop' : 'jump', source: seat, x: f.x, y: f.y });
    f.ground = null;
    f.guarding = false;
    f.dash = 0;
    return dropping ? undefined : jump.x;
  }
  const dashCancel = Boolean(f.attack && cancels?.includes('dash') && f.buffer.some(command => command.key === 'dash'));
  const airborne = !f.ground;
  if (jump && airborne && !jump.down && !f.dash && !f.airJumpUsed && definition.airJump &&
      (!f.attack || cancels?.includes('jump'))) {
    f.buffer = f.buffer.filter(item => item.sampledAt !== jump.sampledAt || item.key === 'dash');
    f.attack = null;
    delete f.reaction;
    f.airJumpUsed = true;
    f.airActionUsed = true;
    f.vy = -definition.airJump;
    f.jumpCount=2;f.secondApex=false;
    events.push({ kind: 'air-jump', source: seat, x: f.x, y: f.y });
    return jump.x;
  }
  if (f.attack && !dashCancel) return;
  const dash = !bound && f.buffer.find(command => command.key === 'dash');
  if (dash && !f.dash && (!airborne || (definition.airDash && !f.airDashUsed))) {
    f.buffer = f.buffer.filter(item => item.sampledAt !== dash.sampledAt);
    const cost = config.rules.dashGuardCost?.[airborne ? 'air' : 'ground'] ?? 0;
    if (f.guard < cost) {
      events.push({ kind: 'dash-no-stamina', source: seat, x: f.x, y: f.y });
    } else {
      if (cost > 0) {
        f.guard -= cost;
        f.guardWait = config.rules.guardDelay;
      }
      if (dashCancel) f.attack = null;
      f.facing = dash.x || f.facing;
      f.dash = airborne ? 6 : 8;
      if(definition.id==='frog')startFrogDodge(f,state);
      if (airborne) f.airDashUsed = true;
      f.guarding = false;
      events.push({ kind: 'dash', source: seat, x: f.x, y: f.y, direction: f.facing, ...(f.joAwakened && { heavy: true }) });
      return;
    }
  }
  f.guarding = Boolean(f.ground && input.y === 1 && !f.dash);
  if (f.guarding && !f.attack && input.x && !bound) f.facing = input.x;
  if (!f.guarding && f.guardWait === 0 && state.frame % 3 === 0) {
    f.guard = Math.min(config.rules.guardMax, f.guard + 1);
  }
  f.moving = !f.guarding && Boolean(input.x || f.dash);
  if(wasMoving&&!f.moving)f.poseEvent={kind:'brake',tick:state.arenaFrame};
}

function releaseUnsupportedGround(fighter: FighterState, arena: ArenaDefinition, frame: number) {
  if (!fighter.ground || fighter.ground === 'floor') return;
  const support = arena.platforms.find(platform => platform.id === fighter.ground);
  if (support) {
    const deck = platformAt(support, frame);
    if (fighter.x >= deck.left && fighter.x <= deck.right) return;
  }
  fighter.ground = null;
  fighter.guarding = false;
  fighter.vy = 0;
  if (fighter.hitstun > 0 && !fighter.recovery) startLaunched(fighter);
}

function landingPlatform(arena: ArenaDefinition, fighter: FighterState, from: Position, frame: number, previousFrame: number) {
  let first: ReturnType<typeof platformContact>;
  for (const platform of arena.platforms) {
    if (platform.id === fighter.ignorePlatform) continue;
    const contact = platformContact(platform, frame, from, fighter, previousFrame);
    if (!contact || (first && contact.time >= first.time)) continue;
    if (fighter.x >= contact.surface.left && fighter.x <= contact.surface.right) first = contact;
  }
  return first?.surface;
}

function motion(
  state: MatchState, config: MatchConfig, seat: 0 | 1, input: InputFrame, events: CombatEvent[],
  previousArenaFrame = state.arenaFrame - 1
) {
  const f = state.fighters[seat];
  const definition = config.fighters[seat];
  const arena = config.arena;
  const action = attackFor(config, state, seat);
  const speedScale=frogPowered(f,state)?FROG_RULES.poweredSpeed:1;
  // Residual knockback can outlast hitstun. Once control returns, it must not
  // prevent the player from turning in the air while momentum winds down.
  if (!f.ground && input.x && !f.attack && !f.dash && !f.hitstun && !f.launched &&
      !f.blockstun && !f.guardBreak && !f.recovery && (f.bindUntil ?? 0) <= state.arenaFrame) {
    f.facing = input.x;
  }
  // Airborne laughter holds the caster, but interruption or rice binding still releases them.
  if (!f.ground && action && 'frog' in action && (action.frog==='laugh'||action.frog==='global') &&
      !f.hitstun && !f.recovery && (f.bindUntil??0)<=state.arenaFrame) {
    f.vy=0;f.push=0;f.moving=false;return false;
  }
  let move = 0;
  let walking = false;
  const speedFactor = f.slow && !f.push ? slowedSpeed : 1;
  const accent = f.pushAccent ?? 0;
  delete f.pushAccent;
  if (f.push !== 0) {
    move = f.push + Math.sign(f.push) * accent;
    if (accent > 0) f.pushAccent = -accent;
    f.push -= Math.sign(f.push) * Math.min(1, Math.abs(f.push));
  } else if (f.dash > 0) {
    move = definition.dash * f.facing * (definition.id==='frog'&&frogPowered(f,state)?2:1);
    f.dash--;
  } else if (f.attack && action) {
    const frame = f.attack.frame;
    if (frame >= (action.advanceFrom ?? 0) && frame < (action.advanceUntil ?? action.startup)) {
      move = f.facing * action.advance;
    }
    if (frame >= action.startup && frame < action.startup + action.active) {
      move = f.facing * (action.activeAdvance ?? 0);
    }
    const opp = state.fighters[other(seat)];
    // Keep 3A pounce from overshooting 200px+ once it already crossed behind the struck foe.
    if (action.id === 'banana-jo-pounce' && f.attack.landed && (f.x - opp.x) * f.facing >= 58) {
      move = 0;
    }
    // Keep 4A uppercut from stepping past a cornered foe chained right out of 3A.
    if (action.id === 'banana-jo-uppercut' && f.attack.prevLanded && frame < action.startup && move * f.facing > 0) {
      const gap = (opp.x - f.x) * f.facing;
      if (gap >= 0 && gap <= 54) move = 0;
    }
    if (action.standAttack === 'ora' && frame >= 28 && frame < 36 &&
        f.attack.standX !== undefined && f.attack.standFacing !== undefined) {
      f.facing = f.attack.standFacing;
      move = clamp((f.attack.standX - f.attack.standFacing * 28) - f.x, -42, 42);
    }
    if (!f.ground) move += Math.round(definition.airSpeed * (action.airControl ?? 0)) * speedScale * input.x;
    if (action.rise && frame === action.rise.at) {
      f.ground = null;
      f.vy = -action.rise.vy;
      f.ignorePlatform = null;
      move = f.facing * action.rise.vx;
    }
    if (action.dive) {
      if (frame < action.startup) {
        move = 0;
        f.vy = 0;
      } else if (frame < action.startup + action.active) {
        move = f.facing * action.dive.vx;
        f.vy = action.dive.vy;
      }
    }
    if (action.channel === 'spray' && frame < action.startup + action.active) {
      move = input.x * (f.ground ? definition.run : definition.airSpeed) * spraySpeed * speedScale;
      walking = Boolean(f.ground && move);
    }
  } else if (!f.hitstun && !f.launched && !f.blockstun && !f.guardBreak && !f.guarding && !f.recovery && !f.attack) {
    if (input.x && (f.bindUntil ?? 0) <= state.arenaFrame) f.facing = input.x;
    move = input.x * (f.ground ? definition.run : definition.airSpeed) * speedScale;
    walking = Boolean(f.ground && move);
  }
  const previousX = f.x;
  if ((f.bindUntil ?? 0) > state.arenaFrame) {
    move = 0; f.push = 0; f.moving = false; walking = false;
    delete f.pushAccent;
    if (!f.ground) f.vy = Math.max(6, f.vy);
  }
  f.x = clamp(f.x + move * speedFactor, arena.left, arena.right);
  releaseUnsupportedGround(f, arena, state.arenaFrame);
  if (f.ground) return walking;
  const previousY = f.y;
  const fixedDive = Boolean(f.attack && action?.dive && f.attack.frame < action.startup + action.active);
  if (!fixedDive && !(config.rules.airDashPauseGravity && f.dashActive && f.airDashUsed)) {
    f.vy += 1;
    f.y += f.vy;
    if (f.jumpCount === 2 && Math.abs(f.vy) <= 1) f.secondApex = true;
  } else if (fixedDive) {
    f.y += f.vy;
  }
  const platform = fixedDive && action?.dive?.piercePlatforms
    ? undefined
    : landingPlatform(arena, f, { x: previousX, y: previousY }, state.arenaFrame, previousArenaFrame);
  if (platform || (f.vy > 0 && f.y >= arena.floor)) {
    if (f.vy >= 5 && !f.recovery && !f.launched) events.push({
      kind: 'land', source: seat, x: f.x, y: platform?.y ?? arena.floor,
      ...(f.reaction?.kind === 'air' ? { reaction: 'air' as const } : {}),
      ...(action?.dive ? { actionId: action.id } : {})
    });
    const wasDiveCarry = Boolean(action?.dive && f.attack?.diveCarry);
    if (action?.dive && f.attack && f.attack.frame < action.startup + action.active) {
      f.attack.frame = action.startup + action.active;
      delete f.attack.diveCarry;
    }
    f.ground = platform?.id ?? 'floor';
    f.y = platform?.y ?? arena.floor;
    f.vy = 0;
    f.ignorePlatform = null;
    f.airActionUsed = false;
    f.airJumpUsed = false; f.airDashUsed = false;
    f.jumpCount=0;f.secondApex=false;
    if (f.launched || f.recovery?.phase === 'fall') landKnockdown(f, seat, config.rules, events, true);
    if (f.reaction?.kind === 'air') f.reaction.landedAt = f.reaction.elapsed;
    if (wasDiveCarry) {
      const victim = state.fighters[other(seat)];
      victim.x = clamp(f.x + f.facing * 44, arena.left, arena.right);
      victim.y = f.y;
      victim.ground = f.ground;
      victim.vy = 0;
      victim.ignorePlatform = null;
      victim.push = f.facing * 8;
      startKnockdown(victim);
    }
  }
  return false;
}

function separate(state: MatchState, config: MatchConfig, previous: Duo<Position>, waking: Duo<boolean>) {
  const [a, b] = state.fighters;
  if([a,b].some(f=>f.attack?.id==='frog-burrow'&&f.attack.frame<FROG_RULES.warpHidden))return;
  if (config.rules.dashPassThrough && (a.dashActive || b.dashActive)) return;
  if (attackFor(config, state, 0)?.passThrough || attackFor(config, state, 1)?.passThrough) return;
  const arena = config.arena;
  const width = (config.fighters[0].bodyWidth + config.fighters[1].bodyWidth) / 2;
  if (Math.abs(a.y - b.y) >= 82 ||
      (a.recovery && a.recovery.phase !== 'fall') || (b.recovery && b.recovery.phase !== 'fall')) return;
  const leftSeat = previous[0].x < previous[1].x ? 0 : previous[0].x > previous[1].x ? 1 : a.facing === 1 ? 0 : 1;
  const left = state.fighters[leftSeat];
  const right = state.fighters[other(leftSeat)];
  const penetration = width - (right.x - left.x);
  if (penetration <= 0) return;
  if (waking[0] || waking[1]) {
    // Restore body collision without shoving the recovering fighter off its support.
    if (waking[0] && waking[1]) return;
    const recovered = waking[leftSeat] ? left : right;
    const standing = waking[leftSeat] ? right : left;
    const distance = waking[leftSeat] ? width : -width;
    const x = recovered.x + distance;
    standing.x = clamp(x < arena.left || x > arena.right ? recovered.x - distance : x, arena.left, arena.right);
    return;
  }
  left.x = clamp(left.x - penetration / 2, arena.left, arena.right - width);
  right.x = clamp(right.x + penetration / 2, arena.left + width, arena.right);
  left.x = Math.min(left.x, right.x - width);
  right.x = Math.max(right.x, left.x + width);
}

type HitProfile = Pick<ActionDefinition, 'id' | 'damage' | 'hitstun' | 'blockstun' | 'guardCost' |
  'push' | 'lift' | 'stop' | 'impact' | 'unblockable' | 'slow' | 'hitTimeline' | 'knockdown' | 'feedback' | 'guardHitsToBreak' | 'fixedDamage' | 'guardBreaker'> &
  Partial<Pick<ActionDefinition, 'slot' | 'pose' | 'dive' | 'energyGain' | 'applyCrystalMark' | 'shatterCrystal'>>;

interface Contact {
  entityId?: number;
  source: 0 | 1;
  target: 0 | 1;
  action: HitProfile;
  attack?: Attack;
  group?: string;
  earnsTears?: boolean;
  blocked: boolean;
  groundedRice?: boolean;
  counterAction?: string;
  facing: Side;
  x: number;
  y: number;
}

function counterForContact(state: MatchState, config: MatchConfig, seat: 0 | 1) {
  const defender = state.fighters[seat];
  if (!defender.ground) return;
  const counter=config.fighters[seat].guardCounter;
  if (defender.guarding && (counter?.whileGuarding || defender.guardCounterLeft)) return counter?.actionId;
  const stance = actionFor(config, state, seat);
  if (stance && 'counterTo' in stance && defender.attack && isActiveFrame(stance, defender.attack.frame)) {
    return stance.counterTo;
  }
}

function contactHurtboxes(state: MatchState, config: MatchConfig, seat: 0 | 1) {
  const fighter = state.fighters[seat];
  return hurtRegionsFor(config.fighters[seat], actionFor(config, state, seat), fighter.attack?.frame ?? 0)
    .map(box => worldBox(box, fighter.x, fighter.y, fighter.facing));
}

function protectedFromHit(state: MatchState, config: MatchConfig, seat: 0 | 1) {
  const fighter = state.fighters[seat];
  return Boolean(fighter.recovery || (config.rules.dashInvulnerable && fighter.dashActive) ||
    carriedBySummon(state, seat));
}

function collectContacts(state: MatchState, config: MatchConfig, events: CombatEvent[]): Contact[] {
  return seats.flatMap(source => {
    const target = other(source);
    const f = state.fighters[source];
    const defender = state.fighters[target];
    const action = actionFor(config, state, source);
    const attack = f.attack;
    if (!isAttack(action) || !attack || !isActiveFrame(action, attack.frame)) return [];
    const windows = hitWindowsFor(action, attack.frame);
    const ox = attack.standX ?? f.x;
    const oy = attack.standY ?? f.y;
    const ofacing = attack.standFacing ?? f.facing;
    for (const window of windows) {
      const boxes = window.boxes.map(box => worldBox(box, ox, oy, ofacing));
      damageDestructiblesInBoxes(state, config, source, boxes, window.damage ?? action.damage, attack, events, window.group);
    }
    if ((attack.connected && !attack.connectedGroups) || (protectedFromHit(state, config, target) &&
        !(action.guardBreaker && defender.dashActive && !defender.recovery))) return [];
    const hurtboxes = contactHurtboxes(state, config, target);
    const facing = action.radial ? (defender.x < f.x ? -1 : 1) : (defender.x === ox ? ofacing : defender.x > ox ? 1 : -1);
    const frontal = !action.unblockable && defender.facing === -facing;
    const counterAction = frontal ? counterForContact(state, config, target) : undefined;
    for (const window of windows) {
      if (attack.connectedGroups?.includes(window.group)) continue;
      for (const box of window.boxes) {
        const hitbox = worldBox(box, ox, oy, ofacing);
        const hurtbox = hurtboxes.find(hurt => overlap(hitbox, hurt) && (!action.radial ||
          Math.hypot(Math.max(hurt.x, Math.min(f.x, hurt.x + hurt.w)) - f.x,
            Math.max(hurt.y, Math.min(f.y - 65, hurt.y + hurt.h)) - (f.y - 65)) <= action.hitbox.w / 2));
        if (!hurtbox) continue;
        // An ordinary close-range normal from a platform rewards intercepting
        // someone jumping up from below. Keep authored zero recoil, hitboxes,
        // skill/projectile behaviour and guard/counter handling intact.
        const intercept = action.slot === 'A' && !action.direction && !action.projectile && !action.summon &&
          !action.radial && !action.standAttack && f.ground && f.ground !== 'floor' && !defender.ground &&
          defender.y > f.y && defender.vy < 0 && !defender.guarding && !counterAction;
        const push = window.push ?? action.push;
        return [{
          source, target, attack, group: window.group, earnsTears: action.slot === 'A',
          action: {
            ...action,
            damage: window.damage ?? action.damage,
            hitstun: window.hitstun ?? action.hitstun,
            blockstun: window.blockstun ?? action.blockstun,
            guardCost: window.guardCost ?? action.guardCost,
            push: intercept ? Math.round(push * 1.15 * 1000) / 1000 : push,
            lift: (action.liftRequiresPrevHit && !attack.prevLanded) ? 0 : (window.lift ?? action.lift),
            stop: window.stop ?? action.stop,
            knockdown: window.knockdown ?? action.knockdown
          },
          facing, counterAction, blocked: frontal && defender.guarding,
          x: (Math.max(hitbox.x, hurtbox.x) + Math.min(hitbox.x + hitbox.w, hurtbox.x + hurtbox.w)) / 2,
          y: (Math.max(hitbox.y, hurtbox.y) + Math.min(hitbox.y + hitbox.h, hurtbox.y + hurtbox.h)) / 2
        }];
      }
    }
    return [];
  });
}

function advanceSummon(state: MatchState, config: MatchConfig, previous: Duo<Position>,
  events: CombatEvent[]): Contact | undefined {
  const summon = state.summon;
  if (!summon || summon.phase === 'cut-in') return;
  summon.frame++;
  if (summon.phase === 'impact') {
    if (summon.frame >= summonImpactFrames) delete state.summon;
    return;
  }
  const { source, actionId, x, y } = summon;
  const target = other(source);
  const defender = state.fighters[target];
  const tip = dijiangTip(summon, summon.frame / summonFallFrames);
  if (!summon.carry && defender.y < y && !protectedFromHit(state, config, target)) {
    const from = dijiangTip(summon, (summon.frame - 1) / summonFallFrames);
    // Test the sweep in the defender's moving frame of reference.
    from.x += defender.x - previous[target].x;
    from.y += defender.y - previous[target].y;
    if (contactHurtboxes(state, config, target).some(box =>
      segmentBoxTime(from, tip, box, summonCatchRadius) !== undefined)) {
      summon.carry = { x: defender.x, y: defender.y, frame: summon.frame };
      defender.ground = null;
      defender.ignorePlatform = null;
      if (defender.attack?.refundableEnergy) defender.energy = Math.min(MAX_ENERGY, defender.energy + defender.attack.refundableEnergy);
      defender.attack = null;
      defender.buffer = [];
      defender.dash = 0;
      defender.push = 0;
      defender.vy = 0;
      defender.moving = false;
      defender.guarding = false;
      delete defender.walk;
      defender.reaction = { kind: 'air', elapsed: 0, facing: summon.facing === 1 ? -1 : 1 };
      events.push({ ...summonEvent(summon, 'summon-catch'), x: defender.x, y: defender.y - 54 });
    }
  }
  const carried = summon.carry;
  if (summon.frame < summonFallFrames) {
    if (carried) {
      const start = dijiangTip(summon, carried.frame / summonFallFrames);
      const progress = (tip.y - start.y) / (y - start.y);
      const nextY = carried.y + (y - carried.y) * progress;
      defender.x = carried.x + (x - carried.x) * progress;
      defender.vy = nextY - defender.y;
      defender.y = nextY;
      if (defender.reaction) defender.reaction.elapsed = summon.frame - carried.frame;
    }
    return;
  }
  if (carried) {
    defender.x = x;
    defender.y = y;
    defender.vy = 0;
    defender.ground = 'floor';
  }
  summon.phase = 'impact';
  summon.frame = 0;
  events.push(summonEvent(summon, 'summon-impact'));
  const action = config.fighters[source].actions.filter(isAttack).find(move => move.id === actionId);
  if (!action || (!carried && protectedFromHit(state, config, target)) || (defender.ground && defender.ground !== 'floor') ||
    Math.abs(defender.x - x) > summonArea.halfWidth ||
    defender.y < y - summonArea.above || defender.y > y + summonArea.below) return;
  const facing = defender.x === x ? summon.facing : defender.x > x ? 1 : -1;
  return { source, target, action: carried ? { ...action, lift: 0 } : action,
    blocked: false, facing, x: defender.x, y: defender.y - 62 };
}

function closestPoint(box: Box, x: number, y: number) {
  return { x: clamp(x, box.x, box.x + box.w), y: clamp(y, box.y, box.y + box.h) };
}

function blastCenterY(event: CombatEvent) {
  return event.kind === 'tear-splash' && !event.surface ? event.y : event.y - 7;
}

function collectBlastContact(state: MatchState, config: MatchConfig, event: CombatEvent, action: HitProfile,
  contacts: Contact[]) {
  const { source, x, y, radius = 0 } = event;
  const target = other(source);
  const defender = state.fighters[target];
  if (protectedFromHit(state, config, target)) return;
  const centerY = blastCenterY(event);
  const grenade = event.kind === 'grenade-impact';
  const candidates = contactHurtboxes(state, config, target).map(box => {
    const point = closestPoint(box, x, centerY);
    return { point, distance: Math.hypot((grenade ? defender.x : point.x) - x, point.y - centerY) };
  });
  candidates.sort((a, b) => a.distance - b.distance);
  const { point, distance } = candidates[0] ?? { point: { x, y }, distance: Infinity };
  if (distance >= radius) return;
  const facing = defender.x === x ? event.facing ?? 1 : defender.x > x ? 1 : -1;
  contacts.push({
    source, target, facing, ...point, earnsTears: event.kind === 'tear-splash',
    counterAction: !action.unblockable && defender.facing === -facing ? counterForContact(state, config, target) : undefined,
    blocked: !action.unblockable && defender.guarding && defender.facing === -facing,
    action: grenade ? { ...action, damage: Math.round(action.damage * (1 - .8 * distance / radius)) } : action
  });
}

function explodeProjectile(state: MatchState, config: MatchConfig, action: ActionDefinition, event: CombatEvent,
  contacts: Contact[], events: CombatEvent[]) {
  events.push(event);
  collectBlastContact(state, config, event, action, contacts);
  const centerY = blastCenterY(event);
  damageDestructiblesInRadius(state, config, event.source, event.x, centerY, event.radius ?? 0, action.damage, events);
}

function advanceProjectile(state: MatchState, config: MatchConfig, projectile: Projectile,
  action: ActionDefinition, nextX: number, nextY: number, contacts: Contact[], events: CombatEvent[], previous?: Duo<Position>) {
  const { arena } = config;
  const { source, facing } = projectile;
  const next = { x: clamp(nextX, arena.left, arena.right), y: nextY };
  const { kind, radius, halfWidth, turret, blastRadius } = action.projectile!;
  const impact = kind === 'kq-orb'
    ? null
    : kind === 'crate' || kind === 'grenade' || kind === 'tear' || kind === 'sheer-heart'
    ? landingImpact(arena, projectile, next, kind === 'sheer-heart' ? 0 : radius, state.arenaFrame,
        turret === 'howitzer' || kind === 'tear')
    : floorImpact(arena, projectile, next);
  const explodesOnLanding = kind === 'grenade' || kind === 'tear';
  const disappearsOnHit = kind === 'bolt' || kind === 'kq-orb' || kind === 'spark' || kind === 'sword-wave';
  const travel = impact?.time ?? 1;
  const target = other(source);
  const defender = state.fighters[target];
  let hit: { box: Box; time: number } | undefined;
  if (kind !== 'grenade' && kind !== 'sheer-heart' && !projectile.connected && !protectedFromHit(state, config, target)) {
    for (const box of contactHurtboxes(state, config, target)) {
      // Sweep relative to a dashing defender as well as the projectile, so
      // opposite high-speed movement cannot skip an overlap between ticks.
      const from = previous && defender.dashActive ? {
        x: projectile.x + defender.x - previous[target].x,
        y: projectile.y + defender.y - previous[target].y
      } : projectile;
      const time = segmentBoxTime(from, next, box, radius, halfWidth);
      if (time !== undefined && (!hit || time < hit.time)) hit = { box, time };
    }
  }
  if (!explodesOnLanding && kind !== 'sheer-heart') {
    const dmg = attackDamage(Math.max(1, Math.round(action.damage)), config.rules);
    const maxHitTime = disappearsOnHit ? (hit?.time ?? 1) : 1;
    const targets: { time: number; apply: () => void }[] = [];
    for (const tower of opposingTurrets(state, source)) {
      if (projectile.hitTurrets?.includes(tower.kind)) continue;
      const time = segmentBoxTime(projectile, next, turretBox(tower), radius, halfWidth);
      if (time !== undefined) targets.push({ time, apply: () => {
        (projectile.hitTurrets ??= []).push(tower.kind);
        damageTurret(state, tower, events, dmg);
      }});
    }
    const pylon = opposingPylon(state, source);
    if (pylon && !projectile.hitPylon) {
      const time = segmentBoxTime(projectile, next, pylonBox(pylon), radius, halfWidth);
      if (time !== undefined) targets.push({ time, apply: () => {
        projectile.hitPylon = true;
        damagePowerPylon(state, pylon, events, dmg);
      }});
    }
    for (const otherProj of state.projectiles) {
      if (otherProj.source === source || (otherProj.hp ?? 0) <= 0 ||
          (otherProj.id !== undefined && projectile.hitProjectiles?.includes(otherProj.id))) continue;
      const box = projectileHurtbox(otherProj, projectileKindFor(config, otherProj));
      if (!box) continue;
      const time = segmentBoxTime(projectile, next, box, radius, halfWidth);
      if (time !== undefined) targets.push({ time, apply: () => {
        if (otherProj.id !== undefined) (projectile.hitProjectiles ??= []).push(otherProj.id);
        otherProj.hp = Math.max(0, otherProj.hp! - dmg);
        if (otherProj.hp === 0) {
          events.push({ kind: 'whiff', source: otherProj.source, x: otherProj.x, y: otherProj.y, actionId: otherProj.actionId });
        }
      }});
    }
    for (const entity of state.entities ?? []) {
      if (entity.owner === source || (entity.hp ?? 0) <= 0 || projectile.hitEntities?.includes(entity.id)) continue;
      const box = destructibleEntityBox(entity);
      if (!box) continue;
      const time = segmentBoxTime(projectile, next, box, radius, halfWidth);
      if (time !== undefined) targets.push({ time, apply: () => {
        (projectile.hitEntities ??= []).push(entity.id);
        entity.hp = Math.max(0, entity.hp! - dmg);
        if (entity.hp === 0) {
          events.push({ kind: 'whiff', source: entity.owner, x: entity.x, y: entity.y, actionId: entity.definition.id });
        }
      }});
    }
    targets.sort((a, b) => a.time - b.time);
    let stopped = false;
    for (const entry of targets) {
      if (entry.time > travel || entry.time > maxHitTime) break;
      entry.apply();
      if (disappearsOnHit) { stopped = true; break; }
    }
    state.projectiles = state.projectiles.filter(proj => proj.hp === undefined || proj.hp > 0);
    if (state.entities?.length) state.entities = state.entities.filter(entity => entity.hp === undefined || entity.hp > 0);
    if (stopped) return false;
  }
  if (hit && hit.time <= travel) {
    const { box: hurtbox, time: hitTime } = hit;
    const contact = closestPoint(hurtbox, projectile.x + (next.x - projectile.x) * hitTime,
      projectile.y + (next.y - projectile.y) * hitTime);
    if (kind === 'tear') {
      explodeProjectile(state, config, action, { kind: 'tear-splash', source, ...contact, facing,
        radius: blastRadius ?? radius, actionId: action.id }, contacts, events);
      return false;
    }
    projectile.connected = true;
    const blocked = !action.unblockable && defender.guarding && defender.facing === -facing;
    const counterAction = !action.unblockable && defender.facing === -facing ? counterForContact(state, config, target) : undefined;
    if (kind === 'kq-orb' && !blocked && !counterAction && action.projectile?.markFrames) {
      defender.bombMark = { source, remaining: action.projectile.markFrames };
      events.push({ kind: 'kq-plant', source, x: contact.x, y: contact.y, facing, actionId: action.id });
    }
    contacts.push({
      source, target, action, facing, earnsTears: action.slot === 'A',
      counterAction,
      blocked,
      ...contact
    });
    if (disappearsOnHit) return false;
  }
  if (impact) {
    if (kind === 'sheer-heart') {
      projectile.x = next.x;
      projectile.y = impact.surface.y;
      projectile.vy = 0;
      return true;
    }
    if (kind === 'crate' && turret) {
      const support = arena.platforms.find(platform => platform.travel && platform.id === impact.surface.id);
      deployTurret(state, turret, source, impact.x, impact.surface.y, facing, events, support?.id);
    } else if (explodesOnLanding && blastRadius) {
      const event: CombatEvent = { kind: kind === 'tear' ? 'tear-splash' : 'grenade-impact', source, x: impact.x, y: impact.surface.y,
        facing, radius: blastRadius, actionId: action.id };
      if (kind === 'tear') event.surface = { left: impact.surface.left, right: impact.surface.right };
      explodeProjectile(state, config, action, event, contacts, events);
    } else if (kind !== 'bolt' && kind !== 'spark' && kind !== 'sword-wave') {
      const { y, left, right } = impact.surface;
      events.push({ kind: 'pole-impact', source, x: impact.x, y, actionId: action.id, facing, surface: { left, right } });
      if (!projectile.connected) events.push({ kind: 'whiff', source, x: impact.x, y, actionId: action.id, facing });
    }
    return false;
  }
  if ((kind === 'bolt' || kind === 'wave' || kind === 'spark' || kind === 'sword-wave') &&
      (next.x !== nextX || nextY < 0 || nextY > arena.floor)) return false;
  if (kind === 'kq-orb') {
    if (next.x !== nextX) return false;
    projectile.x = next.x;
    projectile.y = clamp(next.y, 48, arena.floor - radius);
    return true;
  }
  projectile.x = next.x;
  projectile.y = next.y;
  if (next.x !== nextX) projectile.vx = 0;
  return true;
}

function moveProjectiles(state: MatchState, config: MatchConfig, contacts: Contact[], events: CombatEvent[], previous: Duo<Position>) {
  state.projectiles = state.projectiles.filter(projectile => {
    const action = config.fighters[projectile.source].actions.filter(isAttack).find(move => move.id === projectile.actionId);
    if (!action?.projectile) return false;
    if (action.projectile.kind === 'kq-orb') {
      const caster = state.fighters[projectile.source];
      const casterAction = attackFor(config, state, projectile.source);
      if (!projectile.boosted && isAttack(casterAction) && !casterAction.projectile && caster.attack &&
          isActiveFrame(casterAction, caster.attack.frame)) {
        const orbBox: Box = { x: projectile.x - 24, y: projectile.y - 24, w: 48, h: 48 };
        const hitsOrb = hitWindowsFor(casterAction, caster.attack.frame).some(win =>
          win.boxes.some(b => overlap(worldBox(b, caster.x, caster.y, caster.facing), orbBox)));
        if (hitsOrb) {
          projectile.vx = caster.facing * 20;
          projectile.vy = 0;
          projectile.facing = caster.facing;
          projectile.boosted = true;
        }
      }
      if (!projectile.boosted && action.projectile.homing && (projectile.age ?? 0) < 90) {
        const opp = state.fighters[other(projectile.source)];
        const ahead = (opp.x - projectile.x) * projectile.facing;
        const dy = (opp.y - 68) - projectile.y;
        // Soft forward homing only while the target is ahead within 360 units; never U-turns backward.
        if (ahead > 0 && ahead <= 360) {
          const steer = Math.min(.22, action.projectile.homing);
          projectile.vy = clamp(projectile.vy + clamp(dy * .02, -steer, steer), -2.2, 2.2);
          projectile.vx = projectile.facing * clamp(Math.abs(projectile.vx) + .05, 6.5, 9.5);
        } else {
          projectile.vy *= .92;
        }
      }
    }
    if (action.projectile.kind === 'sheer-heart') {
      const opp = state.fighters[other(projectile.source)];
      if (projectile.locked === undefined) {
        // Patrol straight in spawn direction without tracking until enemy enters sensor radius.
        const dist = Math.hypot(opp.x - projectile.x, (opp.y - 40) - (projectile.y - 20));
        if (dist <= 225 && !protectedFromHit(state, config, other(projectile.source))) {
          projectile.locked = 0;
          events.push({
            kind: 'kq-lock', source: projectile.source, x: projectile.x, y: projectile.y - 24,
            facing: opp.x >= projectile.x ? 1 : -1, actionId: action.id
          });
        } else {
          projectile.vx = projectile.facing * 4.6;
        }
      }
      if (projectile.locked !== undefined) {
        const dx = opp.x - projectile.x;
        if (Math.abs(dx) > 14) {
          const dir: Side = dx > 0 ? 1 : -1;
          projectile.vx = dir * 11.5;
          projectile.facing = dir;
        } else {
          projectile.vx = 0;
        }
      }
    }
    const flies = advanceProjectile(state, config, projectile, action,
      projectile.x + projectile.vx, projectile.y + projectile.vy, contacts, events, previous);
    projectile.vy += action.projectile.gravity;
    if (projectile.locked !== undefined) {
      projectile.locked++;
      if (flies && projectile.locked >= 42) {
        explodeProjectile(state, config, action, {
          kind: 'kq-detonate', source: projectile.source, x: projectile.x, y: projectile.y - 20,
          facing: projectile.facing, radius: action.projectile.blastRadius ?? 165, actionId: action.id
        }, contacts, events);
        return false;
      }
      return flies;
    }
    if (action.projectile.life !== undefined) {
      projectile.age = (projectile.age ?? 0) + 1;
      if (flies && projectile.age >= action.projectile.life) {
        if (action.projectile.kind === 'sheer-heart') {
          explodeProjectile(state, config, action, {
            kind: 'kq-detonate', source: projectile.source, x: projectile.x, y: projectile.y - 20,
            facing: projectile.facing, radius: action.projectile.blastRadius ?? 155, actionId: action.id
          }, contacts, events);
        }
        return false;
      }
      return flies;
    }
    return flies;
  });
  for (const source of seats) {
    const fighter = state.fighters[source];
    const action = attackFor(config, state, source);
    const throwData = action?.projectile;
    if (!action || fighter.attack?.frame !== action.startup || fighter.attack.projectileSpawned) continue;
    if (action.plantPylon) {
      fighter.attack.projectileSpawned = true;
      const pylonX = clamp(fighter.x + fighter.facing * (action.plantPylon.offsetX ?? 54), config.arena.left + 28, config.arena.right - 28);
      let pylonY = config.arena.floor;
      let support: string | undefined;
      for (const platform of config.arena.platforms) {
        const surface = platformAt(platform, state.arenaFrame);
        if (pylonX >= surface.left + 12 && pylonX <= surface.right - 12 && surface.y >= fighter.y - 2 && surface.y <= pylonY) {
          pylonY = surface.y;
          support = platform.travel ? platform.id : undefined;
        }
      }
      plantPowerPylon(state, source, pylonX, pylonY, fighter.facing, action.plantPylon.radius, action.plantPylon.duration, events, support);
    }
    if (!throwData) continue;
    fighter.attack.projectileSpawned = true;
    if (throwData.kind === 'sheer-heart') {
      state.projectiles = state.projectiles.filter(p => !(p.source === source && p.actionId === action.id));
    }
    const { facing } = fighter;
    const id = state.nextProjectileId ?? 0;
    state.nextProjectileId = id + 1;
    const destructibleHp = throwData.kind === 'sheer-heart' ? 90 : throwData.kind === 'kq-orb' ? 45 : undefined;
    const projectile: Projectile = {
      id, actionId: action.id, source, facing, connected: false,
      x: clamp(fighter.x + facing * throwData.x, config.arena.left, config.arena.right),
      y: fighter.y + throwData.y, vx: facing * throwData.vx, vy: throwData.vy,
      ...(destructibleHp !== undefined && { hp: destructibleHp, maxHp: destructibleHp })
    };
    if (throwData.life !== undefined) projectile.age = 0;
    if (throwData.reach === 0) {
      state.projectiles.push(projectile);
      continue;
    }
    const scale = throwData.reach / Math.hypot(projectile.vx, projectile.vy);
    if (advanceProjectile(state, config, projectile, action,
      projectile.x + projectile.vx * scale, projectile.y + projectile.vy * scale, contacts, events)) {
      state.projectiles.push(projectile);
    }
  }
}

type LandedTier = Exclude<ImpactTier, 'guard' | 'guard-break' | 'parry'>;
const impactRank: Record<LandedTier, number> = { light: 1, medium: 2, heavy: 3, launch: 4, ultimate: 5 };
const stopRange: Record<ImpactTier, readonly [number, number]> = {
  light: [2, 3], medium: [3, 4], heavy: [4, 5], launch: [4, 6], ultimate: [5, 6],
  guard: [1, 2], 'guard-break': [4, 4], parry: [1, 3]
};

function landedTier(action: HitProfile): LandedTier {
  if (action.slot === 'ULT') return 'ultimate';
  if (action.lift) return 'launch';
  if (action.knockdown || action.pose === 'finish') return 'heavy';
  return action.impact ?? (Math.abs(action.push) >= 12 ? 'heavy'
    : Math.abs(action.push) >= 7 || action.damage >= 80 ? 'medium' : 'light');
}

function contactStop(tier: ImpactTier, authored: number) {
  // Zero- and single-frame packets are intentionally soft, including late hits in sustained supers.
  if (authored < 2 && tier !== 'guard-break') return authored;
  return clamp(authored, ...stopRange[tier]);
}

function reactionKind(tier: LandedTier, airborne: boolean): 'air' | 'heavy' | 'light' {
  return airborne ? 'air' : impactRank[tier] >= impactRank.heavy ? 'heavy' : 'light';
}

function applyLandedResponse(defender: FighterState, landed: Contact[], frame: number) {
  // Keep the strongest physical reaction without allowing a weaker overlapping contact to erase stun.
  landed.sort((a, b) =>
    Number(Boolean(b.action.knockdown)) - Number(Boolean(a.action.knockdown)) ||
    Math.abs(b.action.lift) - Math.abs(a.action.lift) ||
    impactRank[landedTier(b.action)] - impactRank[landedTier(a.action)] ||
    Math.abs(b.action.push) - Math.abs(a.action.push) ||
    b.action.hitstun - a.action.hitstun ||
    Number(b.facing !== defender.facing) - Number(a.facing !== defender.facing));
  const { action, facing } = landed[0];
  const tier = landedTier(action);
  const carryDive = landed.find(hit => hit.action.dive?.carryTarget && hit.attack);
  defender.hitstun = Math.max(...landed.map(hit => hit.action.hitstun));
  defender.blockstun = 0;
  defender.guarding = false;
  defender.moving = false;
  defender.push = carryDive ? 0 : facing * action.push;
  // Front-load strong recoil on the first playable tick, then repay it on the next.
  // This gives the impact a sharper start while preserving unobstructed travel.
  if (!carryDive && impactRank[tier] >= impactRank.heavy && Math.abs(action.push) >= 6) {
    defender.pushAccent = Math.min(4, Math.abs(action.push) / 4);
  } else {
    delete defender.pushAccent;
  }
  if (carryDive) {
    carryDive.attack!.diveCarry = true;
    defender.ground = null;
    defender.vy = carryDive.action.dive!.vy;
    defender.hitstun = Math.max(defender.hitstun, 30);
  } else if (action.lift) {
    defender.ground = null;
    defender.vy = -action.lift;
  }
  const airborne = !defender.ground;
  const reaction = reactionKind(tier, airborne);
  defender.poseEvent = { kind: action.lift ? 'launch' : reaction === 'heavy' ? 'heavy' : 'hurt', tick: frame };
  defender.reaction = { kind: reaction, elapsed: 0, facing: facing === 1 ? -1 : 1 };
  if (action.knockdown && !carryDive) startKnockdown(defender);
  else if (airborne && action.lift > 0 && !defender.recovery && !carryDive &&
      !(action.id === 'open-source-pool' && action.lift < WHALE_RULES.finalLift)) startLaunched(defender);
}

function settle(state: MatchState, config: MatchConfig, contacts: Contact[], events: CombatEvent[]) {
  const contactStart = events.length;
  // Roll only for a real eligible contact, once, after collision collection.
  // The serialized PRNG keeps playback and network simulations identical.
  contacts=contacts.map(contact=>contact.counterAction==='whale-counter'&&
    riceRoll(state)>=WHALE_RULES.counterChance?{...contact,counterAction:undefined}:contact);
  // Guard breakers resolve before parry, dodge and block; they still deal normal hit damage.
  const broken = new Set<0 | 1>();
  contacts = contacts.map(contact => {
    if (!contact.action.guardBreaker) return contact;
    if (config.fighters[contact.target].id === 'frog' && frogCrouching(state.fighters[contact.target])) {
      return { ...contact, blocked: false, counterAction: undefined, action: { ...contact.action, knockdown: true } };
    }
    if (config.fighters[contact.target].id === 'whale' && contact.counterAction) return contact;
    const defender = state.fighters[contact.target];
    if (defender.guarding || frogCrouching(defender) || counterForContact(state, config, contact.target) || defender.dashActive) {
      defender.guard = 0;
      defender.guardBreak = config.rules.guardBreak;
      defender.guardWait = config.rules.guardDelay;
      defender.guarding = false;
      delete defender.pendingCounter;
      broken.add(contact.target);
      events.push({ kind:'break', source:contact.source, x:contact.x, y:contact.y,
        direction:contact.facing, impactTier:'guard-break' });
    }
    return { ...contact, blocked:false, counterAction:undefined };
  });
  const evaded=new Set<0|1>();
  const breakerTargets = new Set(contacts.filter(contact => contact.action.guardBreaker).map(contact => contact.target));
  for(const contact of contacts){
    const {target,source}=contact,defender=state.fighters[target];
    if(!breakerTargets.has(target)&&!contact.groundedRice&&!evaded.has(target)&&config.fighters[target].id==='frog'&&frogCrouching(defender)){
      warpFrog(state,config,target,source,'behind');evaded.add(target);
      events.push({kind:'parry',source:target,x:contact.x,y:contact.y,direction:defender.facing,impactTier:'parry'});
    }
  }
  for (const contact of contacts) {
    if (contact.entityId !== undefined) {
      continue;
    }
    const attack = contact.attack;
    if (!attack) continue;
    attack.connected = true;
    if (contact.action.hitTimeline) (attack.connectedGroups ??= []).push(contact.group!);
    if (evaded.has(contact.target) || contact.counterAction) continue;
    if (!contact.blocked) attack.landed = true;
    if (contact.blocked && contact.action.guardHitsToBreak) attack.guardLinked = true;
  }
  let maxStop = 0;
  const landed: Duo<Contact[]> = [[], []];
  const guards: Duo<{ push: number; stun: number } | undefined> = [undefined, undefined];
  for (const contact of contacts) {
    const { source, target, action, attack, blocked, counterAction, facing, x, y, entityId, earnsTears } = contact;
    const defender = state.fighters[target];
    if(evaded.has(target)&&!contact.groundedRice){
      if(entityId!==undefined)resolveContactEntity(state,entityId,target,false,true);
      continue;
    }
    if(entityId!==undefined)resolveContactEntity(state,entityId,target,blocked,Boolean(counterAction));
    defender.dash = 0;
    if (defender.guardCounterLeft !== undefined) defender.guardCounterLeft = 0;
    if (counterAction) {
      maxStop = Math.max(maxStop, contactStop('parry', action.stop));
      defender.pendingCounter = counterAction;
      events.push({ kind: 'parry', source: target, x, y, direction: defender.facing, impactTier: 'parry' });
      continue;
    }
    if (defender.attack?.refundableEnergy) defender.energy = Math.min(MAX_ENERGY, defender.energy + defender.attack.refundableEnergy);
    defender.attack = null;
    delete defender.frogFollowup;
    if (blocked) {
      const caster = state.fighters[source];
      if(action.guardHitsToBreak){
        const previous=defender.guardChain;
        const count=previous?.source===source&&previous.until>=state.arenaFrame?previous.count+1:1;
        defender.guardChain={source,count,until:state.arenaFrame+90};
        defender.guard=count>=action.guardHitsToBreak?0:Math.max(1,defender.guard-action.guardCost);
      }else defender.guard = Math.max(0, defender.guard - action.guardCost);
      defender.guardWait = config.rules.guardDelay;
      const push = facing * (action.guardHitsToBreak ? 1.15 : Math.ceil(action.push / 2));
      const prior = guards[target];
      guards[target] = { push: prior && Math.abs(prior.push) > Math.abs(push) ? prior.push : push,
        stun: Math.max(prior?.stun ?? 0, action.blockstun) };
      maxStop = Math.max(maxStop, contactStop('guard', action.stop));
      events.push({ kind: 'block', source, x, y, direction: facing, facing, actionId: action.id,
        impactTier: 'guard', ...(action.feedback && { feedback: action.feedback }) });
      if (defender.guard === 0 && defender.guardBreak === 0) {
        maxStop = Math.max(maxStop, contactStop('guard-break', action.stop));
        defender.guardBreak = config.rules.guardBreak;
        defender.guarding = false;
        defender.buffer = [];
        events.push({ kind: 'break', source, x, y, direction: facing, impactTier: 'guard-break' });
      }
      continue;
    }
    const tier = landedTier(action);
    maxStop = Math.max(maxStop, contactStop(tier, action.stop));
    const shatter = action.shatterCrystal && defender.crystalMark?.source === source
      ? action.shatterCrystal : undefined;
    if (shatter) delete defender.crystalMark;
    else if (action.applyCrystalMark) {
      defender.crystalMark = { source, remaining: action.applyCrystalMark };
      events.push({ kind: 'crystal-plant', source, x, y, facing, actionId: action.id });
    }
    const effectiveAction = shatter
      ? { ...action, push: action.push + (shatter.bonusPush ?? 0), lift: action.lift + (shatter.bonusLift ?? 0) }
      : action;
    landed[target].push(effectiveAction === action ? contact : { ...contact, action: effectiveAction });
    defender.buffer = [];
    const baseDamage = action.damage + (shatter?.bonusDamage ?? 0);
    const pacing = config.rules.combatPacing;
    const authoredDamage = action.fixedDamage || defender.combo === 0 ? baseDamage : Math.floor(baseDamage * Math.max(35, 100 - 8 * defender.combo) / 100);
    const rawDamage = attackDamage(authoredDamage, config.rules);
    const resisted = frogPowered(defender, state);
    const amount = Math.min(defender.hp, resisted ? Math.round(rawDamage * FROG_RULES.incomingDamage * 1000) / 1000 : rawDamage);
    defender.hp = Math.round((defender.hp - amount) * 1000) / 1000;
    if (shatter && amount > 0) {
      events.push({ kind: 'crystal-shatter', source, x: defender.x, y: defender.y - 68, facing, actionId: action.id });
    }
    if (amount > 0) {
      const meterGain = (base: number, damageRate?: number) => pacing && action.slot === 'A' && damageRate !== undefined
        ? Math.max(Math.round(base * pacing.meterMultiplier), Math.round(amount * damageRate)) : base;
      const attacker = state.fighters[source];
      if (attacker.whaleMana !== undefined && action.slot === 'A') attacker.whaleMana = Math.min(MAX_WHALE_MANA, attacker.whaleMana + 8);
      if (attacker.energy !== undefined && action.slot && action.slot !== 'ULT' && !frogPowered(attacker, state)) {
        awardEnergy(attacker,
          meterGain(action.energyGain ?? config.fighters[source].ultimateGain?.onHit ?? 20, pacing?.dealtDamageToMeter),
          config.rules);
      }
      if (defender.energy !== undefined && !frogPowered(defender, state)) {
        awardEnergy(defender,
          meterGain(config.fighters[target].ultimateGain?.onHurt ?? 10, pacing?.receivedDamageToMeter),
          config.rules);
      }
      addTearUnits(defender, 5 * TEAR_UNITS_PER_POINT);
      if (earnsTears) addTearUnits(attacker, 8 * TEAR_UNITS_PER_POINT);
      if (action.slow) defender.slow = Math.max(defender.slow, action.slow);
    }
    if (config.training && defender.hp === 0) defender.hp = config.fighters[target].maxHp;
    const chain = ++defender.combo;
    // Preserve the per-contact damage and combo ordering while reactions are resolved once below.
    if (action.knockdown && !(action.dive?.carryTarget && attack)) {
      defender.combo = 0;
      defender.controlled = 0;
    }
    events.push({
      kind: 'hit', source, x, y, amount, chain, direction: facing, facing, actionId: action.id,
      reaction: reactionKind(tier, !defender.ground || Boolean(action.lift)), impactTier: tier,
      impact: action.impact, heavy: impactRank[tier] >= impactRank.heavy, ...(action.feedback && { feedback: action.feedback })
    });
  }
  for (const seat of seats) {
    const fighter = state.fighters[seat];
    const guard = guards[seat];
    if (landed[seat].length) applyLandedResponse(fighter, landed[seat], state.arenaFrame);
    else if (guard) {
      fighter.push = guard.push;
      fighter.blockstun = guard.stun;
      delete fighter.pushAccent;
      delete fighter.reaction;
    }
    if (fighter.hitstun > 0 || fighter.launched || fighter.recovery) delete fighter.pendingCounter;
  }
  state.freeze = Math.min(maxStop, Math.max(0, 60 - state.comboFreeze));
  state.comboFreeze += state.freeze;
  const collisionEvents = events.slice(contactStart);
  const traded = seats.every(seat => collisionEvents.some(event => event.source === seat && event.kind === 'hit' && (event.amount ?? 0) > 0));
  for (const event of collisionEvents) {
    if (!event.impactTier) continue;
    event.hitstop = state.freeze;
    if (traded && event.kind === 'hit' && (event.amount ?? 0) > 0) event.trade = true;
  }
}

function rampToNextRound(state: MatchState, config: MatchConfig) {
  state.round++;
  state.arenaFrame = 0;
  state.remaining = config.rules.roundSeconds * config.rules.ticksPerSecond;
  state.fighters = [spawn(config, 0, state.round), spawn(config, 1, state.round)];
  delete state.entities;
  delete state.nextEntityId;
  state.projectiles = [];
  state.turrets = { bolt: null, howitzer: null };
  delete state.summon;
  delete state.cutIn;
  delete state.timeStop;
  state.freeze = 0;
  state.comboFreeze = 0;
  state.result = null;
  state.phase = 'ready';
  state.phaseTicks = 120;
}

function roundResult(state: MatchState, config: MatchConfig): RoundResult | null {
  const [a, b] = state.fighters;
  if (!a.hp && !b.hp) return { winner: null, reason: 'double-ko' };
  if (!a.hp || !b.hp) return { winner: a.hp ? 0 : 1, reason: 'ko' };
  if (state.remaining > 0) return null;
  const difference = a.hp * config.fighters[1].maxHp - b.hp * config.fighters[0].maxHp;
  if (difference === 0) return { winner: null, reason: 'tie' };
  return { winner: difference > 0 ? 0 : 1, reason: 'time' };
}

function advanceArena(state: MatchState, config: MatchConfig) {
  state.arenaFrame = (state.arenaFrame ?? 0) + 1;
  for (const fighter of [
    ...state.fighters,
    ...Object.values(state.turrets),
    ...(state.powerPylons ?? [])
  ]) {
    if (!fighter) continue;
    const support = 'ground' in fighter ? fighter.ground : fighter.support;
    const ride = config.arena.platforms.find(platform => platform.travel && platform.id === support);
    if (ride) {
      const shift = platformOffset(ride, state.arenaFrame) - platformOffset(ride, state.arenaFrame - 1);
      if (ride.travel?.axis === 'y') fighter.y += shift;
      else fighter.x = clamp(fighter.x + shift, config.arena.left, config.arena.right);
    }
  }
}

function isFallingAfterRound(fighter: FighterState) {
  return !fighter.ground && (fighter.launched || fighter.recovery?.phase === 'fall' || fighter.hp === 0);
}

function advanceRoundOverMotion(state: MatchState, config: MatchConfig, events: CombatEvent[]) {
  if (state.freeze > 0) {
    state.freeze--;
    return state.fighters.some(isFallingAfterRound);
  }

  if (state.fighters.some(isFallingAfterRound)) advanceArena(state, config);
  for (const seat of seats) {
    const fighter = state.fighters[seat];
    if (fighter.hp === 0 && !fighter.launched && !fighter.recovery) startKnockdown(fighter);
    if (isFallingAfterRound(fighter)) {
      motion(state, config, seat, NEUTRAL, events);
    } else if (fighter.ground && fighter.recovery?.phase === 'fall') {
      landKnockdown(fighter, seat, config.rules, events);
    }
  }
  const falling = state.fighters.some(isFallingAfterRound);
  if (!falling && events.some(event => event.kind === 'knockdown')) {
    // Leave the final landing visible even on unusually long falls.
    state.phaseTicks = Math.max(state.phaseTicks, roundOverLandingHold + 1);
  }
  return falling;
}

// Mutates only the supplied state. A structured clone of state is a restorable snapshot.
export function step(state: MatchState, inputs: Duo<InputFrame>, config: MatchConfig): CombatEvent[] {
  const events: CombatEvent[] = [];
  if (state.phase === 'match-over') return events;
  if (state.cutIn) {
    if (++state.cutIn.frame >= state.cutIn.duration) {
      const ended = state.cutIn;
      delete state.cutIn;
      const fighter = state.fighters[ended.source];
      const action = actionFor(config, state, ended.source);
      if (isAttack(action) && action.awakenJo) {
        events.push({
          kind: 'jo-shatter', source: ended.source, x: fighter.x, y: fighter.y - 72,
          facing: fighter.facing, actionId: action.id
        });
      }
    }
    return events;
  }
  const ts = state.timeStop;
  if (ts) {
    ts.frame++;
    const caster = state.fighters[ts.source];
    const oppSeat = other(ts.source);
    const opp = state.fighters[oppSeat];
    const action = config.fighters[ts.source].actions.filter(isAttack).find(move => move.id === ts.actionId);
    if (caster.attack) caster.attack.frame = ts.frame;
    if (ts.frame === ts.teleportAt) {
      ts.originX = caster.x;
      ts.originY = caster.y;
      const dir = opp.x === caster.x ? caster.facing : opp.x > caster.x ? 1 : -1;
      caster.x = clamp(opp.x - dir * 58, config.arena.left, config.arena.right);
      caster.y = Math.min(opp.y, config.arena.floor);
      caster.vy = 0;
      caster.ground = opp.ground;
      caster.facing = opp.x === caster.x ? dir : opp.x > caster.x ? 1 : -1;
      releaseUnsupportedGround(caster, config.arena, state.arenaFrame);
      events.push({ kind: 'time-stop-warp', source: ts.source, x: caster.x, y: caster.y, facing: caster.facing, actionId: ts.actionId });
    }
    if (ts.frame === ts.flickAt) {
      ts.flicked = true;
      events.push({ kind: 'time-stop-flick', source: ts.source, x: opp.x, y: opp.y - 68, facing: caster.facing, actionId: ts.actionId });
    }
    if (ts.flicked && ts.frame < ts.releaseAt) {
      const barrageOffset = ts.frame - ts.flickAt;
      const barrageSpan = Math.max(0, ts.releaseAt - ts.flickAt - 51);
      const isBarrageHit = barrageOffset > 0 && barrageOffset <= barrageSpan && barrageOffset % 7 === 0;
      const isFinisherHit = ts.frame === ts.releaseAt - 26;
      if (isBarrageHit || isFinisherHit) {
        events.push({
          kind: 'time-stop-hit', source: ts.source, x: opp.x, y: opp.y - 68,
          facing: caster.facing, actionId: ts.actionId, heavy: isFinisherHit
        });
      }
    }
    if (ts.frame >= ts.releaseAt) {
      delete state.timeStop;
      caster.attack = null;
      releaseUnsupportedGround(caster, config.arena, state.arenaFrame);
      events.push({ kind: 'time-stop-release', source: ts.source, x: opp.x, y: opp.y - 68, facing: caster.facing, actionId: ts.actionId });
      if (action && !protectedFromHit(state, config, oppSeat)) {
        const dir = opp.x === caster.x ? caster.facing : opp.x > caster.x ? 1 : -1;
        settle(state, config, [{
          source: ts.source, target: oppSeat,
          action: { ...action, unblockable: true },
          facing: dir, blocked: false, x: opp.x, y: opp.y - 68
        }], events);
        const result = config.training ? null : roundResult(state, config);
        if (result) {
          state.result = result;
          if (result.winner === null) state.draws++;
          else {
            state.draws = 0;
            state.wins[result.winner]++;
            if (state.wins[result.winner] === config.rules.winsToFinish) state.winner = result.winner;
          }
          if (result.reason === 'ko' || result.reason === 'double-ko') {
            events.push({ kind: 'ko', source: result.winner ?? 0, x: 0, y: 0 });
          }
          state.projectiles = [];
          state.turrets = { bolt: null, howitzer: null };
          delete state.summon;
          delete state.cutIn;
          delete state.entities;
          state.phase = 'round-over';
          state.phaseTicks = 105;
        }
      }
    }
    return events;
  }
  const summon = state.summon;
  if (summon?.phase === 'cut-in') {
    summon.frame++;
    if (summon.frame === 29) events.push(summonEvent(summon, 'summon-confirm'));
    if (summon.frame >= summonCutInFrames) {
      summon.phase = 'fall';
      summon.frame = 0;
      events.push(summonEvent(summon, 'summon-drop'));
    }
    return events;
  }
  state.frame++;
  if (state.phase !== 'fight') {
    const stillFalling = state.phase === 'round-over' && advanceRoundOverMotion(state, config, events);
    if (--state.phaseTicks > 0 || (stillFalling && state.phaseTicks > -roundOverMaxExtraTicks)) return events;
    if (state.phase === 'ready') {
      state.phase = 'fight';
    } else if (state.winner !== null || state.draws >= (config.rules.drawsToFinish ?? 2)) {
      state.phase = 'match-over';
    } else {
      rampToNextRound(state, config);
    }
    return events;
  }

  const entrance = cinematicEntrance(state, config);
  if (entrance) {
    // Presentation advances, simulation clocks, statuses, entities and inputs do not.
    const { seat, action } = entrance;
    const fighter = state.fighters[seat];
    const attack=fighter.attack!;
    attack.frame++;
    for(const cue of action.audioTimeline??[])if(cue.frame===attack.frame)events.push({kind:'action-audio',source:seat,x:fighter.x,y:fighter.y,actionAudio:{attack,cue}});
    if (attack.frame === action.startup) {
      spawnEntities(state,config);
      if (action.frog === 'ascend') { finishAscension(fighter,state); delete attack.refundableEnergy; }
      fighter.attack = null;
    }
    return events;
  }
  queueInputs(state, inputs, config);
  if (state.freeze > 0) {
    state.freeze--;
    return events;
  }

  const ultimates = startUltimates(state, config, events);
  if (ultimates.paused) return events;
  const previous: Duo<Position> = state.fighters.map(fighter => ({ x: fighter.x, y: fighter.y })) as Duo<Position>;
  const waking: Duo<boolean> = [false, false];
  advanceArena(state, config);
  const walkStart: Duo<number> = [state.fighters[0].x, state.fighters[1].x];
  const walkFacing: Duo<Side> = [state.fighters[0].facing, state.fighters[1].facing];
  const takeoffX: Duo<Stick['x'] | undefined> = [undefined, undefined];
  for (const seat of seats) {
    if (carriedBySummon(state, seat) || diveCarrierFor(state, config, seat) !== undefined) continue;
    const fighter = state.fighters[seat];
    tickAscension(fighter, state);
    const lastAttack = fighter.attack;
    const lastFrame = lastAttack?.frame;
    const wasRising = fighter.recovery?.phase === 'rise';
    takeoffX[seat] = updateControl(state, config, seat, inputs[seat], events, ultimates.started.includes(seat));
    const attack = fighter.attack;
    if (attack && (attack !== lastAttack || attack.frame !== lastFrame)) {
      const timeline = actionFor(config, state, seat)?.audioTimeline;
      for (const cue of timeline ?? []) {
        if (cue.frame === attack.frame) {
          events.push({ kind: 'action-audio', source: seat, x: fighter.x, y: fighter.y, actionAudio: { attack, cue } });
        }
      }
    }
    waking[seat] = wasRising && !fighter.recovery;
    if (fighter.attack?.frame === 0 && !fighter.attack.released && attackFor(config, state, seat)?.channel === 'cry') {
      addTearUnits(fighter, cryUnitsPerTick);
      const nextTick = (fighter.cryEnergyRemainder ?? 0) + 1;
      if (nextTick >= 10) {
        fighter.cryEnergyRemainder = 0;
        awardEnergy(fighter, cryEnergyPer10Ticks, config.rules);
      } else {
        fighter.cryEnergyRemainder = nextTick;
      }
    }
    const currentAct = attackFor(config, state, seat);
    if (fighter.attack && currentAct?.standAttack === 'ora' &&
        (fighter.attack.standX === undefined || fighter.attack.frame < currentAct.startup + currentAct.active - 8)) {
      const opp = state.fighters[other(seat)];
      const dir = opp.x === fighter.x ? fighter.facing : opp.x > fighter.x ? 1 : -1;
      fighter.attack.standX = clamp(opp.x - dir * 68, config.arena.left, config.arena.right);
      fighter.attack.standY = Math.min(opp.y, config.arena.floor);
      fighter.attack.standFacing = dir;
    }
    const guardCounter = config.fighters[seat].guardCounter;
    if (guardCounter) updateGuardWindow(fighter, inputs[seat], guardCounter.windowFrames);
    // A queued command gets its full lifetime in playable frames, through hitstop.
    fighter.buffer = fighter.buffer.filter(command => --command.remaining > 0);
  }
  if (state.fighters.every(fighter => fighter.combo === 0 && fighter.blockstun === 0)) {
    state.comboFreeze = 0;
  }
  const walking = seats.map(seat => {
    const fighter = state.fighters[seat];
    fighter.dashActive = fighter.dash > 0;
    // Only takeoff uses the press's direction; subsequent air steering stays live.
    const x = takeoffX[seat];
    const input = x === undefined ? inputs[seat] : { ...inputs[seat], x };
    return !carriedBySummon(state, seat) && diveCarrierFor(state, config, seat) === undefined &&
      motion(state, config, seat, input, events);
  });
  for (const seat of seats) {
    const carrierSeat = diveCarrierFor(state, config, seat);
    if (carrierSeat === undefined) continue;
    const carrier = state.fighters[carrierSeat];
    const carrierAct = attackFor(config, state, carrierSeat);
    const victim = state.fighters[seat];
    victim.x = clamp(carrier.x + carrier.facing * 44, config.arena.left, config.arena.right);
    victim.y = clamp(carrier.y + 4, 0, config.arena.floor);
    victim.ground = null;
    victim.vy = isAttack(carrierAct) && carrierAct.dive ? carrierAct.dive.vy : 16;
    victim.push = 0;
    victim.dash = 0;
    victim.hitstun = Math.max(victim.hitstun, 18);
  }
  if (!seats.some(seat => carriedBySummon(state, seat) || diveCarrierFor(state, config, seat) !== undefined)) {
    separate(state, config, previous, waking);
  }
  for (const fighter of state.fighters) settleFrogWarp(fighter, state);
  for (const fighter of state.fighters) releaseUnsupportedGround(fighter, config.arena, state.arenaFrame);
  for (const seat of seats) {
    const f = state.fighters[seat];
    const act = attackFor(config, state, seat);
    if (f.attack && act?.passThrough && f.attack.frame === act.startup + act.active - 1) {
      const opp = state.fighters[other(seat)];
      if (opp.x !== f.x) f.facing = opp.x > f.x ? 1 : -1;
    }
  }
  const summonContact = advanceSummon(state, config, previous, events);
  updateEntities(state, config);
  for (const seat of seats) {
    const fighter = state.fighters[seat];
    if (fighter.whaleMana === undefined) continue;
    if (state.arenaFrame % config.rules.ticksPerSecond === 0) fighter.whaleMana = Math.min(MAX_WHALE_MANA, fighter.whaleMana + 5);
    if (state.entities?.length) state.entities = state.entities.filter(entity => {
      if (entity.owner !== seat || entity.definition.behavior !== 'rice' || !entity.grounded ||
          Math.abs(entity.x - fighter.x) > config.fighters[seat].bodyWidth / 2 + 24 ||
          Math.abs(entity.y - fighter.y) > 50) return true;
      fighter.whaleMana = Math.min(MAX_WHALE_MANA, fighter.whaleMana! + 30);
      fighter.whaleManaFeedback = state.arenaFrame;
      events.push({ kind:'action-audio', source:seat, x:fighter.x, y:fighter.y,
        actionAudio:{ attack:fighter.attack ?? {id:'whale-eat',frame:0,connected:false,landed:false}, cue:{frame:0,clip:'eat',channel:'sfx'} } });
      return false;
    });
  }
  const contacts = collectContacts(state, config, events);
  for (const contact of entityContacts(state, config, previous)) {
    if (carriedBySummon(state, contact.target)) continue;
    const defender = state.fighters[contact.target];
    if(contact.trapPosition){defender.x=contact.trapPosition.x;defender.y=contact.trapPosition.y;}
    const sourceX=contact.entity.definition.behavior==='frog-global'?(contact.entity.originX??contact.entity.x):contact.entity.x;
    const frontal = (sourceX - defender.x) * defender.facing > 0;
    contacts.push({
      ...contact, entityId: contact.entity.id,
      blocked: !contact.groundedRice && frontal && defender.guarding,
      counterAction: !contact.groundedRice && frontal ? counterForContact(state, config, contact.target) : undefined
    });
  }
  for (const entity of [...(state.entities ?? [])]) {
    if (entity.definition.damage <= 0 || entity.definition.behavior === 'rice' || entity.definition.behavior === 'frog-global') continue;
    const poolWave = entity.definition.behavior === 'pool'
      ? Math.floor((entity.age - WHALE_RULES.telegraph) / WHALE_RULES.hitGap) : undefined;
    if (poolWave !== undefined && (poolWave < 0 || poolWave >= WHALE_RULES.ultimateHits)) continue;
    damageDestructiblesInBoxes(state, config, entity.owner,
      [worldBox(entity.definition.hitbox, entity.x, entity.y, entity.facing)],
      entity.definition.damage, entity, events, poolWave === undefined ? undefined : String(poolWave));
  }
  const beforeTurrets = events.length;
  stepPowerPylons(state, events);
  stepTurrets(state, config, events);
  for (const event of events.slice(beforeTurrets)) {
    if (event.kind === 'turret-ready') collectBlastContact(state, config, event, buildWave, contacts);
  }
  moveProjectiles(state, config, contacts, events, previous);
  for (const seat of seats) {
    const f = state.fighters[seat];
    const act = attackFor(config, state, seat);
    if (act?.detonateCrystal && f.attack?.frame === act.startup) {
      const target = other(seat);
      const defender = state.fighters[target];
      const inRange = Math.hypot(defender.x - f.x, defender.y - f.y) <= remoteDetonateRange;
      if (defender.crystalMark?.source === seat && inRange) {
        delete defender.crystalMark;
        f.attack.connected = true;
        f.attack.landed = true;
        const dir = defender.x === f.x ? f.facing : defender.x > f.x ? 1 : -1;
        events.push({ kind: 'crystal-shatter', source: seat, x: defender.x, y: defender.y - 68, facing: dir, actionId: act.id });
        if (!protectedFromHit(state, config, target)) {
          const blocked = defender.guarding && defender.facing === -dir;
          contacts.push({
            source: seat, target,
            action: {
              ...act,
              damage: act.damage + (act.shatterCrystal?.bonusDamage ?? 0),
              lift: act.lift + (act.shatterCrystal?.bonusLift ?? 0),
              push: act.push + (act.shatterCrystal?.bonusPush ?? 0),
              guardCost: 26
            },
            facing: dir, blocked, x: defender.x, y: defender.y - 68
          });
        }
      } else {
        if (defender.crystalMark?.source === seat) delete defender.crystalMark;
        const spireX = clamp(f.x + f.facing * 142, config.arena.left, config.arena.right);
        events.push({ kind: 'crystal-spire', source: seat, x: spireX, y: f.y, facing: f.facing, actionId: act.id });
      }
    }
    if (!act?.detonateBomb || f.attack?.frame !== act.startup) continue;
    const target = other(seat);
    const defender = state.fighters[target];
    if (defender.bombMark?.source === seat) {
      const inRange = Math.hypot(defender.x - f.x, defender.y - f.y) <= remoteDetonateRange;
      delete defender.bombMark;
      if (inRange) {
        const dir = defender.x === f.x ? f.facing : defender.x > f.x ? 1 : -1;
        events.push({ kind: 'kq-detonate', source: seat, x: defender.x, y: defender.y - 68, facing: dir, actionId: act.id });
        if (!protectedFromHit(state, config, target)) {
          const blocked = defender.guarding && defender.facing === -dir;
          contacts.push({
            source: seat, target, action: act,
            facing: dir, blocked, x: defender.x, y: defender.y - 68
          });
        }
      }
    }
    state.projectiles = state.projectiles.filter(orb => {
      if (orb.source !== seat) return true;
      const orbAct = config.fighters[seat].actions.filter(isAttack).find(m => m.id === orb.actionId);
      if (orbAct?.projectile?.kind !== 'kq-orb') return true;
      const blastEvent: CombatEvent = {
        kind: 'kq-detonate', source: seat, x: orb.x, y: orb.y, facing: f.facing,
        radius: orbAct.projectile.blastRadius ?? 155, actionId: act.id
      };
      events.push(blastEvent);
      collectBlastContact(state, config, blastEvent, act, contacts);
      return false;
    });
  }
  if (summonContact) contacts.push(summonContact);
  settle(state, config, contacts, events);
  for (const seat of seats) {
    const fighter = state.fighters[seat];
    if (!fighter.recovery) continue;
    if (!fighter.ground) {
      if (fighter.recovery.phase !== 'fall') fighter.recovery = { phase: 'fall', facing: fighter.recovery.facing };
    } else if (fighter.recovery.phase === 'fall') landKnockdown(fighter, seat, config.rules, events);
  }

  for (const seat of seats) {
    const f = state.fighters[seat];
    const delta = f.x - walkStart[seat];
    if (!walking[seat] || !f.ground || f.hitstun || f.blockstun || delta * inputs[seat].x <= 0) {
      delete f.walk;
      continue;
    }
    const direction = delta * f.facing > 0 ? 'forward' : 'back';
    const distance = f.facing === walkFacing[seat] && f.walk?.direction === direction ? f.walk.distance : 0;
    f.walk = { direction, distance: distance + Math.abs(delta) };
  }

  for(const event of events)if(['jump','air-jump','land','dash','knockdown','rise'].includes(event.kind))state.fighters[event.source].poseEvent={kind:event.kind,tick:state.arenaFrame};
  updateActorPresentation(state, config);
  if (!config.training) state.remaining--;
  const result = config.training ? null : roundResult(state, config);
  if (!result) {
    beginActionCutIn(state, config, events);
    return events;
  }
  state.result = result;
  if (result.winner === null) state.draws++;
  else {
    state.draws = 0;
    state.wins[result.winner]++;
    if (state.wins[result.winner] === config.rules.winsToFinish) state.winner = result.winner;
  }
  if (result.reason === 'ko' || result.reason === 'double-ko') {
    events.push({ kind: 'ko', source: result.winner ?? 0, x: 0, y: 0 });
  }
  clearBufferedInputs(state);
  for (const seat of seats) {
    const fighter = state.fighters[seat];
    delete fighter.bombMark;
    delete fighter.crystalMark;
    if (attackFor(config, state, seat)?.channel) fighter.attack = null;
  }
  state.projectiles = [];
  state.turrets = { bolt: null, howitzer: null };
  state.powerPylons = [null, null];
  delete state.summon;
  delete state.cutIn;
  delete state.timeStop;
  delete state.entities;
  state.phase = 'round-over';
  state.phaseTicks = 105;
  return events;
}
