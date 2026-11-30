import { assetImage } from './image-loader.js';
import portrait from '../../assets/fighters/gaga-original-handdrawn-v1/motion/registered/gaga-dijiang.webp';
import ship from '../../assets/props/dijiang-impact.webp';
import { dijiangPitch, dijiangTip, summonArea, summonFallFrames, summonImpactFrames } from '../core/summon.js';
import type { Summon } from '../core/types.js';
import { dijiangBurialTip } from './camera.js';
import { drawFocusLines, drawPoseFlash } from './cutin-art.js';
import { easeIn, easeOut, easeOutBack, fadeSince } from './cinematics.js';
import { drawPixelFx } from './pixel-fx.mjs';

export const dijiangImpactLife = 84;

export const summonAtlas = assetImage(portrait, 'gaga');
const shipArt = assetImage(ship, 'gaga');

/** Close-ups in the order the summon is performed: reaching for a pocket, raising the terminal, pressing it, clenching a fist. */
export const summonPoses = [
  [160, 8, 445, 393], [920, 8, 437, 386], [163, 520, 464, 387], [932, 516, 431, 382]
] as const;
// Where the pressed key and the lit screen sit inside the third close-up.
export const summonTerminal = { key: [.633, .783], screen: [.778, .320] } as const;

/** Rings running out from the pressed key, and a flare on the lit screen, of the third close-up. */
export function drawTerminalPress(ctx: CanvasRenderingContext2D, age: number, x: number, y: number, w: number, h: number,
  facing: number, unit: number) {
  if (age < 0) return;
  const at = ([u, v]: readonly [number, number]) =>
    ({ x: x + w * (facing === 1 ? u : 1 - u), y: y + h * v });
  const key = at(summonTerminal.key), screen = at(summonTerminal.screen);
  ctx.save();
  if (age < 10) {
    const flare = ctx.createRadialGradient(screen.x, screen.y, 0, screen.x, screen.y, 110 * unit);
    flare.addColorStop(0, `rgba(225, 255, 255, ${.95 * (1 - age / 10)})`);
    flare.addColorStop(.5, `rgba(91, 217, 255, ${.6 * (1 - age / 10)})`);
    flare.addColorStop(1, '#5bd9ff00');
    ctx.fillStyle = flare;
    ctx.fillRect(screen.x - 110 * unit, screen.y - 110 * unit, 220 * unit, 220 * unit);
  }
  ctx.lineCap = 'round';
  for (let ring = 0; ring < 3; ring++) {
    const t = (age - ring * 3) / 14;
    if (t < 0 || t >= 1) continue;
    ctx.globalAlpha = (1 - t) ** 1.2;
    ctx.strokeStyle = ring === 2 ? '#ffffff' : '#5bd9ff';
    ctx.lineWidth = (10 - ring * 2.6) * unit * (1 - t) + 1;
    ctx.beginPath();
    ctx.ellipse(key.x, key.y, easeOut(t) * 520 * unit, easeOut(t) * 330 * unit, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Range rings and a sweep behind the fighter, reading the ground the ship will fall on. */
function drawRadar(ctx: CanvasRenderingContext2D, sweep: number, unit: number, width: number, height: number) {
  const middle = width / 2, centre = height * .45;
  const reach = 470 * unit;
  ctx.save();
  ctx.strokeStyle = '#5bd9ff';
  ctx.lineWidth = 1.5 * unit;
  for (const [index, radius] of [170, 320, 470].entries()) {
    ctx.globalAlpha = .3 - index * .06;
    ctx.beginPath();
    ctx.arc(middle, centre, radius * unit, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = .26;
  ctx.beginPath();
  ctx.moveTo(middle - reach, centre);
  ctx.lineTo(middle + reach, centre);
  ctx.moveTo(middle, centre - reach);
  ctx.lineTo(middle, centre + reach);
  ctx.stroke();
  for (let i = 0; i < 16; i++) {
    const angle = sweep * .11 - i * .05;
    ctx.globalAlpha = .42 * (1 - i / 16);
    ctx.beginPath();
    ctx.moveTo(middle, centre);
    ctx.lineTo(middle + Math.cos(angle) * reach, centre + Math.sin(angle) * reach);
    ctx.stroke();
  }
  ctx.restore();
}

const shadowPad = 40;
let shadow: { glow: HTMLCanvasElement; body: HTMLCanvasElement } | null = null;
/** The ship's outline glowing behind the fighter once the course is locked. */
function drawShipShadow(ctx: CanvasRenderingContext2D, age: number, facing: -1 | 1, width: number, height: number) {
  if (!shipArt.naturalWidth) return;
  if (!shadow) {
    const glow = document.createElement('canvas');
    glow.width = shipArt.naturalWidth + shadowPad * 2;
    glow.height = shipArt.naturalHeight + shadowPad * 2;
    const halo = glow.getContext('2d')!;
    // Draw the ship with a glow, then punch the ship itself out again, leaving only the glow around its outline.
    halo.shadowColor = '#7fe4ff';
    halo.shadowBlur = 22;
    halo.drawImage(shipArt, shadowPad, shadowPad);
    halo.shadowColor = 'transparent';
    halo.globalCompositeOperation = 'destination-out';
    halo.drawImage(shipArt, shadowPad, shadowPad);
    const body = document.createElement('canvas');
    body.width = shipArt.naturalWidth;
    body.height = shipArt.naturalHeight;
    const fill = body.getContext('2d')!;
    fill.drawImage(shipArt, 0, 0);
    fill.globalCompositeOperation = 'source-in';
    fill.fillStyle = '#0b1a3c';
    fill.fillRect(0, 0, body.width, body.height);
    shadow = { glow, body };
  }
  const grown = age / 19;
  const scale = width * 1.55 / shadow.body.width * (.9 + .14 * grown);
  ctx.save();
  // The bow points where the fighter is sending it.
  ctx.translate(width / 2, height * .40);
  ctx.scale(facing, 1);
  ctx.rotate(dijiangPitch - Math.PI);
  ctx.globalAlpha = .85 * Math.min(1, grown * 5);
  ctx.drawImage(shadow.glow, (-shadowPad - 16) * scale, (-shadowPad - 283) * scale,
    shadow.glow.width * scale, shadow.glow.height * scale);
  ctx.drawImage(shadow.body, -16 * scale, -283 * scale, shadow.body.width * scale, shadow.body.height * scale);
  ctx.restore();
}

/** The 48 frames before the dive: the fighter calls the ship up, locks its course on the terminal, then hands over to the fall. */
export function drawSummonCutIn(ctx: CanvasRenderingContext2D, frame: number, facing: -1 | 1, reducedMotion: boolean) {
  const { width, height } = ctx.canvas;
  const unit = height / 720;
  const middle = width / 2;
  const raised = 12, pressed = 29, clenched = 38;
  const actionShot = frame >= 16;
  const pose = frame < raised ? 0 : frame < pressed ? 1 : frame < clenched ? 2 : 3;
  const locked = frame >= pressed;
  const live = reducedMotion ? 0 : 1;
  // Raising the terminal and pressing it each land a blow that the whole picture shakes off.
  const quiver = (4 * fadeSince(frame, raised, 5) + 7 * fadeSince(frame, pressed, 9)) * unit * live;
  // Black curtains part over the first frames instead of the shot cutting straight in.
  const curtain = 1 - easeOut(frame / 5) * live;

  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = '#060a1cf5';
  ctx.fillRect(0, 0, width, height);
  const light = ctx.createRadialGradient(middle, height * .45, 0, middle, height * .45, height * .7);
  light.addColorStop(0, actionShot ? '#2086a7a3' : '#273f7eb3');
  light.addColorStop(1, '#080d23');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, width, height);
  drawRadar(ctx, live ? frame : 0, unit, width, height);
  if (locked) drawShipShadow(ctx, live ? frame - pressed : 10, facing, width, height);
  if (!reducedMotion) {
    // Streaks lengthen and hurry up once the course is locked.
    const lines = locked ? 12 : pose > 0 ? 9 : 7;
    const speed = locked ? 24 : pose > 0 ? 16 : 11;
    ctx.strokeStyle = '#5bd9ff47';
    ctx.lineWidth = 2 * unit;
    for (const side of [-1, 1]) {
      for (let n = 0; n < lines; n++) {
        const y = height * (.11 + n * .78 / (lines - 1));
        const offset = ((frame * speed + n * 29) % 190) * unit;
        const x = middle + side * (width * .3 + offset);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + side * (52 + n * 7) * unit, y - 25 * unit);
        ctx.stroke();
      }
    }
  }

  ctx.save();
  ctx.translate(Math.sin(frame * 9.3) * quiver, Math.cos(frame * 7.7) * quiver);
  if (summonAtlas.naturalWidth) {
    const [sx, sy, sw, sh] = summonPoses[pose];
    // The second half is a closer shot. It pushes in rather than jumping to the new size.
    const push = live ? easeOut((frame - 16) / 5) : 1;
    const scale = Math.min((actionShot ? 2.025 + .405 * push : 2.025) * unit, width * .83 / sw);
    const drift = live * Math.min(frame % 16, 7) * .45 * unit;
    // The first close-up rushes in from the lower right and overshoots its mark, once the curtains have parted.
    const rush = frame < 4 ? live : (1 - easeOutBack((frame - 3) / 7)) * live;
    const x = (width - sw * scale) / 2 + rush * width * .75;
    const y = (height - sh * scale) * .45 + drift + rush * height * .85;
    // Each new pose lands as a white silhouette for two frames.
    const lands = pose > 0 && frame - [raised, pressed, clenched][pose - 1] < 2;
    // The fighter faces the opponent, whichever side they were called from.
    ctx.save();
    ctx.translate(middle, 0);
    ctx.scale(facing, 1);
    ctx.translate(-middle, 0);
    if (lands && live) drawPoseFlash(ctx, summonAtlas, summonPoses[pose], x, y, sw * scale, sh * scale, '#f4fdff');
    else ctx.drawImage(summonAtlas, sx, sy, sw, sh, x, y, sw * scale, sh * scale);
    ctx.restore();
    // The terminal reads the same from both sides, so its light is placed outside the mirroring above.
    if (pose === 1) {
      const gx = x + sw * scale * (facing === 1 ? .71 : .29), gy = y + sh * scale * .37;
      const shine = .3 + .18 * Math.sin(frame * .55) * live;
      const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, 120 * unit);
      glow.addColorStop(0, `rgba(150, 240, 255, ${shine})`);
      glow.addColorStop(1, '#5bd9ff00');
      ctx.fillStyle = glow;
      ctx.fillRect(gx - 120 * unit, gy - 120 * unit, 240 * unit, 240 * unit);
    }
    if (pose === 2) drawTerminalPress(ctx, frame - pressed, x, y, sw * scale, sh * scale, facing, unit);
  }
  ctx.restore();

  drawFocusLines(ctx, middle, height * .45, (fadeSince(frame, raised, 7) + fadeSince(frame, pressed, 8)) * live, 100, unit);

  ctx.fillStyle = '#030718';
  ctx.fillRect(0, 0, width, height * (.065 + .435 * curtain));
  ctx.fillRect(0, height * (.86 - .36 * curtain), width, height * (.14 + .36 * curtain));
  if (locked) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, height * .86, width, 12 * unit);
    ctx.clip();
    ctx.strokeStyle = '#ff8e57';
    ctx.lineWidth = 8 * unit;
    ctx.globalAlpha = .75;
    const slide = frame * 7 * unit * live;
    for (let x = -60 * unit; x < width + 60 * unit; x += 32 * unit) {
      ctx.beginPath();
      ctx.moveTo(x - slide, height * .86 + 20 * unit);
      ctx.lineTo(x - slide + 20 * unit, height * .86 - 8 * unit);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(middle + Math.sin(frame * 11) * fadeSince(frame, pressed, 5) * 3 * unit * live, height * .933);
  const arrive = live ? easeOutBack(frame / 8) : 1;
  const stress = 1 + .14 * fadeSince(frame, pressed, 4) * live;
  ctx.translate(0, (1 - arrive) * 44 * unit);
  ctx.scale(stress, stress);
  ctx.fillStyle = '#e6f8ff';
  ctx.font = `900 ${38 * unit}px system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('召唤 · 帝江号', 0, 0);
  ctx.restore();
  if (locked) {
    const word = '航线锁定';
    ctx.font = `900 ${26 * unit}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ff9d6b';
    for (const [index, letter] of [...word].entries()) {
      if (frame < 31 + index * 2) continue;
      const pop = 1 + .7 * fadeSince(frame, 31 + index * 2, 4) * live;
      ctx.save();
      ctx.translate(middle + (index - (word.length - 1) / 2) * 30 * unit, height * .933 - 44 * unit);
      ctx.scale(pop, pop);
      ctx.fillText(letter, 0, 0);
      ctx.restore();
    }
  }

  // Each flash comes off the back of a silhouette, so the white shape keeps its contrast. The opening one also
  // hides the curtains parting.
  ctx.fillStyle = '#eafcff';
  ctx.globalAlpha = Math.min(1, .9 * fadeSince(frame, 0, 4) + .55 * fadeSince(frame, raised + 2, 3)) * live;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#5bd9ff';
  ctx.globalAlpha = .3 * fadeSince(frame, pressed + 2, 3) * live;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;

  if (live && frame >= 40) {
    const cover = easeIn((frame - 40) / 7);
    const span = Math.hypot(width, height) * .58;
    ctx.save();
    ctx.translate(middle, height / 2);
    // The shutter sweeps along the dive, so the next frame continues in its direction.
    ctx.rotate(facing * dijiangPitch);
    ctx.fillStyle = '#060a1c';
    ctx.fillRect(-span, -span, span * 2 * cover, span * 2);
    ctx.restore();
  }
  ctx.restore();
}

export function drawDijiangPressure(ctx: CanvasRenderingContext2D, x: number, y: number,
  progress: number, reducedMotion: boolean, fade = 1) {
  const { width, height } = ctx.canvas;
  const view = ctx.getTransform();
  const targetX = view.a * x + view.e;
  const targetY = view.d * y + view.f;
  const strength = fade * (.32 + progress * .68) * (reducedMotion ? .62 : 1);

  ctx.save();
  ctx.resetTransform();
  ctx.globalAlpha = strength;
  const shadow = ctx.createRadialGradient(targetX, targetY - height * .16, height * .08,
    targetX, targetY - height * .16, Math.max(width, height) * .65);
  shadow.addColorStop(0, '#1e1b4366');
  shadow.addColorStop(.44, '#100f33b9');
  shadow.addColorStop(1, '#070819ee');
  ctx.fillStyle = shadow;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, .17);
  ctx.globalAlpha = strength;
  const radius = 520 + (1 - progress) * 280;
  const floorShadow = ctx.createRadialGradient(0, 0, radius * .12, 0, 0, radius);
  floorShadow.addColorStop(0, '#100d1bf9');
  floorShadow.addColorStop(.55, '#100d1bc4');
  floorShadow.addColorStop(1, '#100d1b00');
  ctx.fillStyle = floorShadow;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.restore();

  const fxAlpha = fade * (reducedMotion ? .52 : .9);
  drawPixelFx(ctx, 'rays', x, y + 8, .35 + progress * 1.35, 3.6, 'both', true, fxAlpha * .66);
  drawPixelFx(ctx, 'pillarTall', x, y + 6, progress * .95, 3.3, 'both', 'blue', fxAlpha * (.55 + progress * .35));
  if (fade === 1) {
    drawPixelFx(ctx, 'smite', x, y + 6, .14 + progress * .4, 3.2, 'both', true, fxAlpha * (.45 + progress * .55));
  }
}

