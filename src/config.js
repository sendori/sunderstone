// All of SUNDERSTONE's tuning sits in this one file: world size, the block table, the walker's body
// and speed, and how often the rim sheds. Distances are in blocks; times are in seconds.

/** The fixed simulation step, in seconds. */
export const STEP = 1 / 60;
/** The render surface, in pixels; the canvas is scaled to the window by CSS. */
export const VIEW = { width: 1280, height: 720 };
/** Vertical field of view, radians. */
export const FOV = (70 * Math.PI) / 180;

/** The voxel grid. y is up; the isle floats around y = 30. */
export const WORLD = { x: 112, y: 56, z: 112 };
/** A chunk is a column of chunksize x chunksize cells, the full height of the world. */
export const CHUNK = 16;
export const CENTER = { x: 56, z: 56 };
/** The main isle: an irregular disc of this radius, its crust near this height. */
export const ISLAND = { radius: 25, top: 31 };
/** Falling below this height is the void: a lost run. */
export const VOID_Y = -8;

export const SHARD_GOAL = 9;
export const REACH = 6;
/** One full day and night in seconds of play; the sun stays above the horizon for half of it. */
export const CYCLE = 600;
export const BEST_KEY = 'sunderstone-best';

/** The rim sheds a wave of blocks this often, in seconds. Stage 1 uses this unchanged. */
export const CRUMBLE_EVERY = 2.6;
/** Warned rim blocks darken and fracture for this many seconds before they give way. */
export const SHED_WARNING = 3.4;

/**
 * The Deepening: ten stages that pace one run. Stage 1 is the old opening cadence (a 2.6 s wave,
 * three blocks, no wraiths); each stage after it tightens the waves, sheds more, and by stage 5 wakes
 * the shard wraiths. Every stage carries its own simultaneous-wraith cap and a scale on the damage a
 * collapsing block does, so the rim gets meaner without ever becoming a one-frame death.
 *   waveMul    multiplies CRUMBLE_EVERY to get the gap between waves
 *   shed       the most rim blocks one wave may warn
 *   maxWraiths how many wraiths may stalk the player at once (0 keeps them asleep)
 *   shedDamage multiplies the 9 (near) and 16 (underfoot) HP a falling block costs
 */
export const STAGES = [
  { name: 'Quiet Rim', waveMul: 1, shed: 3, maxWraiths: 0, shedDamage: 1 },
  { name: 'Caldera', waveMul: 0.96, shed: 3, maxWraiths: 0, shedDamage: 1.05 },
  { name: 'Tremor', waveMul: 0.92, shed: 4, maxWraiths: 0, shedDamage: 1.1 },
  { name: 'The Shedding', waveMul: 0.88, shed: 5, maxWraiths: 0, shedDamage: 1.18 },
  { name: 'Hollow Crown', waveMul: 0.84, shed: 6, maxWraiths: 1, shedDamage: 1.25 },
  { name: 'Fracture', waveMul: 0.8, shed: 7, maxWraiths: 1, shedDamage: 1.32 },
  { name: 'Black Tide', waveMul: 0.74, shed: 8, maxWraiths: 2, shedDamage: 1.4 },
  { name: 'The Long Fall', waveMul: 0.68, shed: 8, maxWraiths: 2, shedDamage: 1.48 },
  { name: 'Collapse', waveMul: 0.62, shed: 9, maxWraiths: 3, shedDamage: 1.55 },
  { name: 'The Deepening', waveMul: 0.56, shed: 9, maxWraiths: 3, shedDamage: 1.6 },
];
/** Waves per stage; the Deepening is a five-wave beat, so waves 1-5 are stage 1 up to 46-50 at stage 10. */
export const STAGE_WAVES = 5;

/** Map a wave count to its stage index: waves 0-5 -> 0, 6-10 -> 1, ... 46+ -> 9. */
export function stageForWaves(waves) {
  const safe = Number.isFinite(waves) ? Math.max(0, waves) : 0;
  const index = Math.floor(Math.max(0, safe - 1) / STAGE_WAVES);
  return Math.min(STAGES.length - 1, index);
}

/** A block built over the void is doomed after this many seconds even before the rim reaches it. */
export const OUTWARD_LIFE = 16;

export const AIR = 0;
export const TURF = 1;
export const LOAM = 2;
export const SLATE = 3;
export const CHALK = 4;
export const TIMBER = 5;
export const AMBER = 6;
export const SKYGLASS = 7;
export const ANCHOR = 8;
export const SHARD = 9;

/**
 * Each block: its own name, the atlas tile on its top, side and bottom, whether the player may mine
 * it, and how much it glows (0 to 1, added after shading). Tiles are drawn in textures.js.
 */
export const BLOCKS = [
  { name: 'Air', color: null, top: 0, side: 0, bottom: 0, solid: false, mineable: false, glow: 0 },
  { name: 'Turf', color: '#6aa84f', top: 0, side: 1, bottom: 2, solid: true, mineable: true, glow: 0 },
  { name: 'Loam', color: '#7b563a', top: 2, side: 2, bottom: 2, solid: true, mineable: true, glow: 0 },
  { name: 'Slate', color: '#5f6b78', top: 3, side: 3, bottom: 3, solid: true, mineable: true, glow: 0 },
  { name: 'Chalk', color: '#d8d0bc', top: 4, side: 4, bottom: 4, solid: true, mineable: true, glow: 0 },
  { name: 'Timber', color: '#96633a', top: 6, side: 5, bottom: 6, solid: true, mineable: true, glow: 0 },
  { name: 'Amber', color: '#f0a63c', top: 7, side: 7, bottom: 7, solid: true, mineable: true, glow: 0.55 },
  { name: 'Skyglass', color: '#57d9d2', top: 8, side: 8, bottom: 8, solid: true, mineable: true, glow: 0.6 },
  { name: 'Anchorstone', color: '#2c333f', top: 9, side: 9, bottom: 9, solid: true, mineable: false, glow: 0 },
  { name: 'Skyglass Shard', color: '#a8f4ff', top: 10, side: 10, bottom: 10, solid: true, mineable: true, glow: 1 },
];

/** The blocks the player can place, in hotbar order (keys 1 to 4). */
export const HOTBAR = [LOAM, SLATE, TIMBER, SKYGLASS];
/** What the pack starts with; mining adds more, and building spends it. */
export const START_STOCK = { [LOAM]: 24, [SLATE]: 16, [TIMBER]: 12, [SKYGLASS]: 4 };

/**
 * The two pack recipes, in menu order. Each spends `fromCount` of one block and yields `toCount` of
 * another; Skyglass is deliberately absent, so it can only be found and mined.
 */
export const CRAFT_RECIPES = [
  { from: LOAM, fromCount: 4, to: SLATE, toCount: 1 },
  { from: SLATE, fromCount: 3, to: TIMBER, toCount: 1 },
];

export const PLAYER = {
  radius: 0.32,
  height: 1.72,
  eye: 1.58,
  walk: 4.6,
  sprint: 6.6,
  jump: 8.4,
  gravity: 24,
  reach: REACH,
  // A landing faster than fallDamageSpeed costs HP; each unit of speed above it costs fallDamageScale.
  fallDamageSpeed: 13,
  fallDamageScale: 3.4,
};

/** A safety margin: blocks within this many cells of a shard are exempt from the shed. */
export const SHARD_GUARD = 2;
