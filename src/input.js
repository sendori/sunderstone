// Keyboard, mouse and pointer-lock capture for the rest of the game. Move with WASD, jump with Space,
// sprint on Shift, choose a block with 1-4 or the wheel, open the pack with E; move the mouse to look,
// left-click to mine, right-click to build, Esc to pause, R to restart from an end screen.

/** Action bit flags: each event ORs in its bit, and takeActions() reads the set then clears it each frame. */
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESTART = 4;
export const ACTION_MUTE = 8;
export const ACTION_INVENTORY = 16;

export function createInput(canvas) {
  const held = new Set();
  const mouse = { left: false, right: false };
  let lookX = 0;
  let lookY = 0;
  let actions = 0;
  let slot = -1;
  let locked = false;

  const onKeyDown = (event) => {
    const code = event.code;
    if (code === 'Space' || code.startsWith('Arrow')) event.preventDefault();
    if (!event.repeat) {
      if (code === 'Space' || code === 'Enter') actions |= ACTION_CONFIRM;
      if (code === 'Escape' || code === 'KeyP') actions |= ACTION_PAUSE;
      if (code === 'KeyR') actions |= ACTION_RESTART;
      if (code === 'KeyM') actions |= ACTION_MUTE;
      if (code === 'KeyE') actions |= ACTION_INVENTORY;
      const digit = /^Digit([1-4])$/.exec(code);
      if (digit) slot = Number(digit[1]) - 1;
    }
    held.add(code);
  };
  const onKeyUp = (event) => held.delete(event.code);
  const onBlur = () => {
    held.clear();
    mouse.left = false;
    mouse.right = false;
  };
  const onPointerMove = (event) => {
    if (!locked) return;
    lookX += event.movementX;
    lookY += event.movementY;
  };
  const onPointerDown = (event) => {
    actions |= ACTION_CONFIRM;
    if (locked) {
      if (event.button === 0) mouse.left = true;
      if (event.button === 2) mouse.right = true;
    }
  };
  const onPointerUp = (event) => {
    if (event.button === 0) mouse.left = false;
    if (event.button === 2) mouse.right = false;
  };
  const onWheel = (event) => {
    if (!locked) return;
    event.preventDefault();
    slot = (slot + (event.deltaY > 0 ? 1 : -1) + 4) % 4;
  };
  const onLockChange = () => {
    locked = document.pointerLockElement === canvas;
    if (!locked) {
      mouse.left = false;
      mouse.right = false;
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  window.addEventListener('pointerup', onPointerUp);
  document.addEventListener('pointerlockchange', onLockChange);
  document.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  function lock() {
    if (locked) return;
    const request = canvas.requestPointerLock?.();
    if (request?.catch) request.catch(() => {});
  }

  function unlock() {
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }

  return {
    lock,
    unlock,
    isLocked: () => locked,
    look() {
      const dx = lookX;
      const dy = lookY;
      lookX = 0;
      lookY = 0;
      return { dx, dy };
    },
    move() {
      return {
        forward: (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0) - (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0),
        strafe: (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) - (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0),
      };
    },
    jump: () => held.has('Space'),
    sprint: () => held.has('ShiftLeft') || held.has('ShiftRight'),
    buttons: () => ({ left: mouse.left, right: mouse.right }),
    takeSlot() {
      const taken = slot;
      slot = -1;
      return taken;
    },
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