function drawDiveWind(ctx: CanvasRenderingContext2D, tip: { x: number; y: number },
  length: number, facing: -1 | 1, progress: number, reducedMotion: boolean) {
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.scale(facing, 1);
  ctx.rotate(dijiangPitch);
  for (const side of [-1, 1]) {
    for (let i = 0; i < (reducedMotion ? 3 : 10); i++) {
      const drift = reducedMotion ? i * .065 : (i * .079 - progress * .85 + 1) % .55;
      const x = length * (-.04 - drift);
      const y = side * length * (.036 + i % 3 * .022 + drift * .12);
      const width = length * (.06 + i % 4 * .029) * (.65 + progress * .55);
      ctx.globalAlpha = (.36 + progress * .50) * (1 - drift * 1.3);
      ctx.fillStyle = i % 3 === 0 ? '#e7fbff' : '#91d4f3';
      ctx.beginPath();
      ctx.moveTo(x + width * .16, y);
      ctx.lineTo(x - width * .25, y + side * (3 + i % 3 * 2));
      ctx.lineTo(x - width, y + side * width * .085);
      ctx.lineTo(x - width * .22, y - side);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (progress > .3) {
    const span = length * (.041 + progress * .023);
    ctx.globalAlpha = Math.min(1, (progress - .3) * 2) * (reducedMotion ? .52 : .93);
    const bow = ctx.createLinearGradient(-span * 1.28, 0, -span * .24, 0);
    bow.addColorStop(0, '#a2dcff00');
    bow.addColorStop(.6, '#a2dcff9c');
    bow.addColorStop(1, '#f0f9ff');
    ctx.strokeStyle = bow;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-span * 1.28, -span);
    ctx.quadraticCurveTo(span * .95, 0, -span * 1.28, span);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-span * .77, -span * .76);
    ctx.quadraticCurveTo(span * .60, 0, -span * .77, span * .76);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawDijiang(ctx: CanvasRenderingContext2D, summon: Summon,
  length: number, debug: boolean, reducedMotion: boolean) {
  if (summon.phase === 'cut-in') return;
  const { x, y, frame, phase, facing } = summon;
  const falling = phase === 'fall';
  const progress = frame / (falling ? summonFallFrames : summonImpactFrames);
  const tip = falling ? dijiangTip(summon, progress) : dijiangBurialTip(length, summon, facing, progress);
  ctx.save();
  if (falling) {
    ctx.fillStyle = '#db512c28';
    ctx.strokeStyle = '#ff8e57';
    ctx.lineWidth = 2 + progress * 3;
    ctx.beginPath();
    ctx.ellipse(x, y - 2, summonArea.halfWidth, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#f9d492';
    ctx.setLineDash([20, 15]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y - 2, summonArea.halfWidth + 13, 19, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (debug) {
    ctx.strokeStyle = '#ff5d82';
    ctx.strokeRect(x - summonArea.halfWidth, y - summonArea.above,
      summonArea.halfWidth * 2, summonArea.above + summonArea.below);
  }
  if (shipArt.naturalWidth) {
    if (!falling) {
      // The locked landing surface occludes the part of the ship that has gone underground.
      const extent = length * 2;
      ctx.beginPath();
      ctx.rect(x - extent, y - extent, extent * 2, extent);
      ctx.clip();
    }
    ctx.translate(tip.x, tip.y);
    ctx.scale(facing, 1);
    ctx.rotate(dijiangPitch - Math.PI);
    const scale = length / (shipArt.naturalWidth - 32);
    ctx.drawImage(shipArt, -16 * scale, -283 * scale,
      shipArt.naturalWidth * scale, shipArt.naturalHeight * scale);
  }
  ctx.restore();
  if (falling) {
    drawDiveWind(ctx, tip, length, facing, progress, reducedMotion);
    drawPixelFx(ctx, 'sun', tip.x, tip.y - 48, progress * 1.5, 2.2 + progress * 1.3, 'both', 'blue',
      (reducedMotion ? .45 : .78) * (.45 + progress * .55));
  }
}

function drawBlastShape(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.beginPath();
  ctx.moveTo(-width, 2);
  ctx.lineTo(-width * .58, -height * .24);
  ctx.lineTo(-width * .78, -height * .55);
  ctx.lineTo(-width * .27, -height * .35);
  ctx.lineTo(-width * .22, -height * .83);
  ctx.lineTo(width * .04, -height * .63);
  ctx.lineTo(width * .26, -height);
  ctx.lineTo(width * .31, -height * .41);
  ctx.lineTo(width * .81, -height * .59);
  ctx.lineTo(width * .64, -height * .21);
  ctx.lineTo(width, 2);
  ctx.lineTo(width * .43, 9);
  ctx.lineTo(-width * .45, 7);
  ctx.closePath();
  ctx.fill();
}

const dustOutline: [number, number][] = [
  [-1, .12], [-1, -.16], [-.74, -.16], [-.74, -.47], [-.46, -.47], [-.46, -.69],
  [.10, -.69], [.10, -.87], [.54, -.87], [.54, -.63], [.8, -.63], [.8, -.39],
  [1, -.39], [1, .08], [.73, .08], [.73, .25], [-.59, .25], [-.59, .12]
];

function drawImpactDust(ctx: CanvasRenderingContext2D, age: number, reducedMotion: boolean) {
  const opacity = ctx.globalAlpha;
  for (const side of [-1, 1]) {
    for (let i = 0; i < (reducedMotion ? 6 : 12); i++) {
      const time = age - 3 - i * 1.1;
      if (time < 0) continue;
      const x = side * (12 + i * 7 + Math.sqrt(time) * i * 7.2);
      const y = -8 - Math.sqrt(time) * (5 + (i % 4) * 9) + time * .65;
      const size = 17 + i % 3 * 12 + Math.sqrt(time) * 7.8;
      ctx.globalAlpha = opacity * Math.min(1, time / 6) * Math.max(0, 1 - time / 71) ** 1.35 * .82;
      ctx.fillStyle = i % 3 === 0 ? '#9c7667' : i % 3 === 1 ? '#d6b394' : '#67495a';
      ctx.beginPath();
      dustOutline.forEach(([px, py], index) => {
        const cornerX = Math.round(x + side * px * size);
        const cornerY = Math.round(y + py * size);
        if (index === 0) ctx.moveTo(cornerX, cornerY);
        else ctx.lineTo(cornerX, cornerY);
      });
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.globalAlpha = opacity;
}

const groundCracks = [
  [[0, 3], [-.24, 7], [-.40, 4], [-.63, 11], [-.91, 7]],
  [[-.24, 7], [-.34, 19], [-.55, 23], [-.61, 31]],
  [[-.63, 11], [-.72, 20], [-.85, 23]],
  [[0, 3], [.17, 13], [.41, 11], [.63, 19], [1, 15]],
  [[.17, 13], [.24, 26], [.47, 36], [.59, 33]],
  [[.63, 19], [.77, 29], [.81, 39]]
];

export function drawDijiangGround(ctx: CanvasRenderingContext2D, age: number, left: number, right: number) {
  const span = (57 + 174 * Math.min(1, age / 11)) * 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, -2, right - left, 48);
  ctx.clip();
  ctx.globalAlpha *= Math.min(1, (dijiangImpactLife - age) / 22);
  ctx.fillStyle = '#472c3eaf';
  ctx.beginPath();
  ctx.ellipse(0, 6, span * .68, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const [index, crack] of groundCracks.entries()) {
    ctx.beginPath();
    ctx.moveTo(crack[0][0] * span, crack[0][1]);
    for (const [x, y] of crack.slice(1)) ctx.lineTo(x * span, y);
    const trunk = index % 3 === 0;
    ctx.strokeStyle = '#c89571';
    ctx.lineWidth = trunk ? 7 : 4;
    ctx.stroke();
    ctx.strokeStyle = '#382325';
    ctx.lineWidth = trunk ? 5 : 3;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawDijiangImpact(ctx: CanvasRenderingContext2D, age: number, reducedMotion: boolean) {
  ctx.save();
  const opacity = ctx.globalAlpha;
  if (age < 15) {
    const glow = ctx.createRadialGradient(0, -64, 24, 0, -64, 570 + age * 20);
    glow.addColorStop(0, '#fff0b8de');
    glow.addColorStop(.46, '#f38b4060');
    glow.addColorStop(1, '#ed634700');
    ctx.globalAlpha = opacity * (1 - age / 15) * (reducedMotion ? .36 : .88);
    ctx.fillStyle = glow;
    ctx.fillRect(-900, -984, 1800, 1800);
  }
  for (const delay of [0, 4]) {
    const wave = (age - delay) / 21;
    if (wave < 0 || wave >= 1) continue;
    const spread = (65 + (delay ? 452 : 604) * (1 - (1 - wave) ** 2)) * 2;
    ctx.globalAlpha = opacity * (1 - wave) ** 1.3 * (delay ? .52 : 1);
    ctx.strokeStyle = delay ? '#e99d64' : '#ffe9b6';
    ctx.lineWidth = ((delay ? 5 : 10) * (1 - wave) + 1) * 1.5;
    ctx.beginPath();
    ctx.ellipse(0, -2, spread, 18 + spread * .072, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = opacity;
  drawImpactDust(ctx, age, reducedMotion);
  const fxAlpha = opacity * (reducedMotion ? .62 : 1);
  drawPixelFx(ctx, 'pillarTall', 0, 10, .35 + age / 42, 3.8, 'both', true, fxAlpha * .88);
  drawPixelFx(ctx, 'burst', 0, -18, .22 + age / 48, 3.4, 'both', 'blue', fxAlpha * .84);
  if (age < 17) {
    const burst = age / 17;
    const width = (140 + 175 * (1 - (1 - burst) ** 2)) * 2;
    const height = (154 + 124 * burst) * 2;
    ctx.globalAlpha = opacity * (1 - burst) ** .9 * (reducedMotion ? .68 : 1);
    ctx.fillStyle = '#9b4440';
    drawBlastShape(ctx, width * 1.12, height * .81);
    ctx.fillStyle = '#e87538';
    drawBlastShape(ctx, width, height);
    ctx.fillStyle = '#ffbf59';
    drawBlastShape(ctx, width * .76, height * .84);
    ctx.fillStyle = '#fff0c0';
    drawBlastShape(ctx, width * .47, height * .61);
  }
  drawPixelFx(ctx, 'thunder', 0, 8, .16 + age / 44, 3.9, 'both', 'blue', fxAlpha * .95);
  drawPixelFx(ctx, 'smite', 0, 12, .54 + age / 46, 4.1, 'both', true, fxAlpha * .95);
  if (age < 44) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < (reducedMotion ? 7 : 17); i++) {
        const time = age - i % 4 * 1.25;
        const x = side * (16 + i * 9 + time * (3.8 + i * .79));
        const y = -11 - time * (5.2 + (i % 7) * 2.66) + time * time * .43;
        if (time < 0 || y > 6) continue;
        ctx.globalAlpha = opacity * (1 - age / 44);
        const size = 3 + i % 5 * 2;
        ctx.save();
        ctx.translate(Math.round(x), Math.round(y));
        ctx.rotate(side * (i + time * .26));
        ctx.fillStyle = i % 3 === 0 ? '#ffdf9f' : '#56323b';
        ctx.fillRect(0, 0, size * 1.6, size);
        ctx.fillStyle = '#e7aa71';
        ctx.fillRect(0, 0, size * 1.6, 2);
        ctx.restore();
      }
    }
  }
  ctx.restore();
}
