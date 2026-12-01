// The sun's path and the sky's colour palette across one full CYCLE (ten minutes of play). The clock starts at
// sunrise: the sun climbs a tilted arc for five minutes, sets, and spends five minutes below the
// horizon while the moon takes its place. Colours blend night -> day by elevation, with a warm dawn
// and dusk band whenever the sun crosses the horizon.

import { CYCLE } from './config.js';

/** '#rrggbb' to the 0..1 floats the whole sky palette is mixed in. */
function rgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const palette = (colors) => ({
  top: rgb(colors.top),
  mid: rgb(colors.mid),
  horizon: rgb(colors.horizon),
  fog: rgb(colors.fog),
  sun: rgb(colors.sun),
});

/** Midday, open sky and blue. */
const DAY = palette({ top: '#2b5f9e', mid: '#6f9fd0', horizon: '#d9e8f2', fog: '#a3bfd4', sun: '#fff3d4' });
/** With the sun low, the sky takes on the isle's signature warm dusk tones. */
const DUSK = palette({ top: '#121a33', mid: '#3f5b8c', horizon: '#e9a877', fog: '#8a93b4', sun: '#ffd9a2' });
/** Sun far below the horizon: a deep blue darkness that still stays readable. */
const NIGHT = palette({ top: '#03060d', mid: '#081022', horizon: '#16233a', fog: '#111827', sun: '#b9cdf0' });

/**
 * Everything the renderer needs for one instant of the cycle: the sun's world direction, the sky and
 * fog colours, the strength of the world light and how much star and moon cover the sky shows.
 */
export function skyAt(clock) {
  const phase = (((clock % CYCLE) + CYCLE) % CYCLE) / CYCLE;
  const angle = phase * Math.PI * 2;

  // A slightly tilted great circle: the sun comes up in +x, goes down in -x, and is overhead at noon.
  const raw = [Math.cos(angle), Math.sin(angle), Math.cos(angle) * 0.3];
  const length = Math.hypot(raw[0], raw[1], raw[2]);
  const dir = [raw[0] / length, raw[1] / length, raw[2] / length];

  const dayness = smoothstep(-0.03, 0.3, dir[1]);
  const night = 1 - dayness;
  const warmth = 1 - smoothstep(0.03, 0.3, Math.abs(dir[1]));

  const base = {};
  for (const key of ['top', 'mid', 'horizon', 'fog', 'sun']) base[key] = mix(NIGHT[key], DAY[key], dayness);
  const towardDusk = (key, amount) => mix(base[key], DUSK[key], warmth * amount);

  return {
    dir,
    dayness,
    night,
    top: towardDusk('top', 0.3),
    mid: towardDusk('mid', 0.65),
    horizon: towardDusk('horizon', 0.85),
    fog: towardDusk('fog', 0.55),
    sun: towardDusk('sun', 1),
    // Block lighting: full daylight with the sun up, a dim but readable blue at night.
    light: 0.42 + 0.58 * dayness,
  };
}
