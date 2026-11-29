import { defineFighter, type NormalMove, type SignatureMove } from '../fighter-kit.js';
import { ENERGY_PER_STOCK, MAX_ENERGY, type ActionDefinition } from '../../core/types.js';
import { summonFallFrames } from '../../core/summon.js';

export const gagaActionIds = {
  jab: 'gaga-flipper-jab', backhand: 'gaga-flipper-backhand',
  poleSweep: 'gaga-pole-sweep', poleBacksweep: 'gaga-pole-backsweep', poleLaunch: 'gaga-pole-launch',
  lift: 'gaga-flipper-lift', slide: 'gaga-belly-slide', airThrow: 'gaga-air-pole-throw',
  swordSlash: 'gaga-sword-slash', swordRise: 'gaga-sword-rise',
  xiraniteGuard: 'gaga-xiranite-guard', xiraniteBurst: 'gaga-xiranite-burst',
  airDive: 'gaga-air-sword-dive',
  airStrike: 'gaga-air-flipper', groundThrow: 'gaga-ground-pole-throw', cannon: 'gaga-close-cannon',
  turret: 'gaga-turret-deploy', turretBolt: 'gaga-turret-bolt',
  howitzer: 'gaga-howitzer-deploy', grenade: 'gaga-turret-grenade',
  overclock: 'gaga-turret-overclock', dijiang: 'gaga-summon-dijiang'
} as const;

export const gagaComboNames = ['前鳍直击', '转身反拍', '电线杆横扫', '电线杆反扫', '电线杆挑飞'];

const poleLaunchBox = { x: 24, y: -271, w: 147, h: 224 };

// Chain windows reserve a few follow-through frames even when the next press is buffered.
export const gagaGroundCombo: NormalMove[] = [
  {
    id: gagaActionIds.jab, name: '前鳍直击', slot: 'A', posture: 'ground',
    startup: 5, active: 2, recovery: 14,
    hitbox: { x: 40, y: -70, w: 67, h: 29 },
    damage: 36, hitstun: 18, blockstun: 8, guardCost: 7, push: 2, lift: 0,
    stop: 2, advance: 8, advanceFrom: 4, activeAdvance: 4, pose: 'strike', swingOnActive: true,
    impact: 'light', cancelOnHit: [gagaActionIds.lift, 'dash'],
    chain: { actionId: gagaActionIds.backhand, open: 10, close: 20 }
  },
  {
    id: gagaActionIds.backhand, name: '转身反拍', slot: 'A', posture: 'ground', linkOnly: true,
    startup: 6, active: 3, recovery: 14,
    hitbox: { x: 23, y: -83, w: 70, h: 49 },
    damage: 41, hitstun: 20, blockstun: 9, guardCost: 8, push: 3, lift: 0,
    stop: 2, advance: 11, advanceFrom: 4, activeAdvance: 3, pose: 'sweep', swingOnActive: true,
    impact: 'light', cancelOnHit: [gagaActionIds.lift, 'dash'],
    chain: { actionId: gagaActionIds.poleSweep, open: 12, close: 22 }
  },
  {
    id: gagaActionIds.poleSweep, name: '电线杆横扫', slot: 'A', posture: 'ground', linkOnly: true,
    startup: 11, active: 4, recovery: 18,
    hitbox: { x: 25, y: -99, w: 244, h: 62 },
    damage: 50, hitstun: 24, blockstun: 10, guardCost: 11, push: 4, lift: 0,
    stop: 3, advance: 10, advanceFrom: 8, pose: 'sweep', swingOnActive: true, swingLead: 2,
    impact: 'medium', cancelOnHit: ['B'], chain: { actionId: gagaActionIds.poleBacksweep, open: 18, close: 32 }
  },
  {
    id: gagaActionIds.poleBacksweep, name: '电线杆反扫', slot: 'A', posture: 'ground', linkOnly: true,
    startup: 12, active: 4, recovery: 19,
    hitbox: { x: 25, y: -86, w: 243, h: 69 },
    damage: 44, hitstun: 24, blockstun: 9, guardCost: 9, push: 3, lift: 0,
    stop: 2, advance: 12, advanceFrom: 10, pose: 'sweep', swingOnActive: true, swingLead: 2,
    impact: 'light', cancelOnHit: ['B'], chain: { actionId: gagaActionIds.poleLaunch, open: 19, close: 34 }
  },
  {
    id: gagaActionIds.poleLaunch, name: '电线杆挑飞', slot: 'A', posture: 'ground', linkOnly: true,
    startup: 15, active: 5, recovery: 22,
    hitbox: poleLaunchBox,
    hitTimeline: [{ from: 15, to: 20, group: 'pole-launch', boxes: [poleLaunchBox] }],
    feedback: { color: '#fff1c0', shake: 10, flash: .45 },
    damage: 114, hitstun: 27, blockstun: 14, guardCost: 18, push: 9, lift: 16, knockdown: true,
    stop: 5, advance: 13, advanceFrom: 12, activeAdvance: 5, pose: 'rise', swingOnActive: true, swingLead: 4,
    impact: 'heavy'
  }
];

