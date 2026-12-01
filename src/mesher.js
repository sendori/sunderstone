// Converts one chunk of the voxel grid into a single interleaved triangle list: a quad for every
// solid block face that borders open air, carrying its atlas tile, facing shade, baked corner occlusion
// and glow. A chunk spans 16 x 16 columns at full height, so rebuilding after an edit stays cheap.

import { AIR, BLOCKS, CHUNK } from './config.js';

const STRIDE = 9; // Nine floats per vertex: x, y, z, u, v, shade, occlusion, glow, then an unused 0 that pads the stride.
const ATLAS_TILES = 4;
const TILE_INSET = 0.03; // Shrink each face's UVs slightly, keeping mip bleed from adjacent atlas tiles out of view.

// The two tangents that pair with each axis; ordering them this way keeps texture v upright on side faces.
const TANGENTS = [
  [2, 1],
  [0, 2],
  [0, 1],
];
const FACE_SHADE = [0.7, 1.0, 0.82]; // x, y, z; the sign flips only the shade below.

const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const AO_SHADE = [0.48, 0.66, 0.83, 1.0];

function solidAt(world, x, y, z) {
  return BLOCKS[world.get(x, y, z)].solid ? 1 : 0;
}

function tileUv(tile, a, b) {
  const tx = tile % ATLAS_TILES;
  const ty = Math.floor(tile / ATLAS_TILES);
  const padding = TILE_INSET / ATLAS_TILES;
  const u0 = tx / ATLAS_TILES + padding;
  const u1 = (tx + 1) / ATLAS_TILES - padding;
  const v0 = 1 - (ty + 1) / ATLAS_TILES + padding;
  const v1 = 1 - ty / ATLAS_TILES - padding;
  return [u0 + (u1 - u0) * a, v0 + (v1 - v0) * b];
}

/** Append one face of the block at (x, y, z) to `out`. */
function addFace(out, world, x, y, z, axis, sign, tile, glow) {
  const [t1, t2] = TANGENTS[axis];
  const faceShade = FACE_SHADE[axis] * (sign > 0 ? 1 : 0.82);
  const base = [x, y, z];
  const outside = [x, y, z];
  outside[axis] += sign;
  const positions = [];
  const uvs = [];
  const aos = [];

  for (const [a, b] of CORNERS) {
    const p = base.slice();
    p[axis] += sign > 0 ? 1 : 0;
    p[t1] += a;
    p[t2] += b;
    positions.push(p);

    const sa = outside.slice();
    sa[t1] += a === 0 ? -1 : 1;
    const sb = outside.slice();
    sb[t2] += b === 0 ? -1 : 1;
    const sc = outside.slice();
    sc[t1] += a === 0 ? -1 : 1;
    sc[t2] += b === 0 ? -1 : 1;
    const occlusion = solidAt(world, sa[0], sa[1], sa[2]) + solidAt(world, sb[0], sb[1], sb[2]) + solidAt(world, sc[0], sc[1], sc[2]);
    aos.push(AO_SHADE[occlusion]);
    uvs.push(tileUv(tile, a, b));
  }

  // Each face becomes two triangles with matching winding; the renderer draws either side.
  for (const i of [0, 1, 2, 0, 2, 3]) {
    const p = positions[i];
    const uv = uvs[i];
    out.push(p[0], p[1], p[2], uv[0], uv[1], faceShade, aos[i], glow, 0);
  }
}

/** Build one chunk at chunk coordinates (cx, cz). Returns a Float32Array of interleaved vertices. */
export function buildChunk(world, cx, cz) {
  const out = [];
  const x0 = cx * CHUNK;
  const z0 = cz * CHUNK;
  for (let z = z0; z < z0 + CHUNK; z += 1) {
    for (let x = x0; x < x0 + CHUNK; x += 1) {
      for (let y = 0; y < world.H; y += 1) {
        const id = world.voxels[world.index(x, y, z)];
        if (id === AIR) continue;
        const block = BLOCKS[id];
        if (world.get(x + 1, y, z) === AIR) addFace(out, world, x, y, z, 0, 1, block.side, block.glow);
        if (world.get(x - 1, y, z) === AIR) addFace(out, world, x, y, z, 0, -1, block.side, block.glow);
        if (world.get(x, y + 1, z) === AIR) addFace(out, world, x, y, z, 1, 1, block.top, block.glow);
        if (world.get(x, y - 1, z) === AIR) addFace(out, world, x, y, z, 1, -1, block.bottom, block.glow);
        if (world.get(x, y, z + 1) === AIR) addFace(out, world, x, y, z, 2, 1, block.side, block.glow);
        if (world.get(x, y, z - 1) === AIR) addFace(out, world, x, y, z, 2, -1, block.side, block.glow);
      }
    }
  }
  return new Float32Array(out);
}

export const VERTEX_STRIDE = STRIDE;
