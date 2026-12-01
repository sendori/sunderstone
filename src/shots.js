// Staged frames for ?shot=title|isle|crumble|fall. Each one resets a fresh isle from the URL's
// seed, then arranges the world, walker, debris, warnings and wraiths exactly as a screenshot
// needs. This module only prepares state; the ordinary renderer paints the frame with no special
// paths, and a staged frame is painted without ever ticking the simulation, so set-dressing
// wraiths cannot move, lunge or bite.

import {
  BLOCKS,
  CENTER,
  CHALK,
  LOAM,
  SHARD,
  SHED_WARNING,
  SKYGLASS,
  SLATE,
  STAGES,
  TIMBER,
  TURF,
  stageForWaves,
} from './config.js';
import { MODE_LOST, MODE_PLAY, MODE_TITLE } from './game.js';
import { PHASE } from './wraiths.js';

/** '#rrggbb' to the three 0..1 floats the debris and dust passes take. */
function hexToRgb(hex) {
  const packed = Number.parseInt((hex ?? '#888888').slice(1), 16);
  return [((packed >> 16) & 255) / 255, ((packed >> 8) & 255) / 255, (packed & 255) / 255];
}

/**
 * Put a staged frame in the Deepening stage it is meant to show. The HUD reads these three fields
 * straight off the run, so a still frame needs no simulation to display the right stage.
 */
function setStage(run, waves) {
  run.waves = waves;
  run.stage = stageForWaves(waves);
  run.stageName = STAGES[run.stage].name;
}

/** Pretend the given shard indices have already been carried off. */
function carryShards(game, indices) {
  for (const index of indices) {
    const shard = game.world.shards[index];
    if (shard) game.collected.add(`${shard.x},${shard.y},${shard.z}`);
  }
  game.run.shards = indices.length;
}

/** Walk a bearing outward until the land ends, returning the last solid coastal cell found. */
function findCoast(world, angle, from = 16, to = 36) {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  let coast = null;

  for (let r = from; r <= to; r += 1) {
    const x = Math.round(CENTER.x + dx * r);
    const z = Math.round(CENTER.z + dz * r);
    const top = world.topSolid(x, z);
    if (top >= 18) {
      coast = { r, x, z, top, dx, dz };
    } else if (coast !== null) {
      break;
    }
  }
  return coast;
}

/** A motionless debris cube, positioned by hand for the frame. */
function placeCube(game, x, y, z, id, drift = 0) {
  game.debris.push({
    x: x + 0.5 + drift,
    y: y + 0.5,
    z: z + 0.5 - drift * 0.6,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 0.55 + (id % 3) * 0.12,
    rot: (id * 1.7) % 6.28,
    spin: 0,
    life: 8,
    color: hexToRgb(BLOCKS[id].color),
  });
}

/** A ring of floating dust motes around a point. */
function placeDust(game, x, y, z, color, count) {
  for (let i = 0; i < count; i += 1) {
    game.dust.push({
      x: x + (Math.random() - 0.5) * 1.6,
      y: y + (Math.random() - 0.5) * 1.6,
      z: z + (Math.random() - 0.5) * 1.6,
      vx: 0,
      vy: 0,
      vz: 0,
      size: 0.1 + Math.random() * 0.16,
      life: 2,
      maxLife: 2,
      alpha: 0.4,
      color,
    });
  }
}

/** Lay real blocks out from the coast along its bearing; returns the last cell that got one. */
function placeBridge(game, coast, length, block = TIMBER) {
  let end = null;
  for (let i = 1; i <= length; i += 1) {
    const x = Math.round(CENTER.x + coast.dx * (coast.r + i));
    const z = Math.round(CENTER.z + coast.dz * (coast.r + i));
    if (game.world.placeBlock(x, coast.top, z, block)) {
      end = { x, z, y: coast.top, i };
    }
    if (i % 4 === 0) {
      game.world.placeBlock(x, coast.top + 1, z, SKYGLASS);
    }
  }
  return end;
}

