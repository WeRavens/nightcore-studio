import type { ParticleEffect, VisualizerColorScheme } from '../types/studio';

export interface ParticleLayerOptions {
  width: number;
  height: number;
  timeSeconds: number;
  bassEnergy: number;
  effect: ParticleEffect;
  intensity: number;
  colorScheme: VisualizerColorScheme;
}

const MAX_PARTICLES = 120;
const REFERENCE_AREA = 1280 * 720;

const PARTICLE_COLORS: Record<
  Exclude<ParticleEffect, 'none'>,
  Record<VisualizerColorScheme, readonly string[]>
> = {
  rain: {
    'electric-blue': ['#38BDF8', '#E0F2FE'],
    'cyan-ice': ['#22D3EE', '#E0F2FE'],
    'dual-glow': ['#38BDF8', '#67E8F9', '#E0F2FE'],
  },
  snow: {
    'electric-blue': ['#E0F2FE', '#67E8F9'],
    'cyan-ice': ['#E0F2FE', '#67E8F9'],
    'dual-glow': ['#E0F2FE', '#67E8F9'],
  },
  sparks: {
    'electric-blue': ['#3B82F6', '#60A5FA', '#22D3EE'],
    'cyan-ice': ['#22D3EE', '#67E8F9', '#38BDF8'],
    'dual-glow': ['#3B82F6', '#22D3EE', '#60A5FA'],
  },
};

const GLOW_COLORS: Record<VisualizerColorScheme, string> = {
  'electric-blue': 'rgba(56, 189, 248, 0.58)',
  'cyan-ice': 'rgba(103, 232, 249, 0.62)',
  'dual-glow': 'rgba(34, 211, 238, 0.6)',
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function wrap01(value: number): number {
  return ((value % 1) + 1) % 1;
}

/** Deterministic unit hash in `[0, 1)` keyed by integer seed. */
function hashUnit(seed: number): number {
  let x = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x85ebca6b) | 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) | 0;
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39) | 0;
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}

function seeded(index: number, channel: number): number {
  return hashUnit(index * 31 + channel * 97 + 13);
}

function computeParticleCount(
  width: number,
  height: number,
  effect: Exclude<ParticleEffect, 'none'>,
  normIntensity: number,
): number {
  const areaScale = clamp(Math.sqrt((width * height) / REFERENCE_AREA), 0.45, 1.35);
  const baseMax = effect === 'rain' ? 120 : effect === 'snow' ? 96 : 84;
  return Math.min(MAX_PARTICLES, Math.max(1, Math.round(baseMax * normIntensity * areaScale)));
}

function drawRain(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSeconds: number,
  bass: number,
  normIntensity: number,
  colorScheme: VisualizerColorScheme,
): void {
  const count = computeParticleCount(width, height, 'rain', normIntensity);
  const palette = PARTICLE_COLORS.rain[colorScheme] ?? PARTICLE_COLORS.rain['electric-blue'];
  const minDim = Math.min(width, height);
  const pad = Math.max(48, height * 0.12);
  const spanY = height + pad * 2;
  const spanX = width + pad * 2;

  ctx.lineCap = 'round';
  ctx.shadowBlur = 0;

  for (let i = 0; i < count; i++) {
    const xSeed = seeded(i, 1);
    const ySeed = seeded(i, 2);
    const speedSeed = seeded(i, 3);
    const lenSeed = seeded(i, 4);
    const alphaSeed = seeded(i, 5);
    const colorSeed = seeded(i, 6);

    const fallSpeed = 0.65 + speedSeed * 0.85;
    const travel = wrap01(ySeed + timeSeconds * fallSpeed + bass * 0.018);
    const slantDrift = travel * spanY * 0.18;

    const x = -pad + wrap01(xSeed - slantDrift / spanX) * spanX;
    const y = -pad + travel * spanY;
    const streakLen = Math.max(10, minDim * (0.022 + lenSeed * 0.045) * (1 + bass * 0.32));
    const dx = -streakLen * 0.24;
    const dy = streakLen;

    ctx.strokeStyle = palette[Math.floor(colorSeed * palette.length) % palette.length];
    ctx.lineWidth = clamp(minDim * (0.0014 + lenSeed * 0.0016) * (1 + bass * 0.2), 1, 2.8);
    ctx.globalAlpha = clamp(
      (0.18 + alphaSeed * 0.42) * (0.65 + normIntensity * 0.35 + bass * 0.35),
      0.06,
      0.88,
    );

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
  }
}

