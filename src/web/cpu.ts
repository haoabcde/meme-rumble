import { bananaActionIds } from '../content/fighters/banana.js';
import { frogPowered, FROG_RULES } from '../core/frog-kit.js';
import { platformAt } from '../core/terrain.js';
import { turretBoosted } from '../core/turret.js';
import { isAttack, MAX_TEARS, TEAR_UNITS_PER_POINT } from '../core/types.js';
import { NEUTRAL, type Axis, type InputFrame, type MatchConfig, type MatchState } from '../core/types.js';
import { actionFor, ultimateAvailability } from '../core/match.js';
import { approachPlatform } from './navigation.js';

const toward = (from: number, to: number) => Math.sign(to - from) as Axis;

export type CpuDifficulty = 'easy' | 'normal' | 'hard';

const tactics = {
  easy: {
    guardAfter: 20, guardWindow: 12, confirmAfter: 0,
    attackInterval: 130, attackWindow: 15, followUpLimit: 0,
    holdDistance: 148, retreatDistance: 124,
    specialInterval: 3, specialOffset: 1, pursuitWindow: 60, rushInterval: 0, sprayHold: 12
  },
  normal: {
    guardAfter: 14, guardWindow: 22, confirmAfter: 10,
    attackInterval: 99, attackWindow: 15, followUpLimit: 2,
    holdDistance: 119, retreatDistance: 98,
    specialInterval: 2, specialOffset: 0, pursuitWindow: 72, rushInterval: 22, sprayHold: 30
  },
  hard: {
    guardAfter: 9, guardWindow: 34, confirmAfter: 7,
    attackInterval: 63, attackWindow: 12, followUpLimit: 3,
    holdDistance: 112, retreatDistance: 92,
    specialInterval: 2, specialOffset: 0, pursuitWindow: 88, rushInterval: 20, sprayHold: 48
  }
} as const;

const openingDelays = [0, 7, 3, 11] as const;

function canStepBack(state: MatchState, config: MatchConfig, direction: Axis) {
  const [opponent, cpu] = state.fighters;
  if (!direction || !cpu.ground || cpu.ground !== opponent.ground) return false;
  const { arena } = config;
  const platform = arena.platforms.find(deck => deck.id === cpu.ground);
  const support = platform ? platformAt(platform, state.arenaFrame) : arena;
  const nextX = cpu.x - direction * (config.fighters[1].run + 16);
  return nextX >= support.left && nextX <= support.right;
}

