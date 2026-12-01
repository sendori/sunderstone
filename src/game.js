// A run of Sunderstone: the isle, the walker, the shards, the shedding rim and the two ways a run
// can end. The twist is erode(): every wave takes exposed blocks, and anything built past the
// original coastline is treated as outward, so bridges are only ever loans against the clock.

import {
  AIR,
  AMBER,
  BLOCKS,
  BEST_KEY,
  CENTER,
  CHALK,
  CRUMBLE_EVERY,
  CRAFT_RECIPES,
  HOTBAR,
  LOAM,
  SHARD,
  SHARD_GOAL,
  SHED_WARNING,
  SKYGLASS,
  SLATE,
  STAGES,
  START_STOCK,
  TURF,
  VOID_Y,
  stageForWaves,
} from './config.js';
import { createWorld } from './world.js';
import { createPlayer } from './player.js';
import { applyDamage, createHealth, isLowHp, tickHealth } from './health.js';
import { createWraiths } from './wraiths.js';

export const MODE_TITLE = 'title';
export const MODE_PLAY = 'play';
export const MODE_PAUSED = 'paused';
export const MODE_WON = 'won';
export const MODE_LOST = 'lost';

const DEBRIS_CAP = 160;
const DUST_CAP = 280;
// The fastest a wave may come, even at stage 10: a floor so the last stages stay playable.
const WAVE_FLOOR = 1.55;
// How long the little camera jolt on a wraith death lasts, in seconds.
const SHAKE_TIME = 0.22;
// Every timing a shed wave needs, in one place: how long a rim block stays warned and how fast the
// tide meter drains afterwards.
const SHED_TIMING = {
  warning: SHED_WARNING,
  drain: 0.75,
};
// What a mined block leaves in the pack; anything not listed yields a block of its own kind.
const MINED_AS = new Map([
  [TURF, LOAM],
  [CHALK, SLATE],
  [AMBER, SKYGLASS],
]);

/** '#rrggbb' to three floats in 0..1, the form the particle passes render with. */
function colorFromHex(hex) {
  const packed = Number.parseInt((hex ?? '#888888').slice(1), 16);
  return [((packed >> 16) & 255) / 255, ((packed >> 8) & 255) / 255, (packed & 255) / 255];
}

function loadBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function storeBest(score) {
  try {
    window.localStorage.setItem(BEST_KEY, String(score));
  } catch {
    // Storage can be refused; the best score then only lives for this visit.
  }
}

function cellKey(x, y, z) {
  return `${x},${y},${z}`;
}

