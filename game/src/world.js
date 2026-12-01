// The floating isle as data: a seeded main disc, three drifting islets, the shards across them and
// the lookups the rest of the game makes. No DOM and no WebGL touch this file.

import {
  AIR,
  ANCHOR,
  AMBER,
  BLOCKS,
  CENTER,
  CHALK,
  ISLAND,
  LOAM,
  SHARD,
  SHARD_GUARD,
  SHARD_GOAL,
  SKYGLASS,
  SLATE,
  TIMBER,
  TURF,
  WORLD,
} from './config.js';
import { createRandom, fbm2, jitter } from './random.js';

// Bearing, distance, radius and crust height of each drifting islet.
const ISLETS = [
  { angle: 0.55, distance: 38, radius: 5.6, top: 32 },
  { angle: 2.65, distance: 41, radius: 4.9, top: 35 },
  { angle: 4.55, distance: 39, radius: 6.1, top: 30 },
];

const SHARD_SPOTS = [
  { angle: 0.9, distance: 15 },
  { angle: 2.5, distance: 19 },
  { angle: 4.2, distance: 12 },
];

export function createWorld(seed) {
  const { x: W, y: H, z: D } = WORLD;

  const cells = new Uint8Array(W * H * D);
  const coast = new Uint8Array(W * D); // 1 where the generator laid any land at all
  const guarded = new Uint8Array(W * D); // 1 on columns the shed may never touch
  const shards = [];
  const random = createRandom(seed);

  const at = (x, y, z) => (y * W + z) * D + x;
  const flat = (x, z) => z * W + x;
  const inBounds = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < D;
  const get = (x, y, z) => (inBounds(x, y, z) ? cells[at(x, y, z)] : AIR);
  const solid = (x, y, z) => BLOCKS[get(x, y, z)].solid;

  function set(x, y, z, id) {
    if (!inBounds(x, y, z)) return;
    cells[at(x, y, z)] = id;
  }

  /** The highest non-air cell in a column, or -1 when the column is empty. */
  function topSolid(x, z) {
    if (x < 0 || z < 0 || x >= W || z >= D) return -1;
    for (let y = H - 1; y >= 0; y -= 1) {
      if (cells[at(x, y, z)] !== AIR) return y;
    }
    return -1;
  }

  /**
   * Carve one floating disc: turf over loam, a slate belly that tapers to the rim, and the odd
   * hanging rib under the thin outer skirt.
   */
  function carveDisc(cx, cz, radius, topBase, offset, kind) {
    const drifting = kind === 'islet';
    const minX = Math.floor(cx - radius - 2);
    const maxX = Math.ceil(cx + radius + 2);
    const minZ = Math.floor(cz - radius - 2);
    const maxZ = Math.ceil(cz + radius + 2);

    for (let z = minZ; z <= maxZ; z += 1) {
      if (z < 1 || z >= D - 1) continue;

      for (let x = minX; x <= maxX; x += 1) {
        if (x < 1 || x >= W - 1) continue;

        const dx = x - cx;
        const dz = z - cz;
        const distance = Math.hypot(dx, dz);
        const bearing = Math.atan2(dz, dx);
        const wobble = fbm2(
          Math.cos(bearing) * 2.6 + offset,
          Math.sin(bearing) * 2.6 - offset,
          seed + 59,
        );
        const rim = radius * (0.83 + 0.22 * wobble);
        if (distance > rim) continue;

        const edge = Math.min(1, 1 - distance / rim);
        const top = Math.round(
          topBase +
            2.1 * fbm2(x * 0.08, z * 0.08, seed + offset) -
            (drifting ? 0.6 : 0) +
            (drifting ? edge * 0.9 : 0),
        );
        const thickness = Math.max(3, Math.round(5 + (drifting ? 9 : 19) * Math.pow(edge, 1.35)));
        const bottom = top - thickness;

        for (let y = bottom; y <= top; y += 1) {
          let id = SLATE;
          if (y >= top - 2) id = LOAM;
          if (y === top) id = TURF;
          if (y < bottom + 3 && fbm2(x * 0.3 + y, z * 0.3 - y, seed + 71) > 0.42) id = CHALK;
          set(x, y, z, id);
        }

        // Slate ribs hanging below the outer skirt make the belly read as rock.
        if (edge < 0.45 && random() < 0.05) {
          const hang = 1 + Math.floor(random() * 3);
          for (let k = 1; k <= hang; k += 1) set(x, bottom - k, z, SLATE);
        }

        coast[flat(x, z)] = 1;
      }
    }
  }

  /** Fence off a disc of columns so a shard can never be stranded by the shed. */
  function protect(x, z) {
    for (let dz = -SHARD_GUARD; dz <= SHARD_GUARD; dz += 1) {
      for (let dx = -SHARD_GUARD; dx <= SHARD_GUARD; dx += 1) {
        if (Math.hypot(dx, dz) > SHARD_GUARD) continue;
        const cx = x + dx;
        const cz = z + dz;
        if (cx >= 0 && cz >= 0 && cx < W && cz < D) guarded[flat(cx, cz)] = 1;
      }
    }
  }

  /** Put a shard on a column's top; false when the column has no ground. */
  function placeShard(x, z) {
    const top = topSolid(x, z);
    if (top < 0) return false;
    set(x, top + 1, z, SHARD);
    shards.push({ x, y: top + 1, z });
    protect(x, z);
    return true;
  }

  function buildHeartstone() {
    const top = topSolid(CENTER.x, CENTER.z);
    for (let y = top + 1; y <= top + 3; y += 1) set(CENTER.x, y, CENTER.z, ANCHOR);
    set(CENTER.x, top + 4, CENTER.z, SHARD);
    shards.push({ x: CENTER.x, y: top + 4, z: CENTER.z });
    protect(CENTER.x, CENTER.z);
  }

  function scatterShardSpots() {
    for (const spot of SHARD_SPOTS) {
      let placed = false;
      for (let attempt = 0; attempt < 8 && !placed; attempt += 1) {
        const angle = spot.angle + jitter(random, 0.25);
        const distance = spot.distance + jitter(random, 3);
        const x = Math.round(CENTER.x + Math.cos(angle) * distance);
        const z = Math.round(CENTER.z + Math.sin(angle) * distance);
        placed = placeShard(x, z);
      }
    }
  }

  function plantSkyglassTowers() {
    for (let i = 0; i < 7; i += 1) {
      const angle = random() * Math.PI * 2;
      const distance = 7 + random() * 15;
      const x = Math.round(CENTER.x + Math.cos(angle) * distance);
      const z = Math.round(CENTER.z + Math.sin(angle) * distance);
      const top = topSolid(x, z);
      if (top < 0) continue;
      const tower = 1 + Math.floor(random() * 3);
      for (let k = 1; k <= tower; k += 1) set(x, top + k, z, SKYGLASS);
    }
  }

  function plantLanterns() {
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + 0.4;
      const x = Math.round(CENTER.x + Math.cos(angle) * 6);
      const z = Math.round(CENTER.z + Math.sin(angle) * 6);
      const top = topSolid(x, z);
      if (top < 0) continue;
      set(x, top + 1, z, TIMBER);
      set(x, top + 2, z, AMBER);
    }
  }

  function scatterBoulders() {
    for (let i = 0; i < 12; i += 1) {
      const angle = random() * Math.PI * 2;
      const distance = 8 + random() * 13;
      const x = Math.round(CENTER.x + Math.cos(angle) * distance);
      const z = Math.round(CENTER.z + Math.sin(angle) * distance);
      const top = topSolid(x, z);
      if (top < 0) continue;
      set(x, top + 1, z, random() < 0.5 ? CHALK : SLATE);
      if (random() < 0.4) set(x + 1, top + 1, z, SLATE);
    }
  }

  function decorateMainIsle() {
    plantSkyglassTowers();
    plantLanterns();
    buildHeartstone();
    scatterShardSpots();
    scatterBoulders();
  }

  function decorateIslet(cx, cz, radius, order) {
    const top = topSolid(cx, cz);
    if (top >= 0) {
      for (let y = top + 1; y <= top + 2; y += 1) set(cx, y, cz, SKYGLASS);
    }

    const wanted = order === 1 ? 1 : 2;
    for (let i = 0; i < wanted; i += 1) {
      const angle = random() * Math.PI * 2;
      const distance = Math.max(1, radius * 0.45);
      const x = Math.round(cx + Math.cos(angle) * distance);
      const z = Math.round(cz + Math.sin(angle) * distance);
      if (!placeShard(x, z) && top >= 0) placeShard(cx, cz);
    }
  }

  /** Widen a ring on the main isle until the world holds exactly SHARD_GOAL shards. */
  function topUpShards() {
    let ring = 10;
    while (shards.length < SHARD_GOAL && ring < ISLAND.radius * 0.9) {
      for (let i = 0; i < 8 && shards.length < SHARD_GOAL; i += 1) {
        const angle = (i / 8) * Math.PI * 2 + ring;
        placeShard(
          Math.round(CENTER.x + Math.cos(angle) * ring),
          Math.round(CENTER.z + Math.sin(angle) * ring),
        );
      }
      ring += 3;
    }
  }

  function generate() {
    cells.fill(AIR);
    coast.fill(0);
    guarded.fill(0);
    shards.length = 0;

    carveDisc(CENTER.x, CENTER.z, ISLAND.radius, ISLAND.top, 5, 'main');

    ISLETS.forEach((islet, i) => {
      const cx = Math.round(CENTER.x + Math.cos(islet.angle) * islet.distance);
      const cz = Math.round(CENTER.z + Math.sin(islet.angle) * islet.distance);
      carveDisc(cx, cz, islet.radius, islet.top, 23 + i * 31, 'islet');
      decorateIslet(cx, cz, islet.radius, i);
    });

    decorateMainIsle();
    topUpShards();
  }

  function removeBlock(x, y, z) {
    const id = get(x, y, z);
    if (id === AIR) return AIR;
    set(x, y, z, AIR);
    return id;
  }

  function placeBlock(x, y, z, id) {
    if (!inBounds(x, y, z) || cells[at(x, y, z)] !== AIR) return false;
    set(x, y, z, id);
    return true;
  }

  /** A column with no generated land is outward: building there only loans blocks from the shed. */
  function isOutward(x, z) {
    if (x < 0 || z < 0 || x >= W || z >= D) return true;
    return coast[flat(x, z)] === 0;
  }

  function isGuarded(x, z) {
    if (x < 0 || z < 0 || x >= W || z >= D) return false;
    return guarded[flat(x, z)] === 1;
  }

  function openToTheSide(x, y, z) {
    return (
      get(x + 1, y, z) === AIR ||
      get(x - 1, y, z) === AIR ||
      get(x, y, z + 1) === AIR ||
      get(x, y, z - 1) === AIR
    );
  }

  /**
   * Every rim block the next wave could take, best first: exposed cells far out score high,
   * anything built over the void jumps the queue, and cells near the walker or guarding a shard
   * are left alone.
   */
  function rimCandidates(playerX, playerZ, now) {
    const found = [];

    for (let z = 1; z < D - 1; z += 1) {
      for (let x = 1; x < W - 1; x += 1) {
        if (isGuarded(x, z)) continue;
        if (Math.abs(x - playerX) < 2.5 && Math.abs(z - playerZ) < 2.5) continue;

        const dx = x - CENTER.x;
        const dz = z - CENTER.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 8) continue;

        for (let y = 1; y < H - 1; y += 1) {
          const id = cells[at(x, y, z)];
          if (id === AIR || id === SHARD || id === ANCHOR || !BLOCKS[id].mineable) continue;
          if (!openToTheSide(x, y, z)) continue;

          const outward = isOutward(x, z) ? 1 : 0;
          found.push({
            x,
            y,
            z,
            id,
            score: distance + outward * 12 + (fbm2(x * 0.7, z * 0.7, now | 0) + 1) * 2.2 + y * 0.01,
          });
        }
      }
    }

    found.sort((a, b) => b.score - a.score);
    return found;
  }

  function guardedShardAt(x, y, z) {
    return shards.find((s) => s.x === x && s.y === y && s.z === z) ?? null;
  }

  generate();

  return {
    W,
    H,
    D,
    voxels: cells,
    shards,
    get,
    solid,
    set,
    generate,
    removeBlock,
    placeBlock,
    topSolid,
    isOutward,
    isGuarded,
    rimCandidates,
    guardedShardAt,
    inside: inBounds,
    column: flat,
    index: at,
  };
}
