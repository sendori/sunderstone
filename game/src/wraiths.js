// The Shard Wraiths: the erosion twist given a body. Every wave tears rim blocks into the void, and
// once the Deepening reaches its fifth stage some of those blocks leave a spirit behind. A wraith
// hovers at a distance, telegraphs a straight lunge, and shatters into a shard when struck three
// times — the rim's danger is also the shard source. Which stages may wake wraiths, and how many may
// stalk at once, come from the stage table: this module owns state and behaviour only, never the DOM.

import { BLOCKS, CENTER, STAGES } from './config.js';
import { lookDir } from './player.js';

export const PHASE = { DRIFT: 'drift', WINDUP: 'windup', LUNGE: 'lunge', RECOVER: 'recover' };

// Every wraith number in one place. Times are seconds, distances blocks.
const WRAITH = {
  hp: 3,
  driftRadius: 10,
  driftSpeed: 6.4,
  recoverSpeed: 2.1,
  bob: 0.85,
  hover: 2.35,
  windupTime: 0.8,
  lungeSpeed: 26,
  lungeTime: 0.5,
  hitRadius: 1.2,
  damage: 10,
  knockback: 5,
  reach: 3.5,
  aimDot: 0.55,
  leash: 24,
  fadeTime: 0.9,
  driftMin: 3,
  driftMax: 5,
  recoverMin: 3,
  recoverMax: 4,
};

// The first stage whose table entry allows wraiths (stage 5, index 4). Derived so the tuning stays
// in config.js: raising or lowering that cap opens the haunt earlier or later with no code change.
const FIRST_WRAITH_STAGE = STAGES.findIndex((stage) => stage.maxWraiths > 0);