export const gagaAirThrow: ActionDefinition & { slot: 'B' } = {
  id: gagaActionIds.airThrow, name: '空投电线杆', slot: 'B', posture: 'air',
  startup: 8, active: 1, recovery: 20,
  hitbox: { x: 0, y: 0, w: 0, h: 0 }, hitTimeline: [],
  projectile: { x: 48, y: -50, vx: 23, vy: 18, gravity: .55, reach: 175, radius: 10 },
  damage: 110, hitstun: 23, blockstun: 11, guardCost: 15, push: 13, lift: 0,
  stop: 4, advance: 2, advanceFrom: 5, activeAdvance: -4, pose: 'sweep', swingOnActive: true,
  impact: 'heavy'
};

const gagaGroundThrow: SignatureMove = {
  ...gagaAirThrow, id: gagaActionIds.groundThrow, name: '投掷电线杆', posture: 'ground', direction: 'down',
  startup: 13, recovery: 24, advance: 0,
  projectile: { x: 48, y: -66, vx: 21, vy: -1, gravity: .22, reach: 0, radius: 10, life: 31 },
  damage: 74, hitstun: 20, push: 9
};

const gagaAirStrike: NormalMove = {
  id: gagaActionIds.airStrike, name: '空中鳍击', slot: 'A', posture: 'air',
  startup: 6, active: 3, recovery: 15, hitbox: { x: 20, y: -112, w: 92, h: 76 },
  damage: 43, hitstun: 19, blockstun: 8, guardCost: 9, push: 5, lift: 0,
  stop: 3, advance: 0, airControl: .4, pose: 'strike', swingOnActive: true, impact: 'light'
};

export const gagaTurretActions: SignatureMove[] = [
  {
    id: gagaActionIds.turret, name: '部署双管炮塔', slot: 'C', posture: 'ground',
    startup: 16, active: 1, recovery: 17,
    hitbox: { x: 0, y: 0, w: 0, h: 0 }, hitTimeline: [],
    projectile: { kind: 'crate', turret: 'bolt', x: 55, y: -102, vx: 9.5, vy: -9.5, gravity: .92, reach: 0, radius: 22, halfWidth: 34 },
    damage: 55, hitstun: 17, blockstun: 9, guardCost: 11, push: 6, lift: 0,
    stop: 3, advance: 0, swingOnActive: true, impact: 'medium', pose: 'strike'
  },
  {
    id: gagaActionIds.howitzer, name: '空投榴弹炮', slot: 'C', posture: 'air',
    startup: 8, active: 1, recovery: 20,
    hitbox: { x: 0, y: 0, w: 0, h: 0 }, hitTimeline: [],
    projectile: { kind: 'crate', turret: 'howitzer', x: 48, y: -71, vx: 12, vy: 6, gravity: 1.1, reach: 0, radius: 23, halfWidth: 35 },
    damage: 55, hitstun: 17, blockstun: 9, guardCost: 11, push: 6, lift: 0,
    stop: 3, advance: 0, swingOnActive: true, impact: 'medium', pose: 'strike'
  },
  {
    id: gagaActionIds.turretBolt, name: '炮塔射击', slot: 'C', posture: 'any', linkOnly: true,
    startup: 0, active: 1, recovery: 0,
    hitbox: { x: 0, y: 0, w: 0, h: 0 }, hitTimeline: [],
    projectile: { kind: 'bolt', x: 26, y: -112, vx: 19, vy: 0, gravity: 0, reach: 0, radius: 6 },
    damage: 32, hitstun: 12, blockstun: 7, guardCost: 8, push: 5, lift: 0,
    stop: 2, advance: 0, impact: 'light', pose: 'strike'
  },
  {
    id: gagaActionIds.grenade, name: '榴弹', slot: 'C', posture: 'any', linkOnly: true,
    startup: 0, active: 1, recovery: 0,
    hitbox: { x: 0, y: 0, w: 0, h: 0 }, hitTimeline: [],
    projectile: { kind: 'grenade', blastRadius: 145, x: 32, y: -101, vx: 11.5, vy: -13, gravity: .84, reach: 0, radius: 8 },
    damage: 90, hitstun: 20, blockstun: 10, guardCost: 13, push: 12, lift: 0, knockdown: true,
    stop: 3, advance: 0, impact: 'heavy', pose: 'strike'
  },
  {
    id: gagaActionIds.overclock, name: '供电桩 · 增压力场', slot: 'C', direction: 'up', posture: 'ground',
    plantPylon: { radius: 400, duration: 360, offsetX: 60 },
    startup: 12, active: 4, recovery: 16,
    hitbox: { x: 16, y: -110, w: 82, h: 110 },
    damage: 45, hitstun: 18, blockstun: 10, guardCost: 11, push: 7, lift: 0,
    stop: 3, advance: 0, swingOnActive: true, impact: 'medium', pose: 'strike',
    feedback: { color: '#38bdf8', shake: 7, flash: .25, sound: 'heavy' }
  }
];

