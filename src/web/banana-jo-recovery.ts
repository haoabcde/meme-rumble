import type { Recovery } from '../core/types.js';

const flat = -1.12;
const unit = (value: number) => Math.max(0, Math.min(1, value));
const ease = (value: number) => {
  const t = unit(value);
  return t * t * (3 - 2 * t);
};

export function bananaJoRecovery(phase: Recovery['phase'], vy: number, gap: number,
  downAge: number, rise: number, reducedMotion: boolean) {
  if (phase === 'fall') {
    const descent = ease((vy + 7) / 20);
    const approach = vy > 0 ? ease(1 - gap / 90) : 0;
    const angle = -.12 - .28 * descent;
    return { angle: angle + (flat - angle) * approach, squash: 1, brace: 0, idle: 0 };
  }
  if (phase === 'down') {
    const impact = reducedMotion ? 0 : 1 - ease(downAge / 7);
    return { angle: flat, squash: 1 - .16 * impact, brace: 0, idle: 0 };
  }
  return {
    angle: flat * (1 - ease(rise / .59)),
    squash: 1,
    brace: ease((rise - .25) / .23),
    idle: ease((rise - .71) / .22)
  };
}

// Lower-left contour of the recoil cell, relative to its ground anchor.
// Rotating this contour keeps the resting body in contact with the stage.
const recoilContour = [[-117, -184], [-108, -146], [-96, -126], [-74, -101],
  [-39, -92], [-26, -66], [-8, -28], [9, -1], [15, -2]];

export function bananaJoRecoilSupport(angle: number) {
  return Math.max(...recoilContour.map(([x, y]) => x * Math.sin(angle) + y * Math.cos(angle)));
}
