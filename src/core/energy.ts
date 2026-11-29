import { MAX_ENERGY, type FighterState, type Ruleset } from './types.js';

export function awardEnergy(fighter: FighterState, amount: number, rules: Ruleset) {
  const gain = amount * Math.max(0, rules.energyGainMultiplier ?? 1);
  // Retain half points so repeated small awards still follow the selected rate.
  fighter.energy = Math.min(MAX_ENERGY, Math.max(0, fighter.energy + gain));
}
