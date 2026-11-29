const clamp = n => Math.max(0, Math.min(1, n));
const ease = n => { const t = clamp(n); return t * t * (3 - 2 * t); };

// 0 = recoil, 1 = falling, 2 = lying, 3 = rising, 4 = original idle.
export function recoveryFrameMix(phase, vy, downAge, rise) {
 if (phase === 'fall') return {from:0,to:1,mix:ease((vy + 2) / 12)};
 if (phase === 'down') return {from:1,to:2,mix:ease(downAge / 6)};
 if (rise < .55) return {from:2,to:3,mix:ease(rise / .55)};
 return {from:3,to:4,mix:ease((rise - .55) / .4)};
}

export function recoveryFrameIndex(phase, vy, downAge, rise) {
 const {from,to,mix} = recoveryFrameMix(phase,vy,downAge,rise);
 return mix < .5 ? from : to;
}

export function drawRecoveryFrame(ctx, frames, index, height) {
 const image = frames[index];
 if (!image) return;
 const width = height * image.width / image.height;
 ctx.drawImage(image, -width / 2, -height, width, height);
}
