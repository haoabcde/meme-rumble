import { assetImage } from './image-loader.js';
import whirlpool from '../../assets/fx/pixelfx/whirlpool.webp';
import waveCrash from '../../assets/fx/pixelfx/wave-crash.webp';
import splash from '../../assets/fx/pixelfx/splash.webp';
import hitSpark from '../../assets/fx/pixelfx/hit-spark.webp';
import heavyLanding from '../../assets/fx/pixelfx/heavy-landing.webp';
import kqCoin from '../../assets/fx/pixelfx/kq-coin.webp';
import kqImplosion from '../../assets/fx/pixelfx/kq-implosion.webp';
import kqFireblast from '../../assets/fx/pixelfx/kq-fireblast.webp';

// Frame geometry from Pixelfx's exporter. The embedded sheets retain selected frames from each effect.
const atlases = {
  whirlpool: { image: assetImage(whirlpool, 'banana'), w: 128, h: 84, x: 64, y: 42, columns: 8, count: 45 },
  waveCrash: { image: assetImage(waveCrash, 'banana'), w: 224, h: 104, x: 112, y: 86, columns: 7, count: 51 },
  splash: { image: assetImage(splash, 'banana'), w: 176, h: 100, x: 88, y: 78, columns: 7, count: 20 },
  hitSpark: { image: assetImage(hitSpark, 'banana'), w: 136, h: 80, x: 44, y: 44, columns: 7, count: 15 },
  heavyLanding: { image: assetImage(heavyLanding, 'common'), w: 176, h: 80, x: 88, y: 60, columns: 7, count: 26 },
  kqCoin: { image: assetImage(kqCoin, 'banana'), w: 120, h: 52, x: 92, y: 26, columns: 5, count: 15 },
  kqImplosion: { image: assetImage(kqImplosion, 'banana'), w: 208, h: 184, x: 104, y: 92, columns: 6, count: 24 },
  kqFireblast: { image: assetImage(kqFireblast, 'banana'), w: 300, h: 240, x: 150, y: 176, columns: 6, count: 24 }
};

export function drawPixelEffect(ctx: CanvasRenderingContext2D, effect: keyof typeof atlases,
  frame: number, x: number, y: number, scaleX: number, scaleY = scaleX, smooth = false) {
  const { image, w, h, x: pivotX, y: pivotY, columns, count } = atlases[effect];
  if (!image.naturalWidth) return;
  const index = Math.max(0, Math.min(count - 1, Math.floor(frame)));
  ctx.save();
  // Enlarged effects blend instead of showing magnified pixels next to the painted fighters.
  ctx.imageSmoothingEnabled = smooth;
  ctx.translate(x, y);
  ctx.scale(scaleX, scaleY);
  ctx.drawImage(image, index % columns * w, Math.floor(index / columns) * h, w, h, -pivotX, -pivotY, w, h);
  ctx.restore();
}
