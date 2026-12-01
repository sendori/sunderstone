// The walker: a box that falls through the voxel grid, stopped by solid cells on each axis, plus
// the eye ray the mouse aims with (a DDA walk through the grid) and the tests for reach and overlap.

import { PLAYER } from './config.js';

/** Unit vector the eye looks along: yaw spins it about the vertical axis, pitch tilts it up or down. */
export function lookDir(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp];
}

export function createPlayer(world) {
  // knockX/knockZ carry an outside shove (a wraith lunge) on top of the walk wish, decaying fast.
  const body = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    knockX: 0,
    knockZ: 0,
    onGround: false,
    bob: 0,
    pendingFallDamage: 0,
  };

  const half = PLAYER.radius;
  const height = PLAYER.height;

  function collides(x, y, z) {
    const x0 = Math.floor(x - half);
    const x1 = Math.floor(x + half - 1e-5);
    const z0 = Math.floor(z - half);
    const z1 = Math.floor(z + half - 1e-5);
    const y0 = Math.floor(y);
    const y1 = Math.floor(y + height - 1e-5);
    for (let cy = y0; cy <= y1; cy += 1) {
      for (let cz = z0; cz <= z1; cz += 1) {
        for (let cx = x0; cx <= x1; cx += 1) {
          if (world.solid(cx, cy, cz)) return true;
        }
      }
    }
    return false;
  }

  function spawn(x, z) {
    const top = world.topSolid(x, z);
    body.x = x + 0.5;
    body.z = z + 0.5;
    body.y = (top < 0 ? 20 : top + 1) + 0.02;
    body.pendingFallDamage = 0;
    body.vx = 0;
    body.vy = 0;
    body.vz = 0;
    body.knockX = 0;
    body.knockZ = 0;
    body.onGround = false;
    body.bob = 0;
  }

  function teleport(x, y, z) {
    body.x = x;
    body.y = y;
    body.z = z;
    body.vx = 0;
    body.vy = 0;
    body.vz = 0;
    body.knockX = 0;
    body.knockZ = 0;
    body.onGround = false;
    body.pendingFallDamage = 0;
  }

  /**
   * Take one physics step. `move` holds forward/strafe in -1..1, while `jump` and `sprint` are held-key
   * flags; `yaw` rotates the wish direction so pressing W walks wherever the player is looking.
   */
  function update(dt, move, jump, sprint, yaw) {
    const speed = sprint ? PLAYER.sprint : PLAYER.walk;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    let wx = sin * move.forward - cos * move.strafe;
    let wz = cos * move.forward + sin * move.strafe;
    const length = Math.hypot(wx, wz);
    if (length > 1) {
      wx /= length;
      wz /= length;
    }
    // An outside shove rides on top of the walk wish and fades within about half a second.
    const decay = Math.max(0, 1 - dt * 6);
    body.knockX *= decay;
    body.knockZ *= decay;
    body.vx = wx * speed + body.knockX;
    body.vz = wz * speed + body.knockZ;
    // Sprint is gated by stamina outside; here we just honour the flag we are given.

    if (jump && body.onGround) {
      body.vy = PLAYER.jump;
      body.onGround = false;
    }
    body.vy = Math.max(body.vy - PLAYER.gravity * dt, -34);

    const steps = Math.max(1, Math.ceil((Math.max(Math.abs(body.vx), Math.abs(body.vy), Math.abs(body.vz)) * dt) / 0.18));
    const dx = (body.vx * dt) / steps;
    const dy = (body.vy * dt) / steps;
    const dz = (body.vz * dt) / steps;
    body.onGround = false;
    for (let i = 0; i < steps; i += 1) {
      if (!collides(body.x + dx, body.y, body.z)) body.x += dx;
      else body.vx = 0;
      if (!collides(body.x, body.y, body.z + dz)) body.z += dz;
      else body.vz = 0;
      if (!collides(body.x, body.y + dy, body.z)) body.y += dy;
      else {
        if (dy < 0) {
          body.onGround = true;
          const impact = Math.abs(body.vy);
          const threshold = PLAYER.fallDamageSpeed ?? 13;
          if (impact > threshold) {
            body.pendingFallDamage += (impact - threshold) * (PLAYER.fallDamageScale ?? 3.5);
          }
        }
        body.vy = 0;
      }
    }
    // A placed block can trap the body: lift it clear step by step instead of leaving it embedded.
    if (collides(body.x, body.y, body.z)) {
      for (let i = 0; i < 6 && collides(body.x, body.y, body.z); i += 1) body.y += 0.2;
    }
    if (body.onGround && length > 0.01) body.bob += dt * (sprint ? 13 : 10);
    else body.bob += (0 - (body.bob % (Math.PI * 2))) * Math.min(1, dt * 6);
  }

  function eye() {
    return [body.x, body.y + PLAYER.eye + Math.sin(body.bob) * 0.022, body.z];
  }

  function center() {
    return [body.x, body.y + height * 0.5, body.z];
  }

  /** True when the body's midpoint lies within reach of the block at (cx, cy, cz). */
  function reaches(cx, cy, cz) {
    const [mx, my, mz] = center();
    return Math.hypot(cx + 0.5 - mx, cy + 0.5 - my, cz + 0.5 - mz) <= PLAYER.reach;
  }

  function overlaps(cx, cy, cz) {
    return (
      cx + 1 > body.x - half &&
      cx < body.x + half &&
      cy + 1 > body.y &&
      cy < body.y + height &&
      cz + 1 > body.z - half &&
      cz < body.z + half
    );
  }

  /** Step through the grid from the eye along the look ray, returning the first solid block and its face. */
  function raycast(yaw, pitch, maxDistance = PLAYER.reach) {
    const origin = eye();
    const dir = lookDir(yaw, pitch);
    let x = Math.floor(origin[0]);
    let y = Math.floor(origin[1]);
    let z = Math.floor(origin[2]);
    const stepX = dir[0] > 0 ? 1 : -1;
    const stepY = dir[1] > 0 ? 1 : -1;
    const stepZ = dir[2] > 0 ? 1 : -1;
    const inv = (v) => (Math.abs(v) < 1e-8 ? 1e8 : 1 / Math.abs(v));
    let tMaxX = ((stepX > 0 ? x + 1 - origin[0] : origin[0] - x) || 1e-6) * inv(dir[0]);
    let tMaxY = ((stepY > 0 ? y + 1 - origin[1] : origin[1] - y) || 1e-6) * inv(dir[1]);
    let tMaxZ = ((stepZ > 0 ? z + 1 - origin[2] : origin[2] - z) || 1e-6) * inv(dir[2]);
    const tDeltaX = inv(dir[0]);
    const tDeltaY = inv(dir[1]);
    const tDeltaZ = inv(dir[2]);
    let normal = [0, 0, 0];
    let travelled = 0;
    for (let i = 0; i < 64 && travelled <= maxDistance; i += 1) {
      if (world.solid(x, y, z)) {
        return { x, y, z, nx: normal[0], ny: normal[1], nz: normal[2], id: world.get(x, y, z) };
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX;
        travelled = tMaxX;
        tMaxX += tDeltaX;
        normal = [-stepX, 0, 0];
      } else if (tMaxY < tMaxZ) {
        y += stepY;
        travelled = tMaxY;
        tMaxY += tDeltaY;
        normal = [0, -stepY, 0];
      } else {
        z += stepZ;
        travelled = tMaxZ;
        tMaxZ += tDeltaZ;
        normal = [0, 0, -stepZ];
      }
    }
    return null;
  }

  return { body, spawn, teleport, update, eye, center, collides, reaches, overlaps, raycast };
}
