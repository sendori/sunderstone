// Player health and stamina: the two survival meters. HP is lost to falls and collapsing rim blocks,
// recovers slowly when safe; stamina powers the sprint and must recharge before it can be used again.

export const HP_MAX = 100;
export const STAMINA_MAX = 100;
export const STAMINA_DRAIN = 26;      // per second while sprinting
export const STAMINA_RECOVER = 11;    // per second while not sprinting
export const STAMINA_THRESHOLD = 0.3; // fraction needed to sprint again after exhaustion
export const HP_REGEN_IDLE = 1.6;     // HP per second when safe and still
export const HP_REGEN_MOVE = 0.5;     // HP per second when safe but moving
export const REGEN_DELAY = 4.0;        // seconds after damage before regen begins
export const LOW_HP = 0.25;           // fraction considered critical
export const DAMAGE_VIGNETTE = 0.9;   // seconds the red edge flash lasts after a hit

export function createHealth() {
  return {
    hp: HP_MAX,
    stamina: STAMINA_MAX,
    maxHp: HP_MAX,
    maxStamina: STAMINA_MAX,
    exhausted: false,
    canSprint: true,
    regenDelay: 0,
    damageFlash: 0,
    inDanger: 0,
    heartbeat: 0,
    lastHp: HP_MAX,
  };
}

/** Apply damage to the player; returns the amount actually taken. */
export function applyDamage(health, amount) {
  if (amount <= 0) return 0;
  const before = health.hp;
  health.hp = Math.max(0, health.hp - amount);
  health.regenDelay = REGEN_DELAY;
  health.damageFlash = Math.min(1.6, health.damageFlash + DAMAGE_VIGNETTE);
  health.inDanger = Math.max(health.inDanger, 1.2);
  health.lastHp = before;
  return before - health.hp;
}

/** Per-frame update for both meters. Returns { becameExhausted, recoveredExhaustion }. */
export function tickHealth(health, dt, opts) {
  const moving = !!opts?.moving;
  const sprinting = !!opts?.sprinting;
  const inDanger = !!opts?.inDanger || health.inDanger > 0;

  let becameExhausted = false;
  let recoveredExhaustion = false;

  // Stamina: drain while sprinting, recover otherwise.
  if (sprinting && moving) {
    health.stamina = Math.max(0, health.stamina - STAMINA_DRAIN * dt);
    if (health.stamina <= 0) {
      health.stamina = 0;
      if (!health.exhausted) {
        health.exhausted = true;
        becameExhausted = true;
      }
    }
  } else {
    health.stamina = Math.min(health.maxStamina, health.stamina + STAMINA_RECOVER * dt);
    if (health.exhausted && health.stamina >= health.maxStamina * STAMINA_THRESHOLD) {
      health.exhausted = false;
      recoveredExhaustion = true;
    }
  }

  // Sprinting is allowed on any stamina at all; draining it to zero is what trips exhaustion.
  health.canSprint = !health.exhausted && health.stamina > 0;

  // HP regen when safe.
  health.regenDelay = Math.max(0, health.regenDelay - dt);
  health.damageFlash = Math.max(0, health.damageFlash - dt);
  health.inDanger = Math.max(0, health.inDanger - dt);
  if (!inDanger && health.regenDelay <= 0 && health.hp < health.maxHp) {
    const rate = moving ? HP_REGEN_MOVE : HP_REGEN_IDLE;
    health.hp = Math.min(health.maxHp, health.hp + rate * dt);
  }

  // Heartbeat timer for low HP.
  if (health.hp / health.maxHp < LOW_HP) {
    health.heartbeat += dt;
  } else {
    health.heartbeat = 0;
  }

  health.lastHp = health.hp;
  return { becameExhausted, recoveredExhaustion };
}

export function isLowHp(health) {
  return health.hp / health.maxHp < LOW_HP;
}

export function isExhausted(health) {
  return health.exhausted;
}