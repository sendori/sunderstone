// Deterministic randomness and smooth value noise. Everything the seed touches, from the isle and its
// shards to the staged scenes, comes out identical, so one URL always paints the same frame.

export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    // 0x6d2b79f5 is mulberry32's fixed increment, giving the stream a full 32-bit period.
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash two grid coordinates with a seed into a stable value in [0, 1). */
function hash2(x, z, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Value noise in [-1, 1] at a point, with a seed. */
export function noise2(x, z, seed) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = smooth(x - xi);
  const fz = smooth(z - zi);
  const a = hash2(xi, zi, seed);
  const b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed);
  const d = hash2(xi + 1, zi + 1, seed);
  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;
  return (top + (bottom - top) * fz) * 2 - 1;
}

/** Two octaves of value noise blended together, still confined to [-1, 1]. */
export function fbm2(x, z, seed) {
  return noise2(x, z, seed) * 0.66 + noise2(x * 2.07 + 13.7, z * 2.07 - 8.3, seed + 91) * 0.34;
}

/** A tiny deterministic wobble within [-amount, amount]. */
export function jitter(random, amount) {
  return (random() * 2 - 1) * amount;
}