export const gagaSignatureCombat: SignatureMove[] = [
  {
    id: gagaActionIds.swordSlash, name: '宏愿 · 源石剑波', slot: 'B', posture: 'ground',
    startup: 8, active: 4, recovery: 13,
    hitbox: { x: 0, y: 0, w: 0, h: 0 }, hitTimeline: [],
    projectile: { kind: 'sword-wave', x: 34, y: -134, vx: 25, vy: 0, gravity: 0, reach: 0, radius: 134, halfWidth: 42, life: 26 },
    damage: 58, hitstun: 24, blockstun: 11, guardCost: 13, push: 8, lift: 0,
    stop: 3, advance: 9, advanceFrom: 5, advanceUntil: 8,
    applyCrystalMark: 240,
    pose: 'strike', swingOnActive: true, swingLead: 1, impact: 'medium',
    feedback: { color: '#fbbf24', shake: 8, flash: .35, sound: 'sharp' }
  },
  {
    id: gagaActionIds.swordRise, name: '宏愿 · 敕令碎晶', slot: 'B', direction: 'up', posture: 'ground',
    detonateCrystal: true,
    startup: 9, active: 4, recovery: 18,
    hitbox: { x: 76, y: -220, w: 132, h: 220 },
    damage: 82, hitstun: 30, blockstun: 12, guardCost: 16, push: 8, lift: 14,
    stop: 4, advance: 0,
    shatterCrystal: { bonusDamage: 46, bonusLift: 2, bonusPush: 6 },
    pose: 'rise', swingOnActive: true, impact: 'heavy',
    feedback: { color: '#fbbf24', shake: 11, flash: .5, sound: 'heavy' }
  },
  {
    id: gagaActionIds.xiraniteGuard, name: '息壤防反', slot: 'C', direction: 'down', posture: 'ground',
    startup: 2, active: 12, recovery: 16, counterTo: gagaActionIds.xiraniteBurst
  },
  {
    id: gagaActionIds.xiraniteBurst, name: '息壤 · 晶刺反震', slot: 'B', posture: 'ground', linkOnly: true,
    startup: 0, active: 6, recovery: 16,
    hitbox: { x: 10, y: -128, w: 176, h: 118 },
    damage: 118, hitstun: 32, blockstun: 14, guardCost: 22, push: 22, lift: 12, knockdown: true,
    stop: 6, advance: 8, pose: 'finish', swingOnActive: true, impact: 'heavy',
    feedback: { color: '#38f2c9', shake: 12, flash: .55, sound: 'sharp' }
  },
  {
    id: gagaActionIds.airDive, name: '宏愿 · 断空俯冲', slot: 'B', posture: 'air', direction: 'down',
    dive: { vx: 15, vy: 16, piercePlatforms: false, carryTarget: false },
    startup: 5, active: 60, recovery: 12,
    hitbox: { x: -4, y: -102, w: 124, h: 106 },
    damage: 94, hitstun: 26, blockstun: 13, guardCost: 18, push: 11, lift: 4,
    stop: 5, advance: 0, pose: 'air', swingOnActive: true, impact: 'heavy',
    feedback: { color: '#fbbf24', shake: 10, flash: .45, sound: 'heavy' }
  }
];