export function cpuInput(state: MatchState, config: MatchConfig, difficulty: CpuDifficulty = 'normal'): InputFrame {
  if (state.phase !== 'fight' || state.cutIn || state.timeStop || state.summon?.phase === 'cut-in') return NEUTRAL;
  const [opponent, cpu] = state.fighters;
  if (cpu.hitstun || cpu.blockstun || cpu.guardBreak || cpu.recovery || cpu.launched) return NEUTRAL;
  const distance = Math.abs(opponent.x - cpu.x);
  const direction = toward(cpu.x, opponent.x);
  const higher = cpu.y - opponent.y;
  const beat = state.frame % 48;
  const tactic = tactics[difficulty];
  const playerMove = opponent.attack && difficulty !== 'normal' ? actionFor(config, state, 0) : undefined;
  const playerStartingMove = Boolean(difficulty === 'easy' && playerMove && opponent.attack &&
    opponent.attack.frame < playerMove.startup + Math.min(3, playerMove.active));
  // Share attack openings across ordinary attacks and character-specific moves.
  // Navigation and defence use separate timing so a closed opening cannot strand the CPU.
  const cycle = Math.floor(state.arenaFrame / tactic.attackInterval);
  const attackBeat = state.arenaFrame % tactic.attackInterval;
  const opening = tactic.guardAfter + openingDelays[cycle % openingDelays.length];
  const timedOpening = attackBeat >= opening && attackBeat < opening + tactic.attackWindow;
  const punishOpening = difficulty === 'hard' && playerMove && opponent.attack && !opponent.attack.landed &&
    distance < 155 && Math.abs(higher) < 80 && playerMove.recovery >= 14 &&
    opponent.attack.frame >= playerMove.startup + playerMove.active + 6 &&
    attackBeat >= opening + tactic.attackWindow &&
    attackBeat < opening + tactic.attackWindow + 10;
  const attackOpening = !playerStartingMove && (timedOpening || punishOpening);
  const specialOpening = !playerStartingMove && timedOpening && cycle % tactic.specialInterval === tactic.specialOffset;
  const alternateSkill = Math.floor(cycle / tactic.specialInterval) % 2 === 1;
  const pursuing = !cpu.ground || state.arenaFrame % 96 < tactic.pursuitWindow;
  // Outside an attack window, stand off and take a step back when crowded.
  // The gap between the approach and retreat distances prevents shuffling in place.
  const sameSurface = Boolean(cpu.ground && cpu.ground === opponent.ground);
  const approachDistance = attackOpening || !sameSurface ? 76 : tactic.holdDistance;
  const advance = (pursuing || attackOpening || distance > 320) && distance > approachDistance ? direction : 0;
  const afterOpening = attackBeat >= opening + tactic.attackWindow && attackBeat < opening + tactic.attackWindow + 36;
  const retreatDistance = afterOpening ? tactic.holdDistance - 8 : tactic.retreatDistance;
  const retreat = !attackOpening && !playerStartingMove && distance < retreatDistance &&
    canStepBack(state, config, direction);
  const footwork = retreat ? toward(opponent.x, cpu.x) : advance;
  const { id, actions, airDash, airJump } = config.fighters[1];

  const tears = (cpu.tearUnits ?? 0) / TEAR_UNITS_PER_POINT;
  const bananaMoves = cpu.tearUnits === undefined ? [] : config.fighters[1].actions.filter(isAttack);
  const pressure = bananaMoves.find(action => action.id === bananaActionIds.pressure)?.hitbox;
  const uppercut = bananaMoves.find(action => action.id === bananaActionIds.uppercut)?.hitbox;
  const sprayReach = pressure ? pressure.x + pressure.w : 0;
  const canUseWave = specialOpening && !state.freeze && cpu.ground && tears >= 24 && distance >= 300 && distance < 850 &&
    Math.abs(higher) < 70 && direction === cpu.facing &&
    (cpu.bananaWaveCooldownUntil ?? 0) <= state.arenaFrame;
  if (canUseWave && cpu.attack?.id === bananaActionIds.recharge) {
    return { x: 0, y: -1, pressed: ['C'] };
  }
  if (cpu.attack?.id === bananaActionIds.pressure && !cpu.attack.released &&
    (cpu.attack.sustainedFrames ?? 0) < tactic.sprayHold &&
    distance < sprayReach + 22 && direction === cpu.facing && Math.abs(higher) < 80) {
    return { x: distance > 135 ? direction : 0, y: 0, pressed: [], held: ['B'] };
  }
  if (cpu.attack?.id === bananaActionIds.recharge && distance >= 240 && Math.abs(higher) < 70 && tears < MAX_TEARS) {
    return { x: 0, y: 0, pressed: [], held: ['C'] };
  }
  if (cpu.attack) {
    const reactionAge = opponent.reaction?.elapsed ?? 0;
    if (state.freeze || !tactic.followUpLimit || opponent.combo >= tactic.followUpLimit || !cpu.attack.landed ||
        !opponent.hitstun || reactionAge !== tactic.confirmAfter || distance > 160) return NEUTRAL;
    const links = actionFor(config, state, 1)?.cancelOnHit;
    if (cpu.ground && links?.includes('jump')) return { x: direction, y: 0, pressed: ['jump'] };
    const followUps = actions.filter(action => links?.includes(action.id));
    const launch = followUps.find(action => action.direction === 'up');
    const next = Math.floor(state.frame / 90) % 3 === 0 && launch
      ? launch : followUps.find(action => !action.direction);
    return next ? { x: direction, y: next.direction === 'up' ? -1 : 0, pressed: [next.slot] } : NEUTRAL;
  }
  if (state.freeze) return NEUTRAL;
  if (opponent.recovery) return { x: retreat || distance > 240 ? footwork : 0, y: 0, pressed: [] };
  if (cpu.dash) return NEUTRAL;
  const threat = !punishOpening && opponent.attack && opponent.attack.frame >= tactic.guardAfter &&
    distance < 145 && Math.abs(higher) < 95;
  if (threat && cpu.ground && beat < tactic.guardWindow) {
    return { x: direction, y: 1, pressed: [] };
  }
  if (specialOpening) {
    const goodUltimatePosition = id === 'frog' ? distance >= 240 && distance < 800
      : id === 'gaga' ? opponent.ground === 'floor' && distance >= 180 && distance < 680
      : id === 'whale' ? distance < 700 && (distance >= 180 || (opponent.bindUntil ?? 0) > state.arenaFrame)
      : id === 'banana' && (cpu.joAwakened ? distance < 840 : distance < 170 || distance >= 300 && distance < 720);
    if (goodUltimatePosition && !ultimateAvailability(state, config, 1).reason) {
      return { x: direction, y: 0, pressed: ['ULT'] };
    }
  }
  if (canUseWave) return { x: 0, y: -1, pressed: ['C'] };
  if (specialOpening && id === 'whale') {
    if (cpu.ground && alternateSkill && (cpu.whaleMana ?? 0) >= 20 && distance >= 195 && distance < 550 && Math.abs(higher) < 100) {
      return { x: direction, y: 0, pressed: ['C'] };
    }
    const riceRange = difficulty === 'easy' || alternateSkill ? 65 : 130;
    if (distance >= riceRange && distance <= 455 && Math.abs(higher) < 90) {
      return { x: direction, y: 0, pressed: ['B'] };
    }
  }
  if (specialOpening && id === 'frog' && (cpu.ground || frogPowered(cpu, state))) {
    const near = FROG_RULES.laughRadius * (frogPowered(cpu, state) ? FROG_RULES.poweredLaughRange : 1);
    if (alternateSkill && distance < near * .82 && Math.abs(higher) < near * .65) {
      return { x: direction, y: 0, pressed: ['B'] };
    }
    if (distance >= near * .82 && distance < 650 && Math.abs(higher) < 140) {
      return { x: direction, y: 1, pressed: ['B'] };
    }
  }
  if (attackOpening && !cpu.ground && distance < 127 && higher > -95 && higher < 92) {
    return { x: direction, y: 0, pressed: ['A'] };
  }
  if (specialOpening && id === 'gaga') {
    if (cpu.ground && threat && alternateSkill) {
      return { x: direction, y: 1, pressed: ['C'] };
    }
    if (cpu.ground && alternateSkill && opponent.crystalMark?.source === 1 && distance < 400 && Math.abs(higher) < 150) {
      return { x: direction, y: -1, pressed: ['B'] };
    }
    if (cpu.ground && higher > 50 && higher < 210 && distance >= 70 && distance <= 215) {
      return { x: direction, y: -1, pressed: ['B'] };
    }
    if (!cpu.ground && higher < -70 && distance < 165) {
      return { x: direction, y: 0, pressed: ['B'] };
    }
    const kind = cpu.ground ? 'bolt' : 'howitzer';
    const ownedTurret = Object.values(state.turrets).find(turret => turret?.owner === 1 && turret.kind === kind);
    if (alternateSkill && !ownedTurret && distance >= 240 && distance < 550 && higher > -220 && higher < 65 &&
        (cpu.turretCooldownUntil?.[kind] ?? 0) <= state.arenaFrame) {
      return { x: direction, y: 0, pressed: ['C'] };
    }
    if (alternateSkill && cpu.ground && ownedTurret && !turretBoosted(state, ownedTurret) &&
        Math.abs(cpu.x - ownedTurret.x) < 380 && Math.abs(cpu.y - ownedTurret.y) < 130 &&
        (cpu.pylonCooldownUntil ?? 0) <= state.arenaFrame) {
      return { x: toward(cpu.x, ownedTurret.x), y: -1, pressed: ['C'] };
    }
    const swordRange = alternateSkill ? 65 : 130;
    if (cpu.ground && distance >= swordRange && distance < 580 && Math.abs(higher) < 150 &&
        (cpu.gagaSwordCooldownUntil ?? 0) <= state.arenaFrame) {
      return { x: direction, y: 0, pressed: ['B'] };
    }
  }
  if (specialOpening && id === 'banana') {
    if ((cpu.joAwakened || tears >= 25) && uppercut && higher > 60 && higher < -uppercut.y - 25 && distance < 110) {
      return { x: direction, y: -1, pressed: ['B'] };
    }
    if (!cpu.ground && (cpu.joAwakened || tears >= 10) && distance >= 110 && distance < 310 && higher < 40 && higher > -200) {
      return { x: direction, y: 0, pressed: ['B'] };
    }
    const sprayOpening = difficulty !== 'easy' || alternateSkill || distance >= 220;
    if (sprayOpening && cpu.ground && (cpu.joAwakened || tears >= 16) &&
        Math.abs(higher) < 54 && distance >= 60 && distance <= sprayReach - 8) {
      return { x: direction, y: 0, pressed: ['B'], held: ['B'] };
    }
  }
  if (cpu.tearUnits !== undefined && !cpu.joAwakened && cpu.ground && distance >= 310 && Math.abs(higher) < 70 &&
    tears < 40 && (difficulty !== 'easy' || specialOpening)) {
    return { x: 0, y: 0, pressed: ['C'], held: ['C'] };
  }
  const route = approachPlatform(state, config);
  if (route) return route;
  if (!cpu.ground) {
    if (!cpu.airJumpUsed && airJump && cpu.vy >= -3 && higher > 60 && higher < 131 &&
      distance < 164 && beat % 9 === 2) {
      return { x: direction, y: 0, pressed: ['jump'] };
    }
    if (difficulty !== 'easy' && airDash && !cpu.airDashUsed && distance > 150 && distance < 340 &&
      Math.abs(higher) < 110 && beat % 9 === 2) {
      return { x: direction, y: 0, pressed: ['dash'] };
    }
  }
  if (attackOpening && cpu.ground && distance < 113 && higher > 30 && higher < 134) {
    return { x: direction, y: -1, pressed: ['A'] };
  }
  if (higher < -64 && cpu.ground && cpu.ground !== 'floor' && beat % 19 === 8) {
    return { x: direction, y: 1, pressed: ['jump'] };
  }
  if (tactic.rushInterval && distance > 420 && cpu.ground === 'floor' && state.arenaFrame >= opening &&
      state.arenaFrame % tactic.rushInterval === 0) {
    return { x: direction, y: 0, pressed: ['dash'] };
  }
  if (attackOpening && cpu.ground && distance < 113 && Math.abs(higher) < 87) {
    return { x: direction, y: 0, pressed: ['A'] };
  }
  return { x: footwork, y: 0, pressed: [] };
}
