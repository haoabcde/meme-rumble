// Presentation only: interpolate the existing empowered sprite from simulation events.
const clamp = n => Math.max(0, Math.min(1, n));
const ease = n => { const t = clamp(n); return t * t * (3 - 2 * t); };

export function frogPoweredReaction(f, state) {
 const age = Math.max(0, state.arenaFrame - (f.poseEvent?.tick ?? state.arenaFrame));
 if (f.recovery?.phase === 'rise') {
  const t = ease(age / 12);
  return { angle: -1.25 * (1 - t), y: -20 * (1 - t) };
 }
 if (f.recovery?.phase === 'down' || (!f.hp && f.ground)) {
  const t = f.poseEvent?.kind === 'knockdown' ? ease(age / 8) : 1;
  return { angle: -.3 - .95 * t, y: -20 * t };
 }
 if (f.recovery?.phase === 'fall' || f.launched || (!f.hp && !f.ground)) {
  const t = ease(age / 8);
  return { angle: -.08 - .22 * t, y: 0 };
 }
 if (f.hitstun) return { angle: -.07 * ease(age / 3), y: 0 };
 return { angle: 0, y: 0 };
}

// Points are the visible lower silhouette in sprite-local coordinates.
export function frogPoweredGroundOffset(f, state, reaction, points) {
 if (!points.length || !(f.recovery?.phase === 'down' || f.recovery?.phase === 'rise' || (!f.hp && f.ground))) return 0;
 const age = Math.max(0, state.arenaFrame - (f.poseEvent?.tick ?? state.arenaFrame));
 const weight = f.recovery?.phase === 'rise' ? 1-ease(age/12)
  : f.poseEvent?.kind === 'knockdown' ? ease(age/8) : 1;
 const sin = Math.sin(reaction.angle), cos = Math.cos(reaction.angle);
 const bottom = reaction.y + Math.max(...points.map(([x,y]) => x*sin+y*cos));
 // Always prevent penetration, while easing a floating sprite down onto the floor.
 return bottom > 0 ? -bottom : -bottom*weight;
}