export const gagaSpecials: NormalMove[] = [
  {
    id: gagaActionIds.lift, name: '冲锋挑击', slot: 'A', direction: 'up', posture: 'ground',
    startup: 16, active: 3, recovery: 16,
    hitbox: { x: 29, y: -131, w: 48, h: 68 },
    damage: 95, hitstun: 27, blockstun: 12, guardCost: 16, push: 7, lift: 14,
    stop: 5, advance: 24, advanceFrom: 2, advanceUntil: 12, pose: 'rise', swingOnActive: true,
    cancelOnHit: ['jump', 'dash']
  },
  {
    id: gagaActionIds.slide, name: '破防滑铲', slot: 'A', direction: 'down', posture: 'ground', guardBreaker: true,
    startup: 13, active: 4, recovery: 19,
    hitbox: { x: 24, y: -91, w: 61, h: 80 },
    damage: 105, hitstun: 23, blockstun: 14, guardCost: 22, push: 14, lift: 0,
    stop: 5, advance: 7, advanceFrom: 7, activeAdvance: 32, pose: 'sweep', swingOnActive: true
  }
];

const dijiang: Omit<ActionDefinition, 'slot' | 'energyCost'> = {
  id: gagaActionIds.dijiang, name: '帝江', posture: 'ground', summon: true,
  startup: summonFallFrames, active: 1, recovery: 22,
  hitbox: { x: 0, y: 0, w: 0, h: 0 }, hitTimeline: [],
  damage: 320, hitstun: 30, blockstun: 0, guardCost: 0, push: 18, lift: 16, knockdown: true,
  stop: 6, advance: 0, impact: 'heavy', pose: 'rise'
};

const cannon: Omit<ActionDefinition, 'slot' | 'energyCost'> = {
  id: gagaActionIds.cannon, name: '近身炮击', direction: 'up', posture: 'ground',
  startup: 8, active: 2, recovery: 21, hitbox: { x: 16, y: -130, w: 126, h: 94 },
  damage: 116, hitstun: 26, blockstun: 14, guardCost: 24, push: 15, lift: 0,
  stop: 5, advance: 0, impact: 'heavy', pose: 'strike',
  audioTimeline: [{ frame: 8, clip: 'turret-bolt' }],
  feedback: { color: '#fff1c0', shape: 'ring', shake: 4 }
};

export const gaga = defineFighter({
  id: 'gaga', name: '姑姑嘎嘎', accent: '#d7a5ff', height: 139,
  art: { portrait: 'gaga-original-handdrawn-v1/gaga-portrait.webp', motion: 'gaga-original-handdrawn-v1/motion/registered/gaga-locomotion.webp', motionScale: 2 },
  audio: Object.fromEntries(Object.entries({
    'jab': 0.45,
    'backhand': 0.48,
    'pole-sweep': 0.42,
    'pole-reverse': 0.42,
    'pole-launch': 0.51,
    'pole-hit': 0.38,
    'pole-heavy-hit': 0.52,
    'pole-ground': 0.42,
    'feet-land': 0.24,
    'body-land': 0.48,
    'guard': 0.38,
    'slide-call': 0.62,
    'turret-land': 0.35,
    'turret-ready': 0.34,
    'turret-bolt': 0.34,
    'grenade-impact': 0.42,
    'dijiang-impact': 0.55
  }).map(([id, volume]) => [id, { src: 'assets/audio/gaga/' + id + '.wav', volume }])),
  stats: { run: 8.8, dash: 28, bodyWidth: 54 },
  normalMoves: [...gagaGroundCombo, ...gagaSpecials, gagaAirStrike],
  signatureMoves: [gagaGroundThrow, gagaAirThrow, ...gagaSignatureCombat, ...gagaTurretActions],
  moveSummary: gagaComboNames.join(' → '),
  ultimate: { cost: MAX_ENERGY, move: dijiang, gain: { onHit: 12, onHurt: 18 },
    variants: [{ cost: ENERGY_PER_STOCK, move: cannon }] }
});