/** '#rrggbb' to three 0..1 floats, the form the renderer and dust passes take. */
function hexToRgb(hex) {
  const packed = Number.parseInt((hex ?? '#888888').slice(1), 16);
  return [((packed >> 16) & 255) / 255, ((packed >> 8) & 255) / 255, (packed & 255) / 255];
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function horizontalDistance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Distance from a wraith to the player's chest, the point a lunge aims for and hits. */
function chestDistance(wraith, body) {
  return Math.hypot(wraith.x - body.x, wraith.y - (body.y + 1), wraith.z - body.z);
}

/**
 * The wraith roster. `hooks` may supply audio/announcements and the damage and death consequences:
 * onSpawn(wraith), onStrike(wraith, damage, knockback) and onDeath(wraith). Everything spatial is
 * decided here; the run only supplies the player body, the world and the effects.
 */
export function createWraiths(hooks = {}) {
  const list = [];
  const shedPile = [];
  let alert = 0;
  let fading = false;
  let firstSpawned = false;
  // The stage the run is in, mirrored from the game so a wraith's odds and its cap share one table.
  let stageIndex = 0;
  let maxWraiths = 0;

  /** Follow the run's stage: its table entry decides when wraiths wake and how many may stalk. */
  function setStage(index, cap) {
    stageIndex = Math.max(0, Math.floor(index) || 0);
    maxWraiths = Math.max(0, Math.floor(cap) || 0);
  }

  /** How likely a finished wave is to leave a wraith behind: none before stage 5, then rising. */
  function spawnChance() {
    if (maxWraiths <= 0 || stageIndex < FIRST_WRAITH_STAGE) return 0;
    // The first eligible wave always gives one, so the mechanic is discovered rather than missed.
    if (!firstSpawned) return 1;
    return Math.min(0.7, 0.18 + (stageIndex - FIRST_WRAITH_STAGE) * 0.06);
  }

  function reset() {
    list.length = 0;
    shedPile.length = 0;
    alert = 0;
    fading = false;
    firstSpawned = false;
    stageIndex = 0;
    maxWraiths = 0;
  }

  /** Remember a block the rim just took; closeWave() may haunt one of them. */
  function noteShed(x, y, z, id) {
    if (fading) return;
    shedPile.push({ x, y, z, id });
  }

  /** Hand one finished wave its spawn roll. Returns the new wraith, or null when the rim stays empty. */
  function closeWave() {
    const pile = shedPile.splice(0, shedPile.length);
    if (pile.length === 0 || fading) return null;
    if (list.length >= maxWraiths) return null;
    if (Math.random() >= spawnChance()) return null;

    const born = pile[Math.floor(Math.random() * pile.length)];
    const block = BLOCKS[born.id] ?? BLOCKS[1];
    const wraith = {
      x: born.x + 0.5,
      y: born.y + 1.6,
      z: born.z + 0.5,
      vx: 0,
      vy: 0,
      vz: 0,
      angle: Math.random() * Math.PI * 2,
      bob: Math.random() * Math.PI * 2,
      spin: Math.random() * Math.PI * 2,
      hp: WRAITH.hp,
      phase: PHASE.DRIFT,
      arrived: false,
      timer: randomBetween(WRAITH.driftMin, WRAITH.driftMax),
      flare: 0,
      hitFlash: 0,
      struck: false,
      fade: 1,
      color: hexToRgb(block.color),
    };
    list.push(wraith);
    firstSpawned = true;
    hooks.onSpawn?.(wraith);
    return wraith;
  }

  /**
   * Stand a wraith at an exact spot, already part-way into its phase, for a staged still frame.
   * Staging only: no spawn roll, no cap and no wave credit, and nothing here ticks on its own — a
   * ?shot= frame renders once without ever calling update(), so these wraiths cannot fight or bite.
   * `timer` is the seconds left in `phase`; `options.flare` overrides the telegraph brightness (it
   * defaults to the phase's own level, so a windup still reads as charged and a recover as spent).
   */
  function spawnAt(x, y, z, phase = PHASE.DRIFT, timer = 2.5, options = {}) {
    const chosen = Object.values(PHASE).includes(phase) ? phase : PHASE.DRIFT;
    const defaultFlare = chosen === PHASE.WINDUP ? 0.85 : chosen === PHASE.LUNGE ? 1 : 0;
    const wraith = {
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      // A frozen wraith has no velocity to lean on, so `angle` and `spin` are picked to read static.
      angle: options.angle ?? 0,
      bob: options.bob ?? Math.PI / 2,
      spin: options.spin ?? 0.7,
      hp: WRAITH.hp,
      phase: chosen,
      arrived: true,
      timer,
      flare: options.flare ?? defaultFlare,
      hitFlash: options.hitFlash ?? 0,
      struck: false,
      fade: options.fade ?? 1,
      color: hexToRgb(options.color),
    };
    list.push(wraith);
    return wraith;
  }

  /** Ease the wraith toward a point; the velocity lag keeps drift and recover motion soft. */
  function steer(wraith, tx, ty, tz, speed, dt) {
    const dx = tx - wraith.x;
    const dy = ty - wraith.y;
    const dz = tz - wraith.z;
    const length = Math.hypot(dx, dy, dz) || 1;
    const ease = Math.min(1, dt * 3.4);
    wraith.vx += ((dx / length) * speed - wraith.vx) * ease;
    wraith.vy += ((dy / length) * speed - wraith.vy) * ease;
    wraith.vz += ((dz / length) * speed - wraith.vz) * ease;
    wraith.x += wraith.vx * dt;
    wraith.y += wraith.vy * dt;
    wraith.z += wraith.vz * dt;
  }

  /** The wraith gathers itself: a bright, rising telegraph the player has 0.8 s to answer. */
  function beginWindup(wraith) {
    wraith.phase = PHASE.WINDUP;
    wraith.timer = WRAITH.windupTime;
    wraith.flare = 0;
    wraith.struck = false;
    hooks.audio?.play('wraithWindup');
  }

  /** Freeze the aim at the chest position when the windup ends, then fly straight through it. */
  function beginLunge(wraith, body) {
    const dx = body.x - wraith.x;
    const dy = body.y + 1 - wraith.y;
    const dz = body.z - wraith.z;
    const length = Math.hypot(dx, dy, dz) || 1;
    wraith.vx = (dx / length) * WRAITH.lungeSpeed;
    wraith.vy = (dy / length) * WRAITH.lungeSpeed;
    wraith.vz = (dz / length) * WRAITH.lungeSpeed;
    wraith.phase = PHASE.LUNGE;
    wraith.timer = WRAITH.lungeTime;
    wraith.struck = false;
  }

  function beginRecover(wraith) {
    wraith.phase = PHASE.RECOVER;
    wraith.timer = randomBetween(WRAITH.recoverMin, WRAITH.recoverMax);
    wraith.vx *= 0.2;
    wraith.vy *= 0.2;
    wraith.vz *= 0.2;
  }

  /** Keep every wraith over the isle and above whatever ground is under it, even mid-flight. */
  function contain(wraith, world) {
    const dx = wraith.x - CENTER.x;
    const dz = wraith.z - CENTER.z;
    const distance = Math.hypot(dx, dz);
    if (distance > WRAITH.leash) {
      const scale = WRAITH.leash / distance;
      wraith.x = CENTER.x + dx * scale;
      wraith.z = CENTER.z + dz * scale;
      wraith.vx *= 0.35;
      wraith.vz *= 0.35;
    }

    const ground = world?.topSolid?.(Math.floor(wraith.x), Math.floor(wraith.z)) ?? -1;
    const floor = ground >= 0 ? ground + 1.3 : 2;
    if (wraith.y < floor) {
      wraith.y = floor;
      wraith.vy = Math.max(0, wraith.vy);
    }
  }

  function step(wraith, dt, body, world) {
    wraith.spin += dt * 0.8;
    wraith.hitFlash = Math.max(0, wraith.hitFlash - dt);

    switch (wraith.phase) {
      case PHASE.DRIFT: {
        // Circle the walker at a fixed radius, bobbing, so the mob reads as a stalking spirit.
        wraith.bob += dt * 1.6;
        wraith.angle += dt * 0.5;
        const tx = body.x + Math.cos(wraith.angle) * WRAITH.driftRadius;
        const tz = body.z + Math.sin(wraith.angle) * WRAITH.driftRadius;
        const ty = body.y + WRAITH.hover + Math.sin(wraith.bob) * WRAITH.bob;
        steer(wraith, tx, ty, tz, WRAITH.driftSpeed, dt);

        // The 3-5 s circling window starts when the wraith reaches the ring, not when the rim
        // birthed it, so a far spawn still gets a readable stalk before it commits.
        const distance = horizontalDistance(wraith, body);
        if (!wraith.arrived && distance < 12) {
          wraith.arrived = true;
          wraith.timer = randomBetween(WRAITH.driftMin, WRAITH.driftMax);
        }

        wraith.timer -= dt;
        if (wraith.timer <= 0) {
          if (distance < 15) beginWindup(wraith);
          else wraith.timer = 1.2; // still crossing toward the ring; keep closing in
        }
        break;
      }

      case PHASE.WINDUP: {
        // Hover almost still while flaring, so the lunge line is easy to read and dodge.
        wraith.vx *= 1 - Math.min(1, dt * 6);
        wraith.vz *= 1 - Math.min(1, dt * 6);
        wraith.vy *= 1 - Math.min(1, dt * 6);
        wraith.y += dt * 0.55;
        wraith.flare = Math.min(1, wraith.flare + dt * 5);
        wraith.timer -= dt;
        if (wraith.timer <= 0) beginLunge(wraith, body);
        break;
      }

      case PHASE.LUNGE: {
        wraith.x += wraith.vx * dt;
        wraith.y += wraith.vy * dt;
        wraith.z += wraith.vz * dt;
        wraith.timer -= dt;

        if (chestDistance(wraith, body) < WRAITH.hitRadius) {
          if (!wraith.struck) {
            wraith.struck = true;
            hooks.onStrike?.(wraith, WRAITH.damage, WRAITH.knockback);
          }
          beginRecover(wraith);
        } else if (wraith.timer <= 0) {
          // A miss keeps its momentum and overshoots before recovering anyway.
          beginRecover(wraith);
        }
        break;
      }

      case PHASE.RECOVER: {
        // Slow, low and vulnerable: the window to land the three hits.
        wraith.bob += dt * 1.1;
        wraith.flare = Math.max(0, wraith.flare - dt * 2);
        const tx = body.x + Math.cos(wraith.angle + Math.PI) * (WRAITH.driftRadius * 0.7);
        const tz = body.z + Math.sin(wraith.angle + Math.PI) * (WRAITH.driftRadius * 0.7);
        const ty = body.y + 2.9 + Math.sin(wraith.bob) * 0.5;
        steer(wraith, tx, ty, tz, WRAITH.recoverSpeed, dt);

        wraith.timer -= dt;
        if (wraith.timer <= 0) {
          wraith.phase = PHASE.DRIFT;
          wraith.timer = randomBetween(WRAITH.driftMin, WRAITH.driftMax);
          wraith.angle = Math.atan2(wraith.z - body.z, wraith.x - body.x);
        }
        break;
      }

      default:
        break;
    }

    contain(wraith, world);
  }

  /** Advance every wraith; while fading they only shrink away, with no behaviour left. */
  function update(dt, player, world) {
    alert = 0;
    const body = player?.body;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const wraith = list[i];
      if (fading) {
        wraith.fade -= dt / WRAITH.fadeTime;
        if (wraith.fade <= 0) list.splice(i, 1);
        continue;
      }
      if (!body) continue;

      step(wraith, dt, body, world);
      if (wraith.phase === PHASE.WINDUP) {
        // Full strength inside four blocks, tapering out by eighteen, so the normal ten-block
        // windup still lights the HUD edge clearly without being a jump scare.
        const reach = horizontalDistance(wraith, body);
        const proximity = Math.max(0, Math.min(1, 1 - Math.max(0, reach - 4) / 14));
        const progress = 1 - Math.max(0, wraith.timer) / WRAITH.windupTime;
        alert = Math.max(alert, proximity * (0.45 + 0.55 * progress));
      }
    }
  }

  /**
   * A left click aimed at a wraith in reach: one hit point, or a shatter on the third. Returns true
   * when the swing connected, so the run can skip mining the block behind it.
   */
  function strike(player, yaw, pitch) {
    if (fading || !player) return false;
    const eye = player.eye();
    const dir = lookDir(yaw, pitch);
    let target = null;
    let bestDistance = WRAITH.reach;

    for (const wraith of list) {
      const dx = wraith.x - eye[0];
      const dy = wraith.y - eye[1];
      const dz = wraith.z - eye[2];
      const distance = Math.hypot(dx, dy, dz);
      if (distance > bestDistance) continue;
      const facing = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / (distance || 1);
      if (facing < WRAITH.aimDot) continue;
      target = wraith;
      bestDistance = distance;
    }

    if (!target) return false;

    target.hp -= 1;
    target.hitFlash = 0.2;
    if (target.hp <= 0) {
      const index = list.indexOf(target);
      if (index >= 0) list.splice(index, 1);
      hooks.onDeath?.(target);
    } else {
      // A hit shoves the spirit back a little, so trading blows stays readable.
      target.vx += dir[0] * 2.6;
      target.vy += 1.2;
      target.vz += dir[2] * 2.6;
      hooks.audio?.play('crack');
    }
    return true;
  }

  /** Every wraith fades out with the run, whether it was won or lost. */
  function fadeAll() {
    if (list.length === 0) return;
    fading = true;
    alert = 0;
    for (const wraith of list) wraith.fade = 1;
  }

  /**
   * Three semi-transparent cubes per wraith, tinted with its birth colour and brighter during the
   * windup. Shaped exactly like the debris cubes the renderer already knows how to spin.
   */
  function parts(time) {
    const out = [];
    for (const wraith of list) {
      // Flare is lit by the windup and stays lit through the lunge, so the charge reads as a streak.
      const flare = wraith.flare;
      const white = Math.min(1, flare * 0.85 + wraith.hitFlash * 3);
      const bright = 1 + flare * 0.35;
      const alpha = (0.42 + flare * 0.34 + wraith.hitFlash * 2) * Math.max(0, wraith.fade);
      for (let i = 0; i < 3; i += 1) {
        const size = i === 0 ? 0.68 : 0.34;
        const radius = i === 0 ? 0 : 0.46;
        const angle = wraith.spin + i * 2.1 + time * 0.25;
        out.push({
          x: wraith.x + Math.cos(angle) * radius,
          y: wraith.y + (i === 0 ? 0 : Math.sin(angle * 1.7 + i) * 0.24),
          z: wraith.z + Math.sin(angle) * radius,
          size,
          rot: wraith.spin + i * 1.4,
          color: [
            Math.min(1, wraith.color[0] * bright + white),
            Math.min(1, wraith.color[1] * bright + white),
            Math.min(1, wraith.color[2] * bright + white),
            Math.min(1, alpha),
          ],
        });
      }
    }
    return out;
  }

  return {
    reset,
    setStage,
    spawnAt,
    noteShed,
    closeWave,
    update,
    strike,
    fadeAll,
    parts,
    get alert() {
      return alert;
    },
    get fading() {
      return fading;
    },
    get list() {
      return list;
    },
    get count() {
      return list.length;
    },
  };
}
