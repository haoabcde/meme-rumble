import { segmentBoxTime } from './projectile.js';
import { actionFor, hurtRegionsFor, worldBox } from './match.js';
import type { ActionDefinition, Box, FighterAction, HitFeedback, MatchConfig, MatchState, Side, Slot } from './types.js';
import { advanceKitEntity, initializeKitEntity, kitContactAllowed, kitContactBox, kitContactResolved, kitLifetime, kitContactLift } from './whale-kit.js';

export interface EntityDefinition {
  behavior?: 'rice' | 'spin' | 'spin-up' | 'counter' | 'pool' | 'frog-wave' | 'frog-global';
  /** Counter rice uses its authored velocity instead of the ordinary throw ray. */
  riceRadial?: boolean;
  id: string;
  /** Zero-based frame of the spawning action. */
  spawnFrame: number;
  offset: { x: number; y: number };
  /** World units per playable tick. Horizontal motion follows the spawn facing. */
  velocity: { x: number; y: number };
  /** Number of playable ticks that can connect, including the spawn tick. */
  lifetime: number;
  hitbox: Box;
  damage: number;
  hitstun: number;
  blockstun: number;
  guardCost: number;
  push: number;
  lift: number;
  stop: number;
  feedback?: HitFeedback;
  color?: string;
}

export interface EntityState {
  previousX?: number;
  previousY?: number;
  originX?: number;
  originY?: number;
  grounded?: boolean;
  support?: string;
  windTicks?: number;
  hits?: number;
  nextHitAge?: number;
  hitSeats?: number[];
  hitWaves?: number[];
  endingAge?: number;
  firstContactAge?: number;
  lastContactAge?: number;
  hitTurrets?: import('./types.js').TurretKind[];
  hitTurretGroups?: string[];
  hitPylon?: boolean;
  hitPylonGroups?: string[];
  hitProjectiles?: number[];
  hitEntities?: number[];
  hp?: number;
  maxHp?: number;
  id: number;
  owner: 0 | 1;
  slot: Slot;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: Side;
  age: number;
  definition: EntityDefinition;
}

interface EntityContact {
  entity: EntityState;
  groundedRice?: boolean;
  trapPosition?: {x:number;y:number};
  source: 0 | 1;
  target: 0 | 1;
  action: ActionDefinition;
  facing: Side;
  x: number;
  y: number;
}

export function validateEntities(owner: string, actions: FighterAction[]) {
  for (const action of actions) {
    if ('counterTo' in action) continue;
    const ids = new Set<string>();
    const duration = action.startup + action.active + action.recovery;
    for (const definition of action.entities ?? []) {
      const { id, spawnFrame, offset, velocity, lifetime, hitbox, damage, guardCost, push, lift,
        hitstun, blockstun, stop } = definition;
      const where = [owner, action.id, id].join(' / ');
      if (typeof id !== 'string' || !id.trim() || ids.has(id)) {
        throw Error(where + ' 的实体 ID 无效或重复');
      }
      ids.add(id);
      if (!Number.isInteger(spawnFrame) || spawnFrame < 0 || spawnFrame >= duration ||
          !Number.isInteger(lifetime) || lifetime < 1) {
        throw Error(where + ' 的实体生成帧或存活帧数无效');
      }
      if (![offset.x, offset.y, velocity.x, velocity.y, hitbox.x, hitbox.y, hitbox.w, hitbox.h]
        .every(Number.isFinite) || hitbox.w <= 0 || hitbox.h <= 0) {
        throw Error(where + ' 的实体位置、速度或攻击框无效');
      }
      if (![damage, guardCost].every(value => Number.isFinite(value) && value >= 0) ||
          ![push, lift].every(Number.isFinite) ||
          ![hitstun, blockstun, stop].every(value => Number.isInteger(value) && value >= 0)) {
        throw Error(where + ' 的实体命中、位移或硬直参数无效');
      }
    }
  }
}

export function updateEntities(state: MatchState, config: MatchConfig) {
  if (state.entities?.length) {
    state.entities = state.entities.filter(entity => ++entity.age < kitLifetime(entity));
    for (const entity of state.entities) {
      entity.previousX=entity.x;entity.previousY=entity.y;
      if (!advanceKitEntity(entity,state,config)) { entity.x += entity.vx; entity.y += entity.vy; }
    }
  }
  spawnEntities(state, config);
}

