// Entry point and frame loop: one renderer, one isle, fixed 1/60 s steps, and the pointer-lock plumbing
// that binds mouse to walker. ?seed=N chooses the world; ?shot=isle|crumble|title|fall freezes a staged
// frame and, once a few paints have run, raises window.__shotReady for a capture tool.

import { STEP } from './config.js';
import { createGame, MODE_LOST, MODE_PAUSED, MODE_PLAY, MODE_TITLE, MODE_WON } from './game.js';
import { createInput, ACTION_CONFIRM, ACTION_INVENTORY, ACTION_MUTE, ACTION_PAUSE, ACTION_RESTART } from './input.js';
import { createRenderer } from './renderer.js';
import { createHud } from './hud.js';
import { createAudio } from './audio.js';
import { buildChunk } from './mesher.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const audio = createAudio();
const game = createGame(seed, audio);
const renderer = createRenderer(canvas);
const hud = createHud();
const input = createInput(canvas);

window.__sunderstone = { game, renderer, hud };

const LOOK_SENSITIVITY = 0.0022;
const MAX_FRAME = 0.25;
const idle = () => ({ move: { forward: 0, strafe: 0 }, jump: false, sprint: false, slot: -1, left: false, right: false });

function begin() {
  game.start();
  audio.unlock();
  input.lock();
}

function resume() {
  if (game.run.mode !== MODE_PAUSED) return;
  game.run.mode = MODE_PLAY;
  audio.unlock();
  input.lock();
}

function pause() {
  if (game.run.mode !== MODE_PLAY) return;
  game.run.mode = MODE_PAUSED;
  input.unlock();
}

/** Opening the pack halts the run and frees the cursor, which is what lets its slots be clicked. */
function openInventory() {
  if (game.run.mode !== MODE_PLAY || game.run.inventory) return;
  game.run.inventory = true;
  input.unlock();
}

function closeInventory() {
  if (!game.run.inventory) return;
  game.run.inventory = false;
  audio.unlock();
  input.lock();
}

window.addEventListener('pointerdown', () => {
  if (game.run.inventory) return;
  audio.unlock();
  const mode = game.run.mode;
  if (mode === MODE_TITLE || mode === MODE_WON || mode === MODE_LOST) begin();
  else if (mode === MODE_PAUSED) resume();
  else if (mode === MODE_PLAY && !input.isLocked()) input.lock();
});

document.addEventListener('pointerlockchange', () => {
  if (!input.isLocked() && game.run.mode === MODE_PLAY && !game.run.inventory) pause();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

function runShot(name) {
  stageShot(name, game);
  let painted = 0;
  function frame() {
    renderer.render(game.world, game.scene(), game.dirty, buildChunk);
    hud.update(game);
    painted += 1;
    if (painted >= 4) window.__shotReady = true;
    else requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function runGame() {
  let last = performance.now();
  let accumulator = 0;
  let wasPlaying = false;

  function handleActions() {
    const actions = input.takeActions();
    const mode = game.run.mode;
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      game.run.toast = muted ? 'Sound off' : 'Sound on';
      game.run.toastTime = 1.4;
    }
    if (game.run.inventory) {
      if (actions & (ACTION_INVENTORY | ACTION_PAUSE)) closeInventory();
      return;
    }
    if (actions & ACTION_INVENTORY) {
      if (mode === MODE_PLAY) openInventory();
      return;
    }
    if (actions & ACTION_RESTART && mode !== MODE_PLAY) {
      begin();
      return;
    }
    if (actions & ACTION_PAUSE) {
      if (mode === MODE_PLAY) pause();
      else if (mode === MODE_PAUSED) resume();
      return;
    }
    if ((actions & ACTION_CONFIRM) && (mode === MODE_TITLE || mode === MODE_WON || mode === MODE_LOST)) begin();
    else if ((actions & ACTION_CONFIRM) && mode === MODE_PAUSED) resume();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    // A backgrounded tab returns one enormous delta, so clamp it and the step loop cannot spin out.
    const frameDt = Math.min((now - last) / 1000, MAX_FRAME);
    accumulator += frameDt;
    last = now;

    handleActions();
    const look = input.look();
    if (game.run.mode === MODE_PLAY && input.isLocked() && !game.run.inventory) {
      game.yaw -= look.dx * LOOK_SENSITIVITY;
      game.pitch = Math.max(-1.45, Math.min(1.45, game.pitch - look.dy * LOOK_SENSITIVITY));
    }

    let slot = input.takeSlot();
    if (game.run.inventory) {
      // While the pack is open it only selects a block; the run stays frozen until the pack closes.
      accumulator = 0;
      wasPlaying = false;
      if (slot >= 0) game.run.slot = slot;
    } else if (game.run.mode === MODE_PLAY) {
      const buttons = input.buttons();
      const move = input.move();
      const jump = input.jump();
      const sprint = input.sprint();
      while (accumulator >= STEP) {
        game.update(STEP, { move, jump, sprint, slot, left: buttons.left, right: buttons.right });
        slot = -1;
        accumulator -= STEP;
        if (game.run.mode !== MODE_PLAY) break;
      }
      if (wasPlaying && game.run.mode !== MODE_PLAY) input.unlock();
      wasPlaying = game.run.mode === MODE_PLAY;
      const distance = Math.hypot(game.player.body.x - 56, game.player.body.z - 56);
      audio.setExposure(Math.max(0, Math.min(1, 1 - distance / 30)));
    } else {
      accumulator = 0;
      wasPlaying = false;
      game.update(frameDt, idle());
    }

    renderer.render(game.world, game.scene(), game.dirty, buildChunk);
    hud.update(game);
  }

  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
