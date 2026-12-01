// The DOM overlay holds the survival vitals (HP and stamina bars), the shard count and pips, live score
// and best, the rim-tide meter, the block hotbar, the nearest-shard compass, toasts, and the title, pause
// and end cards. The WebGL canvas draws only the world; all text lives in this DOM overlay so it stays
// crisp at any window size. Bars are smoothed here rather than in CSS transitions, so a hit snaps the
// red fill down while a lagging trail drains away behind it.

import { BLOCKS, CRAFT_RECIPES, HOTBAR, SHARD_GOAL, STAGES } from './config.js';
import { MODE_LOST, MODE_PAUSED, MODE_PLAY, MODE_TITLE, MODE_WON } from './game.js';
import { LOW_HP } from './health.js';

const byId = (id) => document.getElementById(id);
// Must match DAMAGE_VIGNETTE in health.js: how long the red damage edge flash lives.
const DAMAGE_FLASH_SECONDS = 0.9;
// One stage change brightens and scales the stage readout for this long, then it settles.
const STAGE_BUMP_MS = 1000;

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function clamp01(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function createHud() {
  const hud = byId('hud');
  const screen = byId('screen');
  const titleCard = byId('titleCard');
  const pauseCard = byId('pauseCard');
  const endCard = byId('endCard');
  const shardCount = byId('shardCount');
  const scoreValue = byId('scoreValue');
  const shedValue = byId('shedValue');
  const bestValue = byId('bestValue');
  const bestTitle = byId('bestTitle');
  const tideFill = byId('tideFill');
  const damageVignette = byId('damageVignette');
  const lowHpVignette = byId('lowHpVignette');
  const wraithVignette = byId('wraithVignette');
  const stageReadout = byId('stageReadout');
  const stageNum = byId('stageNum');
  const stageName = byId('stageName');
  const toast = byId('toast');
  const compassArrow = byId('compassArrow');
  const compassText = byId('compassText');
  const targetName = byId('targetName');
  const endTitle = byId('endTitle');
  const endText = byId('endText');
  const endStats = byId('endStats');
  const hotbar = byId('hotbar');
  const pips = byId('pips');
  const inventory = byId('inventory');
  const invSlots = byId('invSlots');
  const craftList = byId('craftList');
  const vitals = byId('vitals');
  const hpVital = byId('hpVital');
  const hpFill = byId('hpFill');
  const hpTrail = byId('hpTrail');
  const hpNum = byId('hpNum');
  const staminaVital = byId('staminaVital');
  const staminaFill = byId('staminaFill');
  const staminaTrail = byId('staminaTrail');
  const staminaNum = byId('staminaNum');
  const exhaustTag = byId('exhaustTag');

  const pipEls = [];
  for (let i = 0; i < SHARD_GOAL; i += 1) {
    const pip = document.createElement('i');
    pips.appendChild(pip);
    pipEls.push(pip);
  }

  const slotEls = HOTBAR.map((id, index) => {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.style.setProperty('--block', BLOCKS[id].color);
    slot.innerHTML = `<span class="key">${index + 1}</span><span class="swatch"></span><span class="count">0</span><span class="name">${BLOCKS[id].name}</span>`;
    hotbar.appendChild(slot);
    return { root: slot, count: slot.querySelector('.count') };
  });

  // The pack shows every placeable block with its stock and both recipes; clicking a slot or recipe acts on the run.
  let current = null;
  const invSlotEls = HOTBAR.map((id, index) => {
    const slot = document.createElement('div');
    slot.className = 'inv-slot';
    slot.style.setProperty('--block', BLOCKS[id].color);
    slot.innerHTML = `<span class="key">${index + 1}</span><span class="count">0</span><span class="swatch"></span><span class="name">${BLOCKS[id].name}</span>`;
    slot.addEventListener('click', () => {
      if (current) current.run.slot = index;
    });
    invSlots.appendChild(slot);
    return { root: slot, count: slot.querySelector('.count') };
  });

  const part = (id, count) =>
    `<span class="part"><span class="swatch" style="--block:${BLOCKS[id].color}"></span><span class="qty">${count}</span><span class="rname">${BLOCKS[id].name}</span></span>`;
  const craftEls = CRAFT_RECIPES.map((recipe, index) => {
    const row = document.createElement('div');
    row.className = 'recipe';
    row.innerHTML = `${part(recipe.from, recipe.fromCount)}<span class="arrow">→</span>${part(recipe.to, recipe.toCount)}`;
    row.addEventListener('click', () => {
      if (!row.classList.contains('disabled')) current?.craft(index);
    });
    craftList.appendChild(row);
    return row;
  });

  // Smoothed bar values. `shown` chases the true fraction fast; `trail` lags behind it so damage
  // leaves a pale gap that drains away, and heals refill the trail instantly instead of leaving one.
  const bars = {
    hp: { shown: 1, trail: 1 },
    stamina: { shown: 1, trail: 1 },
  };
  let lastNow = performance.now();
  let previousMode = MODE_TITLE;
  // The stage serial last painted, and when its one-shot bump should end. `null` on the first frame
  // so a staged screenshot never animates just for opening.
  let lastStageSerial = null;
  let stageBumpUntil = 0;

  function setHidden(element, hidden) {
    if (hidden) element.setAttribute('hidden', '');
    else element.removeAttribute('hidden');
  }

  function approach(value, target, rate, dt) {
    const step = Math.min(1, dt * rate);
    return value + (target - value) * step;
  }

  /** Drive one bar: fill tracks the live fraction, trail drains toward it and never sits below it. */
  function updateBar(bar, element, fill, trail, fraction, dt) {
    bar.shown = approach(bar.shown, fraction, fraction < bar.shown ? 22 : 9, dt);
    bar.trail = approach(bar.trail, bar.shown, 3.2, dt);
    if (bar.trail < bar.shown) bar.trail = bar.shown;
    fill.style.width = `${(clamp01(bar.shown) * 100).toFixed(2)}%`;
    trail.style.width = `${(clamp01(bar.trail) * 100).toFixed(2)}%`;
    element.classList.toggle('critical', fraction <= 0.25);
  }

  function update(game) {
    current = game;
    const { run } = game;
    const mode = run.mode;
    const playing = mode === MODE_PLAY || mode === MODE_PAUSED;
    setHidden(hud, !playing);
    setHidden(vitals, !playing);
    setHidden(inventory, !run.inventory);
    setHidden(titleCard, mode !== MODE_TITLE);
    setHidden(pauseCard, mode !== MODE_PAUSED);
    setHidden(endCard, mode !== MODE_WON && mode !== MODE_LOST);
    screen.classList.toggle('clear', mode === MODE_PLAY);

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;

    // ---- Survival vitals ----
    const health = run.health;
    if (health) {
      const hpFraction = clamp01(health.hp / health.maxHp);
      const staminaFraction = clamp01(health.stamina / health.maxStamina);

      // A fresh run snaps both bars instead of sweeping up from the run that ended, and never
      // replays the stage bump left over from the run before it.
      if (mode === MODE_PLAY && previousMode !== MODE_PLAY) {
        bars.hp.shown = hpFraction;
        bars.stamina.shown = staminaFraction;
        lastStageSerial = run.stageSerial;
        stageBumpUntil = 0;
      }
      previousMode = mode;

      updateBar(bars.hp, hpVital, hpFill, hpTrail, hpFraction, dt);
      updateBar(bars.stamina, staminaVital, staminaFill, staminaTrail, staminaFraction, dt);
      hpNum.textContent = String(Math.ceil(health.hp));
      staminaNum.textContent = String(Math.round(health.stamina));
      hpVital.classList.toggle('hurt', health.damageFlash > 0.55);
      staminaVital.classList.toggle('spent', health.exhausted);
      hpNum.classList.toggle('low', hpFraction < LOW_HP);
      staminaVital.classList.toggle('running', health.canSprint && health.stamina < health.maxStamina - 0.5);
      exhaustTag.classList.toggle('show', health.exhausted);

      // Damage vignette: a red edge that flashes on a hit, plus a slow pulse while HP is critical.
      damageVignette.style.opacity = String(
        Math.min(1, health.damageFlash / DAMAGE_FLASH_SECONDS) * 0.85,
      );
      const critical = hpFraction < LOW_HP;
      lowHpVignette.style.opacity = critical
        ? String(0.62 + (1 - hpFraction / LOW_HP) * 0.26 + Math.sin(run.time * 3.4) * 0.08)
        : '0';

      // A wraith winding up nearby pulses a thin white edge: danger read on screen, kept well
      // apart from the red vignette so the two never blur together.
      const alert = mode === MODE_PLAY ? (game.wraiths?.alert ?? 0) : 0;
      wraithVignette.style.opacity =
        alert > 0 ? String(Math.min(1, alert) * (0.55 + 0.45 * Math.sin(run.time * 24))) : '0';
    }

    const liveScore = run.shards * 120 + run.placed * 5 + run.mined * 2;
    shardCount.innerHTML = `${run.shards}<span>/${SHARD_GOAL}</span>`;
    pipEls.forEach((pip, i) => pip.classList.toggle('on', i < run.shards));
    scoreValue.textContent = String(mode === MODE_WON || mode === MODE_LOST ? run.score : liveScore).padStart(4, '0');
    shedValue.textContent = String(run.shed);
    bestValue.textContent = String(Math.max(run.best, liveScore)).padStart(4, '0');
    bestTitle.textContent = run.best > 0 ? `BEST ${String(run.best).padStart(4, '0')}` : 'FIRST DESCENT';

    // The Deepening: the stage is always named on screen, and each new one gets one short bump.
    // The readout sits outside the HUD layer so it also shows over the title and end cards.
    stageNum.textContent = `STAGE ${run.stage + 1}/${STAGES.length}`;
    stageName.textContent = `— ${run.stageName}`;
    if (lastStageSerial === null) {
      lastStageSerial = run.stageSerial;
    } else if (lastStageSerial !== run.stageSerial) {
      lastStageSerial = run.stageSerial;
      stageBumpUntil = now + STAGE_BUMP_MS;
    }
    stageReadout.classList.toggle('bump', now < stageBumpUntil);

    tideFill.style.width = `${Math.round(run.tide * 100)}%`;
    tideFill.classList.toggle('hot', run.tide > 0.55);

    slotEls.forEach((slot, i) => {
      const id = HOTBAR[i];
      slot.count.textContent = String(run.stock[id] ?? 0);
      slot.root.classList.toggle('active', run.slot === i);
      slot.root.classList.toggle('empty', !(run.stock[id] > 0));
    });
    invSlotEls.forEach((slot, i) => {
      slot.root.classList.toggle('active', run.slot === i);
      slot.count.textContent = String(run.stock[HOTBAR[i]] ?? 0);
    });
    craftEls.forEach((row, i) => {
      const recipe = CRAFT_RECIPES[i];
      row.classList.toggle('disabled', (run.stock[recipe.from] ?? 0) < recipe.fromCount);
    });

    const nearest = game.nearestShard?.();
    if (nearest) {
      const delta = nearest.bearing - game.yaw;
      compassArrow.style.transform = `rotate(${delta}rad)`;
      compassText.textContent = `${Math.round(nearest.distance)} m`;
    } else {
      compassArrow.style.transform = 'rotate(0rad)';
      compassText.textContent = 'none';
    }

    if (game.target && playing) {
      targetName.textContent = BLOCKS[game.target.id].name;
      targetName.classList.add('show');
    } else {
      targetName.classList.remove('show');
    }

    if (run.toastTime > 0) {
      toast.textContent = run.toast;
      toast.style.opacity = String(Math.min(1, run.toastTime * 1.6));
    } else {
      toast.style.opacity = '0';
    }

    if (mode === MODE_WON || mode === MODE_LOST) {
      const byHp = run.endKind === 'hp';
      endTitle.textContent =
        mode === MODE_WON ? 'THE ISLE HOLDS' : byHp ? 'THE BODY GIVES OUT' : 'TAKEN BY THE VOID';
      endText.textContent =
        mode === MODE_WON
          ? 'You carried every skyglass shard off the isle before the rim gave way.'
          : run.endText || 'The edge you built on was only a loan.';
      const vitalsLine = health ? `  ·  HP ${Math.ceil(health.hp)}` : '';
      endStats.textContent = `SHARDS ${run.shards}/${SHARD_GOAL}  ·  SCORE ${String(run.score).padStart(4, '0')}  ·  ${formatTime(run.time)}${vitalsLine}`;
      endCard.classList.toggle('won', mode === MODE_WON);
    }
  }

  return { update, formatTime };
}