export function stageShot(name, game) {
  game.reset(game.seed);
  const { run } = game;
  run.best = Math.max(run.best, 1840);
  // Stage every frame in late-afternoon light rather than the default sunrise palette.
  run.clock = 282;

  if (name === 'title') {
    run.mode = MODE_TITLE;
    setStage(run, 1);
    run.time = 9;
    run.clock = 282;
    game.orbit.angle = 5.42;
    game.orbit.radius = 60;
    game.orbit.height = 30;
    return;
  }

  if (name === 'crumble') {
    const coast = findCoast(game.world, 2.15);
    run.mode = MODE_PLAY;
    run.time = 118;
    run.placed = 34;
    run.mined = 58;
    run.shed = 86;
    setStage(run, 31);
    run.tide = 0.72;
    run.best = 1840;
    // A scarred survivor: the HP bar sits in the amber zone with the stamina bar half spent.
    run.health.hp = 46;
    run.health.stamina = 38;
    carryShards(game, [0, 2, 3, 5, 6, 7]);

    if (!coast) return;
    const end = placeBridge(game, coast, 7);
    if (!end) return;

    // Three planks have already given way; leave the gap and the still-tumbling blocks visible.
    for (let i = 4; i <= 7; i += 1) {
      const x = Math.round(CENTER.x + coast.dx * (coast.r + i));
      const z = Math.round(CENTER.z + coast.dz * (coast.r + i));
      game.world.removeBlock(x, coast.top, z);
      game.world.removeBlock(x, coast.top + 1, z);
      placeCube(game, x, coast.top - 1 - (i - 4) * 2.2, z, i % 2 ? TIMBER : LOAM, (i - 5) * 0.25);
    }
    placeDust(game, end.x + 0.5, coast.top - 2, end.z + 0.5, [0.6, 0.55, 0.45], 26);

    // A raised side view along the span: surviving planks, the gap, and blocks falling into it.
    const sideX = -coast.dz;
    const sideZ = coast.dx;
    const eyeY = coast.top + 4;
    const ex = CENTER.x + coast.dx * (coast.r + 1) + sideX * 5 + 0.5;
    const ez = CENTER.z + coast.dz * (coast.r + 1) + sideZ * 5 + 0.5;
    const gx = CENTER.x + coast.dx * (coast.r + 6) + 0.5;
    const gz = CENTER.z + coast.dz * (coast.r + 6) + 0.5;
    const gy = coast.top - 1;

    game.player.teleport(ex, eyeY - 1.58, ez);
    game.yaw = Math.atan2(gx - ex, gz - ez);
    game.pitch = Math.atan2(gy - eyeY, Math.hypot(gx - ex, gz - ez));

    // The two planks closest to the gap are already darkening and cracking.
    run.warnings = [];
    run.warned = new Set();
    for (const [i, progress] of [[1, 0.92], [3, 0.58]]) {
      const wx = Math.round(CENTER.x + coast.dx * (coast.r + i));
      const wz = Math.round(CENTER.z + coast.dz * (coast.r + i));
      const id = game.world.get(wx, coast.top, wz);
      if (id) {
        run.warnings.push({
          x: wx,
          y: coast.top,
          z: wz,
          id,
          time: (1 - progress) * SHED_WARNING,
          total: SHED_WARNING,
        });
      }
    }

    // Two wraiths haunt the frame. The charged one hangs just past the last plank, flared white so
    // it reads as the danger guarding the gap; the other still circles out over the void. A staged
    // frame never calls update(), so staged wraiths are set-dressing: they cannot lunge or bite.
    const nearGap = (along, up, side) => [
      gx + coast.dx * along + sideX * side,
      gy + up,
      gz + coast.dz * along + sideZ * side,
    ];
    // Just past the last plank, two blocks above the gap lip: the flare lands on the timber and then
    // the empty air beyond it, so the charged wraith is the brightest thing in the frame.
    const [wx, wy, wz] = nearGap(-1.55, 2.1, 1.35);
    game.wraiths.spawnAt(wx, wy, wz, PHASE.WINDUP, 0.4, {
      flare: 0.95,
      color: BLOCKS[CHALK].color,
      spin: 0.4,
    });
    // The drift wraith circles wider and higher, a slate silhouette in the pale void that no longer
    // competes with the charge for attention.
    const [cx, cy, cz] = nearGap(4, 2, 4);
    game.wraiths.spawnAt(cx, cy, cz, PHASE.DRIFT, 2.6, {
      flare: 0.22,
      color: BLOCKS[SLATE].color,
      spin: 2.1,
    });

    run.toast = 'The rim sheds 6 blocks into the void.';
    run.toastTime = 3.2;
    return;
  }

  if (name === 'fall') {
    run.mode = MODE_LOST;
    run.time = 173;
    run.placed = 44;
    run.mined = 71;
    run.shed = 93;
    setStage(run, 41);
    run.best = 1840;
    carryShards(game, [0, 1, 3, 5, 7]);
    game.finish(MODE_LOST, 'The bridge went first, then the ledge under your boots.');

    game.orbit.angle = 4.15;
    game.orbit.radius = 52;
    game.orbit.height = 20;

    const coast = findCoast(game.world, 4.15);
    if (coast) {
      for (let i = 0; i < 7; i += 1) {
        placeCube(
          game,
          coast.x + i * 0.7,
          coast.top - 2 - i * 2.4,
          coast.z - i * 0.5,
          i % 2 ? TIMBER : TURF,
          i * 0.2,
        );
      }

      // A wraith the fall already spent hangs over the void beside the tumbling blocks, about
      // nineteen blocks out from the near rim and ten to its side so the wide orbit camera sees it
      // large rather than as another speck of debris. Its flare has mostly faded, which is exactly
      // what a recover looks like: dim, low and drifting away. Staged, so it never bites.
      const outX = coast.dx;
      const outZ = coast.dz;
      const sideX = -coast.dz;
      const sideZ = coast.dx;
      game.wraiths.spawnAt(
        coast.x + 0.5 + outX * 18.7 + sideX * 9.7,
        coast.top + 4.5,
        coast.z + 0.5 + outZ * 18.7 + sideZ * 9.7,
        PHASE.RECOVER,
        2.4,
        { flare: 0.4, color: BLOCKS[CHALK].color, spin: 1.9 },
      );
    }
    return;
  }

  // The cover shot: a bridge out toward the nearest drifting isle, four shards already carried.
  run.mode = MODE_PLAY;
  run.time = 47;
  run.placed = 27;
  run.mined = 39;
  run.shed = 41;
  // A live wave's worth of tide in the meter, so the last HUD element is legible too.
  run.tide = 0.46;
  setStage(run, 11);
  carryShards(game, [5, 6, 7, 8]);
  run.stock[LOAM] = 18;
  run.stock[SKYGLASS] = 3;
  run.health.hp = 82;
  run.health.stamina = 74;

  const coast = findCoast(game.world, 0.55);
  if (!coast) {
    game.player.spawn(CENTER.x + 6, CENTER.z);
    return;
  }

  const end = placeBridge(game, coast, 11);
  if (!end) return;

  const standI = 6;
  const sx = Math.round(CENTER.x + coast.dx * (coast.r + standI));
  const sz = Math.round(CENTER.z + coast.dz * (coast.r + standI));
  game.player.teleport(sx + 0.5, coast.top + 1.02, sz + 0.5);
  game.yaw = Math.atan2(coast.dx, coast.dz) - 0.05;
  game.pitch = 0.02;
  game.world.placeBlock(end.x, coast.top + 1, end.z, SKYGLASS);

  placeCube(game, end.x + 1.2, coast.top - 2.4, end.z - 0.8, TIMBER, 0);
  placeCube(game, end.x + 0.2, coast.top - 5.2, end.z + 1.1, LOAM, 0);
  placeDust(game, end.x + 0.5, coast.top - 0.5, end.z + 0.5, [0.75, 0.68, 0.52], 12);

  run.toast = 'Skyglass 4 of 9. Three islets still lit.';
  run.toastTime = 3;
  game.target = game.player.raycast(game.yaw, game.pitch);
}