export function createGame(seed, audio) {
  const game = {
    seed,
    world: null,
    player: null,
    run: null,
    yaw: 0,
    pitch: -0.05,
    dirty: new Set(),
    debris: [],
    dust: [],
    collected: new Set(),
    orbit: { angle: 5.55, radius: 60, height: 30, targetY: 27 },
    cameraLocked: false,
    target: null,
  };

  // One state object lives for the whole visit: a reset lays fresh progress fields over it, so
  // closures and the HUD can hold on to `run` without ever re-reading game.run.
  const run = { mode: MODE_TITLE, best: loadBest(), ...freshRunState() };
  game.run = run;

  /** Mark the chunk around (x, z) plus its four neighbours for a later mesh rebuild. */
  function touchChunk(x, z) {
    const cx = Math.floor(x / 16);
    const cz = Math.floor(z / 16);
    game.dirty.add(`${cx},${cz}`);
    game.dirty.add(`${cx + 1},${cz}`);
    game.dirty.add(`${cx - 1},${cz}`);
    game.dirty.add(`${cx},${cz + 1}`);
    game.dirty.add(`${cx},${cz - 1}`);
  }

  function announce(text, seconds = 2.4) {
    run.toast = text;
    run.toastTime = seconds;
  }

  /**
   * Put a shard into the world where a wraith fell, so it can be mined like any other. The cell is
   * searched upward and downward from the death point for free, never-collected space.
   */
  function dropShardAt(x, y, z) {
    const cx = Math.floor(x);
    const cz = Math.floor(z);
    if (!game.world.inside(cx, 0, cz)) return false;

    for (let step = 0; step <= 8; step += 1) {
      const heights = step === 0 ? [y] : [y - step, y + step];
      for (const raw of heights) {
        const cy = Math.floor(raw);
        if (cy < 1 || cy >= game.world.H - 1) continue;
        if (game.world.get(cx, cy, cz) !== AIR) continue;
        if (game.collected.has(cellKey(cx, cy, cz))) continue;
        // Never seal a shard inside the walker; try the next free height instead.
        if (game.player.overlaps(cx, cy, cz)) continue;
        if (!game.world.placeBlock(cx, cy, cz, SHARD)) continue;
        game.world.shards.push({ x: cx, y: cy, z: cz });
        touchChunk(cx, cz);
        return true;
      }
    }
    return false;
  }

  // The wraith roster lives for the whole visit and is emptied by every reset. Its hooks route
  // damage through health.js, drop the reward shard and keep the run's messages and sound in one place.
  let wraithAnnounced = false;
  const wraiths = createWraiths({
    audio,
    onSpawn() {
      if (wraithAnnounced) return;
      wraithAnnounced = true;
      announce('A shard wraith rises from the falling rim.', 3.4);
    },
    onStrike(wraith, damage, knockback) {
      if (run.mode !== MODE_PLAY || run.health.hp <= 0) return;
      applyDamage(run.health, damage);
      const body = game.player.body;
      const dx = body.x - wraith.x;
      const dz = body.z - wraith.z;
      const length = Math.hypot(dx, dz) || 1;
      body.knockX += (dx / length) * knockback;
      body.knockZ += (dz / length) * knockback;
      body.vy = Math.max(body.vy, 1.8);
      audio?.play('hurt');
      announce(`The wraith's lunge tears through you: -${damage} HP.`, 2.2);
    },
    onDeath(wraith) {
      puff(wraith.x, wraith.y, wraith.z, wraith.color, 34, 3.4, 0.15);
      puff(wraith.x, wraith.y, wraith.z, [1, 1, 1], 12, 2.2, 0.1);
      run.shake = SHAKE_TIME;
      dropShardAt(wraith.x, wraith.y, wraith.z);
      audio?.play('wraithDeath');
      announce('The wraith shatters — it drops a shard.', 2.6);
    },
  });
  game.wraiths = wraiths;

  /**
   * Pick a spot on open turf a short walk from the Heartstone. The first turf cell found wins;
   * a terrain fallback is remembered in case the whole ring is covered by decoration.
   */
  function placeOnIsland() {
    let fallback = null;
    for (let radius = 4; radius < 14; radius += 1) {
      for (let step = 0; step < 16; step += 1) {
        const angle = (step / 16) * Math.PI * 2;
        const x = Math.round(CENTER.x + Math.cos(angle) * radius);
        const z = Math.round(CENTER.z + Math.sin(angle) * radius);
        const top = game.world.topSolid(x, z);
        if (top < 18 || game.world.isGuarded(x, z)) continue;
        if (game.world.get(x, top + 1, z) !== AIR) continue;
        if (game.world.get(x, top + 2, z) !== AIR) continue;
        if (game.world.get(x, top + 3, z) !== AIR) continue;
        if (fallback === null) fallback = { x, z };
        if (game.world.get(x, top, z) === TURF) {
          game.player.spawn(x, z);
          game.yaw = Math.atan2(x - CENTER.x, z - CENTER.z);
          return;
        }
      }
      if (fallback !== null && radius > 8) break;
    }
    const spot = fallback ?? { x: CENTER.x, z: CENTER.z };
    game.player.spawn(spot.x, spot.z);
    game.yaw = fallback ? Math.atan2(spot.x - CENTER.x, spot.z - CENTER.z) : 0;
  }

  /**
   * The progress fields every run begins with. Arrays are rebuilt rather than cleared here so a
   * reset can never share a warning list or pack with the run before it. Mode and best score are
   * deliberately absent: they outlive a reset.
   */
  function freshRunState() {
    return {
      time: 0,
      clock: 0,
      shards: 0,
      placed: 0,
      mined: 0,
      shed: 0,
      outward: 0,
      waves: 0,
      // The Deepening: the stage index, its name for the HUD, and a counter the HUD animates on.
      stage: 0,
      stageName: STAGES[0].name,
      stageSerial: 0,
      slot: 0,
      inventory: false,
      warnings: [],
      warned: new Set(),
      stock: { ...START_STOCK },
      health: createHealth(),
      endKind: 'void',
      heartbeatTimer: 0,
      toast: '',
      toastTime: 0,
      tide: 0,
      shake: 0,
      mineCooldown: 0,
      buildCooldown: 0,
      wave: CRUMBLE_EVERY,
      score: 0,
      endText: '',
    };
  }

  /** Build the isle for `nextSeed` and stand the walker on it; run state is reset separately. */
  function spawnIsle(nextSeed) {
    game.seed = nextSeed >>> 0;
    game.world = createWorld(game.seed);
    game.player = createPlayer(game.world);
    game.collected.clear();
    game.debris.length = 0;
    game.dust.length = 0;
    game.dirty.clear();
    game.target = null;
    placeOnIsland();
    game.pitch = -0.04;
  }

  /** The one gate every mode change passes through, so cards and the day clock agree. */
  function setMode(mode) {
    run.mode = mode;
  }

  /** Lay a new isle, then clear every progress field on the same run object. */
  function reset(nextSeed) {
    spawnIsle(nextSeed);
    Object.assign(run, freshRunState());
    wraiths.reset();
    wraiths.setStage(run.stage, STAGES[run.stage].maxWraiths);
    wraithAnnounced = false;
  }

  /** The only live entry point: build an isle, settle the walker, and open the run in play. */
  function start(nextSeed) {
    reset(nextSeed ?? Math.floor(Math.random() * 4294967296));
    setMode(MODE_PLAY);
    game.player.teleport(game.player.body.x, game.player.body.y, game.player.body.z);
    announce('Collect 9 Skyglass Shards before the isle sheds away.', 5);
    audio?.unlock();
  }

  function currentScore() {
    return run.shards * 120 + run.placed * 5 + run.mined * 2;
  }

  function finish(mode, text, kind = 'void') {
    setMode(mode);
    run.endText = text;
    run.endKind = kind;
    run.score = currentScore();
    if (run.score > run.best) {
      run.best = run.score;
      storeBest(run.best);
    }
    audio?.play(mode === MODE_WON ? 'win' : 'lose');
    wraiths.fadeAll();
  }

  /** Give a capped particle list room for one more, oldest first. */
  function makeRoom(list, cap) {
    if (list.length >= cap) list.shift();
  }

  /** Spawn a short-lived cluster of dust motes at a block centre. */
  function puff(x, y, z, color, count, power = 2.2, size = 0.16) {
    for (let i = 0; i < count; i += 1) {
      makeRoom(game.dust, DUST_CAP);
      const life = 0.5 + Math.random() * 0.8;
      game.dust.push({
        x: x + (Math.random() - 0.5) * 0.8,
        y: y + (Math.random() - 0.5) * 0.8,
        z: z + (Math.random() - 0.5) * 0.8,
        vx: (Math.random() - 0.5) * power,
        vy: Math.random() * power * 0.8,
        vz: (Math.random() - 0.5) * power,
        size: size * (0.6 + Math.random()),
        life,
        maxLife: life,
        alpha: 0.55,
        color,
      });
    }
  }

  /** Add one spinning cube; `whole` makes a shed block fall intact and vertically instead of bursting. */
  function addDebris(x, y, z, id, whole = false) {
    makeRoom(game.debris, DEBRIS_CAP);
    const block = BLOCKS[id] ?? BLOCKS[LOAM];
    const spread = whole ? 0.12 : 0.4;
    game.debris.push({
      x: x + 0.5 + (Math.random() - 0.5) * spread,
      y: y + 0.5 + (Math.random() - 0.5) * spread,
      z: z + 0.5 + (Math.random() - 0.5) * spread,
      vx: (Math.random() - 0.5) * (whole ? 0.5 : 1.4),
      vy: whole ? -0.3 - Math.random() * 0.9 : 0.4 + Math.random() * 1.8,
      vz: (Math.random() - 0.5) * (whole ? 0.5 : 1.4),
      size: whole ? 0.92 + Math.random() * 0.1 : 0.5 + Math.random() * 0.42,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 4,
      life: whole ? 6 : 7,
      color: colorFromHex(block.color),
    });
  }

  function takeShard(hit) {
    game.world.removeBlock(hit.x, hit.y, hit.z);
    game.collected.add(cellKey(hit.x, hit.y, hit.z));
    run.shards += 1;
    touchChunk(hit.x, hit.z);
    addDebris(hit.x, hit.y, hit.z, SHARD);
    puff(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, [0.62, 0.95, 1], 26, 2.8, 0.12);
    audio?.play('shard');
    if (run.shards >= SHARD_GOAL) {
      finish(MODE_WON, 'Every shard is yours. The isle holds.');
    } else {
      announce(`Skyglass ${run.shards} of ${SHARD_GOAL}. ${SHARD_GOAL - run.shards} still out there.`, 3);
    }
  }

  function mine(hit) {
    if (!hit) return;
    const id = hit.id;
    if (id === SHARD) {
      takeShard(hit);
      return;
    }

    const block = BLOCKS[id];
    if (!block.mineable) {
      announce('Anchorstone: the Heartstone will not give.', 2.2);
      audio?.play('empty');
      return;
    }

    game.world.removeBlock(hit.x, hit.y, hit.z);
    touchChunk(hit.x, hit.z);
    run.mined += 1;

    const yielded = MINED_AS.get(id) ?? id;
    if (yielded in run.stock) run.stock[yielded] += 1;

    puff(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, colorFromHex(block.color), 8, 1.6, 0.13);
    audio?.play('mine');
  }

  function build(hit) {
    if (!hit) return;
    const id = HOTBAR[run.slot];
    if (!(run.stock[id] > 0)) {
      announce(`No ${BLOCKS[id].name} left: mine more stone, soil or skyglass.`, 2.4);
      audio?.play('empty');
      return;
    }

    const x = hit.x + hit.nx;
    const y = hit.y + hit.ny;
    const z = hit.z + hit.nz;
    if (!game.world.inside(x, y, z)) return;
    if (game.world.get(x, y, z) !== AIR) return;
    if (game.player.overlaps(x, y, z)) return;
    if (!game.player.reaches(x, y, z)) return;
    if (!game.world.placeBlock(x, y, z, id)) return;

    run.stock[id] -= 1;
    run.placed += 1;
    touchChunk(x, z);
    puff(x + 0.5, y + 0.5, z + 0.5, colorFromHex(BLOCKS[id].color), 5, 1.2, 0.1);
    audio?.play('place');

    if (game.world.isOutward(x, z)) {
      run.outward += 1;
      if (run.outward === 4) announce('Anything built over the void is on borrowed time.', 3.2);
    }
  }

  /** Spend one recipe's inputs and bank its output; false when the pack cannot afford it. */
  function craft(index) {
    const recipe = CRAFT_RECIPES[index];
    if (!recipe) return false;
    const have = run.stock[recipe.from] ?? 0;
    if (have < recipe.fromCount) return false;
    run.stock[recipe.from] = have - recipe.fromCount;
    run.stock[recipe.to] = (run.stock[recipe.to] ?? 0) + recipe.toCount;
    return true;
  }

  /** The gap before the next wave: the current stage's multiplier on the base interval, floored. */
  function waveInterval() {
    const stage = STAGES[run.stage] ?? STAGES[0];
    return Math.max(WAVE_FLOOR, CRUMBLE_EVERY * stage.waveMul);
  }

  /**
   * Re-read the Deepening stage from the wave count. Every change reaches the wraith cap, the HUD
   * (through the serial it animates on) and the player, through one announcement; going deeper is
   * announced once, and only on the way up.
   */
  function syncStage() {
    const index = stageForWaves(run.waves);
    if (index === run.stage) return;
    const deeper = index > run.stage;
    run.stage = index;
    run.stageName = STAGES[index].name;
    run.stageSerial += 1;
    wraiths.setStage(index, STAGES[index].maxWraiths);
    if (deeper) {
      announce(`The isle deepens: Stage ${index + 1} — ${STAGES[index].name}.`, 3.4);
      audio?.play('deepen');
    }
  }

  /** Queue one block for the coming wave; false when it is already queued, gone, or a shard. */
  function queueWarning(block) {
    const key = cellKey(block.x, block.y, block.z);
    if (run.warned.has(key)) return false;

    const id = game.world.get(block.x, block.y, block.z);
    if (id === AIR || id === SHARD) return false;

    run.warned.add(key);
    run.warnings.push({
      x: block.x,
      y: block.y,
      z: block.z,
      id,
      time: SHED_TIMING.warning,
      total: SHED_TIMING.warning,
    });
    return true;
  }

  /** Mark the blocks the next wave will take; returns how many were warned this pass. */
  function warnRimBlocks() {
    const candidates = game.world.rimCandidates(
      game.player.body.x,
      game.player.body.z,
      Math.floor(run.time * 10),
    );
    const limit = Math.min(candidates.length, STAGES[run.stage].shed);

    let marked = 0;
    for (const candidate of candidates) {
      if (marked >= limit) break;
      if (queueWarning(candidate)) marked += 1;
    }
    return marked;
  }

  /** Begin the next rim wave: warn a fresh set of blocks, then shorten the gap before the one after. */
  function erode() {
    run.waves += 1;
    syncStage();
    run.wave = waveInterval();
    if (warnRimBlocks() > 0) audio?.play('crack');
  }

  /**
   * Fire a wave's feedback exactly once: bank the shed count and play the crumble. The falling
   * blocks and the sound carry the wave; the HUD stays quiet, and the camera deliberately stays
   * still because the old shake made players queasy.
   */
  function beginShedFeedback(blocks) {
    run.shed += blocks;
    // The tide meter is how active the rim is right now: every wave feeds it and it drains between
    // waves in advanceShedFeedback. No flash, no flare; the bar alone carries the pressure.
    run.tide = Math.min(1, run.tide + blocks / 6);
    audio?.play('crumble');
    if (run.waves % 5 === 0) announce(`The rim sheds ${blocks} blocks into the void.`, 2.6);
    // Hand the wave its spawn roll last, so a wraith's first line is never overwritten by the
    // five-wave shed announcement that fires on the same wave.
    wraiths.closeWave();
  }

  /** Drop a warning from the live list and free its cell for a later wave. */
  function releaseWarning(index) {
    const warning = run.warnings[index];
    run.warned.delete(cellKey(warning.x, warning.y, warning.z));
    run.warnings.splice(index, 1);
  }

  /** Take a block away and leave a whole cube tumbling into the void. */
  function shedBlock(warning) {
    game.world.removeBlock(warning.x, warning.y, warning.z);
    touchChunk(warning.x, warning.z);
    wraiths.noteShed(warning.x, warning.y, warning.z, warning.id);
    addDebris(warning.x, warning.y, warning.z, warning.id, true);
    puff(
      warning.x + 0.5,
      warning.y + 0.5,
      warning.z + 0.5,
      colorFromHex(BLOCKS[warning.id].color),
      5,
      1.8,
      0.18,
    );
  }

  /** Age the warnings, dropping any whose block changed, and fire one feedback burst per wave. */
  function updateWarnings(dt) {
    let shedNow = 0;
    let shedHit = 0;

    for (let i = run.warnings.length - 1; i >= 0; i -= 1) {
      const warning = run.warnings[i];

      if (game.world.get(warning.x, warning.y, warning.z) !== warning.id) {
        releaseWarning(i);
        continue;
      }

      warning.time -= dt;
      if (warning.time > 0) continue;

      releaseWarning(i);
      shedBlock(warning);
      shedNow += 1;

      // A block that drops from under or beside the walker is a hit: close blocks hurt most.
      const body = game.player.body;
      const distance = Math.hypot(
        warning.x + 0.5 - body.x,
        warning.y + 0.5 - (body.y + 0.9),
        warning.z + 0.5 - body.z,
      );
      // The stage scales the bite of a collapsing block; a hit is paid once per frame, not per block.
      if (distance < 2.8) {
        const base = distance < 1.7 ? 16 : 9;
        shedHit = Math.max(shedHit, Math.round(base * STAGES[run.stage].shedDamage));
      }
    }

    if (shedNow > 0) beginShedFeedback(shedNow);
    if (shedHit > 0 && run.health.hp > 0) {
      applyDamage(run.health, shedHit);
      audio?.play('hurt');
      announce(`The collapsing rim catches you: -${shedHit} HP.`, 2.4);
    }
    if (run.health.hp <= 0) {
      finish(MODE_LOST, 'The collapsing rim broke you. The shards stay behind.', 'hp');
    }
  }

  /** Let the rim-tide meter drain. */
  function advanceShedFeedback(dt) {
    run.tide = Math.max(0, run.tide - dt * SHED_TIMING.drain);
  }

  const DEBRIS_GRAVITY = 22;
  const DUST_RISE = 0.9;
  const DUST_DRAG = 1.4;

  function stepDebris(dt) {
    for (let i = game.debris.length - 1; i >= 0; i -= 1) {
      const cube = game.debris[i];
      cube.life -= dt;
      cube.vy -= DEBRIS_GRAVITY * dt;
      cube.x += cube.vx * dt;
      cube.y += cube.vy * dt;
      cube.z += cube.vz * dt;
      cube.rot += cube.spin * dt;
      if (cube.life <= 0 || cube.y < VOID_Y - 8) game.debris.splice(i, 1);
    }
  }

  function stepDust(dt) {
    const drag = 1 - dt * DUST_DRAG;
    for (let i = game.dust.length - 1; i >= 0; i -= 1) {
      const mote = game.dust[i];
      mote.life -= dt;
      mote.x += mote.vx * dt;
      mote.y += mote.vy * dt;
      mote.z += mote.vz * dt;
      mote.vy += DUST_RISE * dt;
      mote.vx *= drag;
      mote.vz *= drag;
      if (mote.life <= 0) game.dust.splice(i, 1);
    }
  }

  /** Cubes fall first, then motes drift; both lists are oldest-first so a backward sweep is safe. */
  function advanceParticles(dt) {
    stepDebris(dt);
    stepDust(dt);
  }

  function nearestShard() {
    let nearest = null;
    for (const shard of game.world?.shards ?? []) {
      if (game.collected.has(cellKey(shard.x, shard.y, shard.z))) continue;
      const dx = shard.x + 0.5 - game.player.body.x;
      const dz = shard.z + 0.5 - game.player.body.z;
      const distance = Math.hypot(dx, dz);
      if (nearest === null || distance < nearest.distance) {
        nearest = { distance, bearing: Math.atan2(dx, dz) };
      }
    }
    return nearest;
  }

  function update(dt, controls) {
    run.time += dt;
    // The day clock only advances while the isle is live; pause cards, the open pack and end
    // cards all freeze it where it stands.
    if (run.mode === MODE_PLAY) run.clock += dt;
    if (run.toastTime > 0) run.toastTime = Math.max(0, run.toastTime - dt);
    advanceShedFeedback(dt);
    advanceParticles(dt);
    run.shake = Math.max(0, run.shake - dt);
    // Wraiths tick with the live run; once it is over they only finish fading out.
    if (run.mode === MODE_PLAY || wraiths.fading) wraiths.update(dt, game.player, game.world);

    if (run.mode !== MODE_PLAY) return;

    const health = run.health;
    const move = controls.move;
    const moving = Math.abs(move.forward) + Math.abs(move.strafe) > 0.01;
    // Sprint only when the stamina budget allows it; the walk key still works while exhausted.
    const sprinting = !!controls.sprint && moving && health.canSprint && !health.exhausted;

    updateWarnings(dt);
    if (run.mode !== MODE_PLAY) return;

    game.player.update(dt, move, controls.jump, sprinting, game.yaw);
    if (game.player.body.y < VOID_Y) {
      finish(MODE_LOST, 'The void takes you.', 'void');
      announce('R or click to try a new isle.', 4);
      return;
    }

    // A hard landing banks the impact speed player.js measured; it is paid here as HP.
    if (game.player.body.pendingFallDamage > 0) {
      const fall = Math.round(Math.min(45, game.player.body.pendingFallDamage));
      game.player.body.pendingFallDamage = 0;
      if (fall >= 1) {
        applyDamage(health, fall);
        audio?.play('hurt');
        announce(`Hard landing: -${fall} HP.`, 2);
      }
    }

    // Cracking blocks overhead and a wraith winding up both count as danger, holding regen back.
    const body = game.player.body;
    const danger =
      wraiths.alert > 0 ||
      run.warnings.some(
        (warning) =>
          Math.hypot(warning.x + 0.5 - body.x, warning.z + 0.5 - body.z) < 3.2 &&
          Math.abs(warning.y + 0.5 - (body.y + 0.9)) < 3,
      );
    const status = tickHealth(health, dt, { moving, sprinting, inDanger: danger });
    if (status.becameExhausted) {
      audio?.play('exhausted');
      announce('Out of breath: stamina is spent until it recovers to 30%.', 3);
    } else if (status.recoveredExhaustion) {
      announce('Breath back. Sprint ready.', 1.6);
    }

    // A slow heartbeat under the wind while the HP bar is critical.
    run.heartbeatTimer -= dt;
    if (isLowHp(health) && run.heartbeatTimer <= 0) {
      audio?.play('heartbeat');
      run.heartbeatTimer = 0.95;
    } else if (!isLowHp(health)) {
      run.heartbeatTimer = 0;
    }

    if (health.hp <= 0) {
      finish(MODE_LOST, 'Your wounds run out. The isle keeps its shards.', 'hp');
      announce('R or click to try a new isle.', 4);
      return;
    }

    run.mineCooldown = Math.max(0, run.mineCooldown - dt);
    run.buildCooldown = Math.max(0, run.buildCooldown - dt);

    const hit = game.player.raycast(game.yaw, game.pitch);
    game.target = hit;
    // A swing first tries the wraith in reach; only a miss falls through to the block ray.
    if (controls.left && run.mineCooldown <= 0) {
      if (wraiths.strike(game.player, game.yaw, game.pitch)) {
        run.mineCooldown = 0.3;
      } else {
        mine(hit);
        run.mineCooldown = 0.2;
      }
    }
    if (controls.right && run.buildCooldown <= 0) {
      build(hit);
      run.buildCooldown = 0.16;
    }

    if (controls.slot >= 0 && controls.slot < HOTBAR.length) run.slot = controls.slot;

    run.wave = (run.wave ?? CRUMBLE_EVERY) - dt;
    if (run.wave <= 0) erode();
  }

  function poseLookingFrom(eye, focus) {
    const dx = focus[0] - eye[0];
    const dy = focus[1] - eye[1];
    const dz = focus[2] - eye[2];
    return {
      eye,
      yaw: Math.atan2(dx, dz),
      pitch: Math.atan2(dy, Math.hypot(dx, dz)),
    };
  }

  function view() {
    if (run.mode === MODE_PLAY || run.mode === MODE_PAUSED) {
      // The eye stays on the walker, with only a brief jolt when a wraith shatters. Shed waves
      // still never push the camera around.
      const eye = game.player.eye();
      if (run.shake > 0) {
        const amp = (run.shake / SHAKE_TIME) * 0.08;
        eye[0] += Math.sin(run.time * 91) * amp;
        eye[1] += Math.sin(run.time * 73 + 1.3) * amp;
        eye[2] += Math.cos(run.time * 83 + 0.7) * amp;
      }
      return { eye, yaw: game.yaw, pitch: game.pitch };
    }

    const angle =
      run.mode === MODE_TITLE
        ? game.orbit.angle + run.time * 0.035
        : game.orbit.angle + 0.25;
    const eye = [
      CENTER.x + Math.cos(angle) * game.orbit.radius,
      game.orbit.targetY + game.orbit.height,
      CENTER.z + Math.sin(angle) * game.orbit.radius,
    ];
    return poseLookingFrom(eye, [CENTER.x, game.orbit.targetY, CENTER.z]);
  }

  /** A thin light column over every shard still waiting to be collected. */
  function shardBeams() {
    const beams = [];
    const shards = game.world?.shards ?? [];
    for (let i = 0; i < shards.length; i += 1) {
      const shard = shards[i];
      if (game.collected.has(cellKey(shard.x, shard.y, shard.z))) continue;
      const alpha = 0.07 + Math.sin(run.time * 1.8 + i) * 0.018;
      beams.push({ x: shard.x + 0.5, y: shard.y + 0.6, z: shard.z + 0.5, alpha });
    }
    return beams;
  }

  /** The warnings still cracking a live block, as the flat positions and progress the mesher marks. */
  function warningMarkers() {
    const markers = [];
    for (const warning of run.warnings) {
      if (game.world.get(warning.x, warning.y, warning.z) !== warning.id) continue;
      markers.push({
        x: warning.x,
        y: warning.y,
        z: warning.z,
        progress: 1 - warning.time / warning.total,
      });
    }
    return markers;
  }

  /** Everything one frame of the world needs: where to look, and the loose pieces to paint. */
  function scene() {
    const posture = view();
    const isPlaying = run.mode === MODE_PLAY;
    return {
      ...posture,
      selection: isPlaying && game.target ? game.target : null,
      debris: game.debris,
      dust: game.dust,
      wraiths: wraiths.parts(run.time),
      beams: shardBeams(),
      warnings: warningMarkers(),
      time: run.time,
      clock: run.clock,
    };
  }

  // Lifecycle wiring: reset prepares a run without entering it, start enters play, finish ends it.
  game.reset = reset;
  game.start = start;
  game.finish = finish;

  game.update = update;
  game.scene = scene;
  game.view = view;
  game.nearestShard = nearestShard;
  game.craft = craft;

  reset(seed);
  return game;
}