/** Spawn without advancing the world when a cinematic releases. */
export function spawnEntities(state: MatchState, config: MatchConfig) {
  for (const owner of [0, 1] as const) {
    const fighter = state.fighters[owner];
    const action = actionFor(config, state, owner);
    const attack = fighter.attack;
    if (!action || 'counterTo' in action || !attack) continue;
    for (const definition of action.entities ?? []) {
      if (definition.spawnFrame !== attack.frame || attack.spawnedEntities?.includes(definition.id)) continue;
      (attack.spawnedEntities ??= []).push(definition.id);
      const id = state.nextEntityId ?? 0;
      state.nextEntityId = id + 1;
      const entity:EntityState={
        id, owner, definition, slot: action.slot, age: 0, facing: fighter.facing,
        x: fighter.x + definition.offset.x * fighter.facing,
        y: fighter.y + definition.offset.y,
        vx: definition.velocity.x * fighter.facing,
        vy: definition.velocity.y
      };
      initializeKitEntity(entity,state,config);
      if(definition.behavior==='frog-wave'||definition.behavior==='frog-global'){
        const cast=[...(fighter.frogCasts??[])].reverse().find(c=>c.id===attack.id);
        if(cast)(cast.anchors??=[]).push({frame:attack.frame,x:entity.x,y:entity.y+65});
      }
      (state.entities ??= []).push(entity);
    }
  }
}

export function entityContacts(state: MatchState, config: MatchConfig, previous?: readonly {x:number;y:number}[]): EntityContact[] {
  const contacts: EntityContact[] = [];
  for (const entity of state.entities ?? []) {
    const { owner: source, definition, facing } = entity;
    const target = source === 0 ? 1 : 0;
    const defender = state.fighters[target];
    const groundedRice=definition.behavior==='rice'&&Boolean(entity.grounded);
    if (defender.hp<=0 || defender.recovery || (config.rules.dashInvulnerable && defender.dashActive && !groundedRice) || !kitContactAllowed(entity,defender,target)) continue;
    const hitbox = kitContactBox(entity,defender,worldBox(definition.hitbox, entity.x, entity.y, facing));
    const hurtRegions = hurtRegionsFor(config.fighters[target], actionFor(config, state, target), defender.attack?.frame ?? 0);
    for (const region of hurtRegions) {
      const hurtbox = worldBox(region, defender.x, defender.y, defender.facing);
      const left = Math.max(hitbox.x, hurtbox.x);
      const right = Math.min(hitbox.x + hitbox.w, hurtbox.x + hurtbox.w);
      const top = Math.max(hitbox.y, hurtbox.y);
      const bottom = Math.min(hitbox.y + hitbox.h, hurtbox.y + hurtbox.h);
      let trapPosition:{x:number;y:number}|undefined;
      const from=previous?.[target];
      if(groundedRice&&defender.dashActive&&from){
        const dx=defender.x-from.x,dy=defender.y-from.y;
        const center={x:hurtbox.x+hurtbox.w/2,y:hurtbox.y+hurtbox.h/2};
        const time=segmentBoxTime({x:center.x-dx,y:center.y-dy},center,hitbox,hurtbox.h/2,hurtbox.w/2);
        if(time!==undefined)trapPosition={x:from.x+dx*time,y:from.y+dy*time};
      }
      if ((left >= right || top >= bottom)&&!trapPosition) continue;
      if(definition.behavior==='frog-wave'||definition.behavior==='frog-global'){
        const radius=definition.hitbox.w/2;
        const nearX=Math.max(hurtbox.x,Math.min(entity.x,hurtbox.x+hurtbox.w));
        const nearY=Math.max(hurtbox.y,Math.min(entity.y,hurtbox.y+hurtbox.h));
        if(Math.hypot(nearX-entity.x,nearY-entity.y)>radius)continue;
      }
      contacts.push({
        entity, source, target, groundedRice,trapPosition, facing:definition.behavior==='counter'||definition.behavior==='frog-wave'||definition.behavior==='frog-global'?(defender.x<(definition.behavior==='frog-global'?(entity.originX??entity.x):entity.x)?-1:1):facing, x: trapPosition?entity.x:(left + right) / 2, y: trapPosition?entity.y:(top + bottom) / 2,
        action: {
          id: definition.id, hitbox: definition.hitbox, feedback: definition.feedback,
          damage: definition.behavior==='rice' && entity.grounded ? 0 : definition.damage, guardCost: definition.guardCost,
          fixedDamage: Boolean(definition.behavior),
          push: definition.push, lift: kitContactLift(entity), hitstun: definition.hitstun,
          blockstun: definition.blockstun, stop: definition.stop,
          slot: entity.slot, posture: 'any', startup: 0, active: 1, recovery: 0, advance: 0, pose: 'strike'
        }
      });
      break;
    }
  }
  return contacts;
}

export function removeContactEntity(state: MatchState, id: number) {
  if (state.entities) state.entities = state.entities.filter(entity => entity.id !== id);
}

export function resolveContactEntity(state:MatchState,id:number,target:0|1,blocked:boolean,countered:boolean){
  const entity=state.entities?.find(e=>e.id===id);
  if(!entity)return;
  if(!kitContactResolved(entity,state,target,blocked,countered))removeContactEntity(state,id);
}