function drawSnow(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSeconds: number,
  bass: number,
  normIntensity: number,
  colorScheme: VisualizerColorScheme,
): void {
  const count = computeParticleCount(width, height, 'snow', normIntensity);
  const palette = PARTICLE_COLORS.snow[colorScheme] ?? PARTICLE_COLORS.snow['electric-blue'];
  const minDim = Math.min(width, height);
  const pad = Math.max(24, minDim * 0.06);
  const spanY = height + pad * 2;
  const glowColor = GLOW_COLORS[colorScheme] ?? GLOW_COLORS['electric-blue'];

  ctx.shadowBlur = 0;

  for (let i = 0; i < count; i++) {
    const xSeed = seeded(i, 1);
    const ySeed = seeded(i, 2);
    const speedSeed = seeded(i, 3);
    const sizeSeed = seeded(i, 4);
    const swaySeed = seeded(i, 5);
    const phaseSeed = seeded(i, 6);
    const colorSeed = seeded(i, 7);

    const fallSpeed = 0.065 + speedSeed * 0.115;
    const travel = wrap01(ySeed + timeSeconds * fallSpeed);
    const swayFreq = 0.55 + swaySeed * 0.9;
    const swayAmp = minDim * (0.015 + swaySeed * 0.032);
    const phase = phaseSeed * Math.PI * 2;

    const rawX = xSeed * width + Math.sin(timeSeconds * swayFreq + phase) * swayAmp;
    const x = -pad + wrap01((rawX + pad) / (width + pad * 2)) * (width + pad * 2);
    const y = -pad + travel * spanY;
    const radius = clamp(minDim * (0.002 + sizeSeed * 0.0044) * (1 + bass * 0.18), 1.2, 5.5);
    const alpha = clamp(
      (0.24 + sizeSeed * 0.52) * (0.7 + normIntensity * 0.3) + bass * 0.12,
      0.08,
      0.92,
    );

    // Fast two-pass halo (no shadowBlur Gaussian filter per particle).
    ctx.fillStyle = glowColor;
    ctx.globalAlpha = alpha * 0.3;
    ctx.beginPath();
    ctx.arc(x, y, radius * (2.15 + bass * 0.9), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette[Math.floor(colorSeed * palette.length) % palette.length];
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSparks(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSeconds: number,
  bass: number,
  normIntensity: number,
  colorScheme: VisualizerColorScheme,
): void {
  const count = computeParticleCount(width, height, 'sparks', normIntensity);
  const palette = PARTICLE_COLORS.sparks[colorScheme] ?? PARTICLE_COLORS.sparks['electric-blue'];
  const minDim = Math.min(width, height);
  const pad = Math.max(24, minDim * 0.06);
  const spanY = height + pad * 2;
  const glowColor = GLOW_COLORS[colorScheme] ?? GLOW_COLORS['electric-blue'];

  ctx.shadowBlur = 0;
  ctx.lineCap = 'round';

  for (let i = 0; i < count; i++) {
    const xSeed = seeded(i, 1);
    const ySeed = seeded(i, 2);
    const speedSeed = seeded(i, 3);
    const sizeSeed = seeded(i, 4);
    const flickerSeed = seeded(i, 5);
    const phaseSeed = seeded(i, 6);
    const colorSeed = seeded(i, 7);

    const riseSpeed = 0.14 + speedSeed * 0.24;
    const travel = wrap01(ySeed + timeSeconds * riseSpeed);
    const edgeFade = Math.min(1, travel * 5) * Math.min(1, (1 - travel) * 3.2);
    const flickerFreq = 2.2 + flickerSeed * 3.4;
    const phase = phaseSeed * Math.PI * 2;
    const flickerX =
      Math.sin(timeSeconds * flickerFreq + phase) * minDim * 0.016 +
      Math.sin(timeSeconds * (flickerFreq * 0.43) + phase * 1.7) * minDim * 0.022;

    const x = clamp(xSeed * width + flickerX, 0, width);
    const y = height + pad - travel * spanY;
    const radius = clamp(minDim * (0.0018 + sizeSeed * 0.0038) * (1 + bass * 0.5), 1.1, 5.2);
    const shimmer = 0.72 + 0.28 * Math.sin(timeSeconds * (4.5 + flickerSeed * 5) + phase);
    const alpha = clamp(
      (0.32 + sizeSeed * 0.55) * edgeFade * shimmer * (0.72 + normIntensity * 0.28 + bass * 0.25),
      0,
      0.96,
    );
    const color = palette[Math.floor(colorSeed * palette.length) % palette.length];
    const tailLen = radius * (2.2 + speedSeed * 2.4 + bass * 1.8);

    // Fast two-pass halo (no shadowBlur Gaussian filter per particle).
    ctx.fillStyle = glowColor;
    ctx.strokeStyle = glowColor;
    ctx.globalAlpha = alpha * 0.32;
    ctx.lineWidth = Math.max(2, radius * 1.9);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + tailLen);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, radius * (2.2 + bass * 1.1), 0, Math.PI * 2);
    ctx.fill();

    // Subtle rising ember trail behind the crisp bright core.
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = Math.max(1, radius * 0.75);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + tailLen);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draw a deterministic, bass-reactive Electric Blue / Cyan / Ice White particle layer
 * (`'rain'`, `'snow'`, or `'sparks'`) without using `Math.random()`.
 */
export function drawParticleLayer(
  ctx: CanvasRenderingContext2D,
  options: ParticleLayerOptions,
): void {
  const { width, height, timeSeconds, bassEnergy, effect, intensity, colorScheme } = options;

  if (
    !ctx ||
    effect === 'none' ||
    !Number.isFinite(intensity) ||
    intensity <= 0 ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return;
  }

  const safeTime = Number.isFinite(timeSeconds) ? timeSeconds : 0;
  const safeBass = clamp(bassEnergy, 0, 1);
  const normIntensity = clamp(intensity, 0, 100) / 100;

  ctx.save();
  try {
    switch (effect) {
      case 'rain':
        drawRain(ctx, width, height, safeTime, safeBass, normIntensity, colorScheme);
        break;
      case 'snow':
        drawSnow(ctx, width, height, safeTime, safeBass, normIntensity, colorScheme);
        break;
      case 'sparks':
        drawSparks(ctx, width, height, safeTime, safeBass, normIntensity, colorScheme);
        break;
    }
  } finally {
    ctx.restore();
  }
}
