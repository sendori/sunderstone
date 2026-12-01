// Graphics, written directly against WebGL 1: four small programs (textured blocks, flat colour,
// round dust and the sky panorama), a cache of chunk meshes and a set of overlay passes sharing two
// dynamic vertex buffers. No engine, no scene graph; every draw is queued by hand.

import { CHUNK, FOV, VIEW } from './config.js';
import { createAtlas } from './textures.js';
import { VERTEX_STRIDE } from './mesher.js';
import { skyAt } from './sky.js';

/* --------------------------------------------------------------- programs and matrices */

function compileStage(gl, kind, source) {
  const shader = gl.createShader(kind);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

/** Link a vertex/fragment pair and look up every uniform and attribute it exposes. */
function createProgram(gl, vertexText, fragmentText, uniformNames, attributeNames) {
  const program = gl.createProgram();
  gl.attachShader(program, compileStage(gl, gl.VERTEX_SHADER, vertexText));
  gl.attachShader(program, compileStage(gl, gl.FRAGMENT_SHADER, fragmentText));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`link: ${gl.getProgramInfoLog(program)}`);
  }

  const uniforms = {};
  uniformNames.forEach((name) => {
    uniforms[name] = gl.getUniformLocation(program, name);
  });

  const attributes = {};
  attributeNames.forEach((name) => {
    attributes[name] = gl.getAttribLocation(program, name);
  });

  return { program, uniforms, attributes };
}

/** An asymmetric perspective with the camera looking down -z. */
function projection(fieldOfView, aspect, near, far) {
  const focal = 1 / Math.tan(fieldOfView / 2);
  const out = new Float32Array(16);
  out[0] = focal / aspect;
  out[5] = focal;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

/** A right-handed look matrix from an eye point toward a focus, given a world up vector. */
function view(eye, focus, worldUp) {
  const backward = [eye[0] - focus[0], eye[1] - focus[1], eye[2] - focus[2]];
  let length = Math.hypot(backward[0], backward[1], backward[2]);
  backward[0] /= length;
  backward[1] /= length;
  backward[2] /= length;

  const right = [
    worldUp[1] * backward[2] - worldUp[2] * backward[1],
    worldUp[2] * backward[0] - worldUp[0] * backward[2],
    worldUp[0] * backward[1] - worldUp[1] * backward[0],
  ];
  length = Math.hypot(right[0], right[1], right[2]);
  right[0] /= length;
  right[1] /= length;
  right[2] /= length;

  const upward = [
    backward[1] * right[2] - backward[2] * right[1],
    backward[2] * right[0] - backward[0] * right[2],
    backward[0] * right[1] - backward[1] * right[0],
  ];

  const out = new Float32Array(16);
  out[0] = right[0];
  out[1] = upward[0];
  out[2] = backward[0];
  out[4] = right[1];
  out[5] = upward[1];
  out[6] = backward[1];
  out[8] = right[2];
  out[9] = upward[2];
  out[10] = backward[2];
  out[12] = -(right[0] * eye[0] + right[1] * eye[1] + right[2] * eye[2]);
  out[13] = -(upward[0] * eye[0] + upward[1] * eye[1] + upward[2] * eye[2]);
  out[14] = -(backward[0] * eye[0] + backward[1] * eye[1] + backward[2] * eye[2]);
  out[15] = 1;
  return out;
}

function compose(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col += 1) {
    const c = col * 4;
    for (let row = 0; row < 4; row += 1) {
      out[c + row] =
        a[row] * b[c] +
        a[4 + row] * b[c + 1] +
        a[8 + row] * b[c + 2] +
        a[12 + row] * b[c + 3];
    }
  }
  return out;
}

/**
 * The three camera axes for a yaw/pitch look, matching view(): "right" is cross(forward, world up),
 * which points toward -x at yaw 0. The sky shader takes the same axes, so the panorama belongs to
 * the world instead of the screen.
 */
function lookAxes(yaw, pitch) {
  const flat = Math.cos(pitch);
  const forward = [Math.sin(yaw) * flat, Math.sin(pitch), Math.cos(yaw) * flat];
  const right = [-Math.cos(yaw), 0, Math.sin(yaw)];
  const up = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ];
  return { forward, right, up };
}

/* --------------------------------------------------------------- GLSL */

const BLOCK_VERT = `
attribute vec3 aPos;
attribute vec2 aUV;
attribute float aShade;
attribute float aAO;
attribute float aGlow;
uniform mat4 uVP;
uniform vec3 uCam;
varying vec2 vUV;
varying float vShade;
varying float vAO;
varying float vGlow;
varying float vFog;
void main() {
  gl_Position = uVP * vec4(aPos, 1.0);
  vUV = aUV;
  vShade = aShade;
  vAO = aAO;
  vGlow = aGlow;
  vFog = smoothstep(78.0, 205.0, distance(aPos, uCam));
}`;

const BLOCK_FRAG = `
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uFogColor;
uniform float uLight;
varying vec2 vUV;
varying float vShade;
varying float vAO;
varying float vGlow;
varying float vFog;
void main() {
  vec4 texel = texture2D(uTex, vUV);
  vec3 lit = texel.rgb * vShade * vAO * uLight;
  vec3 glow = texel.rgb * (1.15 + 0.5 * texel.rgb);
  vec3 color = mix(lit, glow, vGlow);
  gl_FragColor = vec4(mix(color, uFogColor, vFog), 1.0);
}`;

const FLAT_VERT = `
attribute vec3 aPos;
attribute vec4 aColor;
uniform mat4 uVP;
uniform vec3 uCam;
varying vec4 vColor;
varying float vFog;
void main() {
  gl_Position = uVP * vec4(aPos, 1.0);
  vColor = aColor;
  vFog = smoothstep(80.0, 210.0, distance(aPos, uCam));
}`;

const FLAT_FRAG = `
precision mediump float;
uniform vec3 uFogColor;
varying vec4 vColor;
varying float vFog;
void main() {
  gl_FragColor = vec4(mix(vColor.rgb, uFogColor, vFog), vColor.a);
}`;

const POINT_VERT = `
attribute vec3 aPos;
attribute float aSize;
attribute vec4 aColor;
uniform mat4 uVP;
uniform vec3 uCam;
uniform float uScale;
varying vec4 vColor;
varying float vFog;
void main() {
  vec4 clip = uVP * vec4(aPos, 1.0);
  gl_Position = clip;
  float d = max(0.4, distance(aPos, uCam));
  gl_PointSize = clamp(aSize * uScale / d, 1.0, 54.0);
  vColor = aColor;
  vFog = smoothstep(80.0, 210.0, d);
}`;

const POINT_FRAG = `
precision mediump float;
uniform vec3 uFogColor;
varying vec4 vColor;
varying float vFog;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float a = vColor.a * (1.0 - r) * (1.0 - r);
  gl_FragColor = vec4(mix(vColor.rgb, uFogColor, vFog), a);
}`;

const SKY_VERT = `
attribute vec2 aUV;
varying vec2 vUV;
void main() {
  vUV = aUV;
  gl_Position = vec4(aUV * 2.0 - 1.0, 0.0, 1.0);
}`;

const SKY_FRAG = `
precision highp float;
varying vec2 vUV;
uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uAspect;
uniform float uTan;
uniform float uTime;
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uDay;
uniform float uNight;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
void main() {
  vec2 q = vUV * 2.0 - 1.0;
  vec3 dir = normalize(uForward + uRight * q.x * uAspect * uTan + uUp * q.y * uTan);
  float h = clamp(dir.y, -0.2, 1.0);
  vec3 color = mix(uHorizon, uMid, smoothstep(-0.02, 0.34, h));
  color = mix(color, uTop, smoothstep(0.3, 0.95, h));

  float sun = max(dot(dir, uSunDir), 0.0);
  color += uSunColor * pow(sun, 340.0) * 1.9;
  color += uSunColor * pow(sun, 9.0) * 0.22;
  color += uSunColor * pow(sun, 2.5) * 0.05;

  float band = smoothstep(0.02, 0.1, h) * (1.0 - smoothstep(0.16, 0.32, h));
  float cloud = sin(dir.x * 7.0 + uTime * 0.035) * 0.5 + sin(dir.z * 11.0 - uTime * 0.05) * 0.35;
  cloud += sin((dir.x + dir.z) * 19.0 + uTime * 0.02) * 0.15;
  color += uSunColor * band * max(0.0, cloud) * 0.055 * (0.25 + 0.75 * uDay);

  // The moon sits opposite the sun, so it only shows while the sun is below the horizon.
  float moon = max(dot(dir, -uSunDir), 0.0);
  color += vec3(0.82, 0.88, 1.0) * pow(moon, 1400.0) * 2.4 * uNight;
  color += vec3(0.5, 0.62, 0.9) * pow(moon, 12.0) * 0.09 * uNight;

  vec2 starCell = floor(dir.xz * 260.0 + dir.y * 90.0);
  float star = step(0.9975, hash(starCell)) * smoothstep(0.15, 0.55, h) * (1.0 - smoothstep(0.55, 0.9, h));
  color += vec3(star) * 0.9 * uNight;

  gl_FragColor = vec4(color, 1.0);
}`;

/* --------------------------------------------------------------- effect geometry */

// Unit-cube corners laid out as x-bit, y-bit, z-bit; edges and faces follow that numbering.
const CORNER_POINTS = [
  [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1],
  [0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1],
];
const EDGE_PAIRS = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];
// Each face's four corners in loop order; both triangles of the loop agree.
const FACE_LOOPS = [
  [0, 3, 7, 4], [1, 5, 6, 2], [4, 7, 6, 5],
  [0, 1, 2, 3], [3, 2, 6, 7], [0, 4, 5, 1],
];
const QUAD_INDICES = [0, 1, 2, 0, 2, 3];

// The six faces of a debris cube, each with its flat shading factor.
const DEBRIS_FACES = [
  { corners: [[1, -1, -1], [1, -1, 1], [1, 1, 1], [1, 1, -1]], lit: 0.72 },
  { corners: [[-1, -1, 1], [-1, -1, -1], [-1, 1, -1], [-1, 1, 1]], lit: 0.6 },
  { corners: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], lit: 1.0 },
  { corners: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], lit: 0.44 },
  { corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], lit: 0.84 },
  { corners: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], lit: 0.7 },
];

/* --------------------------------------------------------------- renderer */

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('WebGL is not available in this browser');
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;

  const blockProgram = createProgram(
    gl, BLOCK_VERT, BLOCK_FRAG,
    ['uVP', 'uCam', 'uTex', 'uFogColor', 'uLight'],
    ['aPos', 'aUV', 'aShade', 'aAO', 'aGlow'],
  );
  const flatProgram = createProgram(
    gl, FLAT_VERT, FLAT_FRAG,
    ['uVP', 'uCam', 'uFogColor'],
    ['aPos', 'aColor'],
  );
  const dustProgram = createProgram(
    gl, POINT_VERT, POINT_FRAG,
    ['uVP', 'uCam', 'uFogColor', 'uScale'],
    ['aPos', 'aSize', 'aColor'],
  );
  const skyProgram = createProgram(
    gl, SKY_VERT, SKY_FRAG,
    ['uForward', 'uRight', 'uUp', 'uAspect', 'uTan', 'uTime', 'uTop', 'uMid', 'uHorizon', 'uSunDir', 'uSunColor', 'uDay', 'uNight'],
    ['aUV'],
  );

  // One atlas texture, painted on a 2D canvas at boot and sampled with crisp pixels.
  const atlas = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, atlas);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, createAtlas(20261128));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const skyQuad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, skyQuad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);

  const flatBuffer = gl.createBuffer();
  const dustBuffer = gl.createBuffer();

  // Chunk buffers by "<cx>,<cz>"; queued holds keys waiting for one of the per-frame upload slots.
  const chunkBuffers = new Map();
  let queued = [];
  let cachedWorld = null;

  function storeChunk(key, vertexData) {
    const current = chunkBuffers.get(key);
    if (vertexData.length === 0) {
      if (current) {
        gl.deleteBuffer(current.buffer);
        chunkBuffers.delete(key);
      }
      return;
    }

    let entry = current;
    if (!entry) {
      entry = { buffer: gl.createBuffer(), vertexCount: 0 };
      chunkBuffers.set(key, entry);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertexData, gl.STATIC_DRAW);
    entry.vertexCount = vertexData.length / VERTEX_STRIDE;
  }

  /** Full mesh build on a new world, then at most a few dirty-chunk uploads each frame. */
  function refreshChunks(world, dirty, buildChunkMesh) {
    const columns = Math.ceil(world.W / CHUNK);
    const rows = Math.ceil(world.D / CHUNK);

    if (cachedWorld !== world) {
      chunkBuffers.forEach((entry) => gl.deleteBuffer(entry.buffer));
      chunkBuffers.clear();
      queued = [];
      cachedWorld = world;
    }

    if (chunkBuffers.size === 0) {
      for (let cz = 0; cz < rows; cz += 1) {
        for (let cx = 0; cx < columns; cx += 1) {
          storeChunk(`${cx},${cz}`, buildChunkMesh(world, cx, cz));
        }
      }
      queued = [];
      return;
    }

    if (!dirty || dirty.size === 0) return;

    const merged = new Set(queued);
    dirty.forEach((key) => merged.add(key));
    queued = [...merged];
    dirty.clear();

    for (let slots = 4; slots > 0 && queued.length > 0; slots -= 1) {
      const key = queued.shift();
      const [cx, cz] = key.split(',').map(Number);
      // A block shed at the world's outer edge dirties the chunk past the last one; meshing that
      // chunk would read past the voxel array and crash the frame, so it is simply skipped.
      if (cx < 0 || cz < 0 || cx >= columns || cz >= rows) continue;
      storeChunk(key, buildChunkMesh(world, cx, cz));
    }
  }

  function drawSky(scene, sky) {
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(skyProgram.program);

    const axes = lookAxes(scene.yaw, scene.pitch);
    const u = skyProgram.uniforms;
    gl.uniform3fv(u.uForward, axes.forward);
    gl.uniform3fv(u.uRight, axes.right);
    gl.uniform3fv(u.uUp, axes.up);
    gl.uniform1f(u.uAspect, VIEW.width / VIEW.height);
    gl.uniform1f(u.uTan, Math.tan(FOV / 2));
    gl.uniform1f(u.uTime, scene.time);
    gl.uniform3fv(u.uTop, sky.top);
    gl.uniform3fv(u.uMid, sky.mid);
    gl.uniform3fv(u.uHorizon, sky.horizon);
    gl.uniform3fv(u.uSunDir, sky.dir);
    gl.uniform3fv(u.uSunColor, sky.sun);
    gl.uniform1f(u.uDay, sky.dayness);
    gl.uniform1f(u.uNight, sky.night);

    gl.bindBuffer(gl.ARRAY_BUFFER, skyQuad);
    gl.enableVertexAttribArray(skyProgram.attributes.aUV);
    gl.vertexAttribPointer(skyProgram.attributes.aUV, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  function drawTerrain(vp, eye, sky) {
    gl.useProgram(blockProgram.program);
    const u = blockProgram.uniforms;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uCam, eye);
    gl.uniform3fv(u.uFogColor, sky.fog);
    gl.uniform1f(u.uLight, sky.light);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.uniform1i(u.uTex, 0);

    const stride = VERTEX_STRIDE * 4;
    const { aPos, aUV, aShade, aAO, aGlow } = blockProgram.attributes;
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aUV);
    gl.enableVertexAttribArray(aShade);
    gl.enableVertexAttribArray(aAO);
    gl.enableVertexAttribArray(aGlow);

    chunkBuffers.forEach((entry) => {
      if (entry.vertexCount === 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
      gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, stride, 12);
      gl.vertexAttribPointer(aShade, 1, gl.FLOAT, false, stride, 20);
      gl.vertexAttribPointer(aAO, 1, gl.FLOAT, false, stride, 24);
      gl.vertexAttribPointer(aGlow, 1, gl.FLOAT, false, stride, 28);
      gl.drawArrays(gl.TRIANGLES, 0, entry.vertexCount);
    });
  }

  /** Move one of a block's corners out by `margin`, giving overlays a hair of clearance. */
  function pushedCorner(block, cornerIndex, margin) {
    const point = CORNER_POINTS[cornerIndex];
    return [
      block.x + point[0] * (1 + margin) - margin,
      block.y + point[1] * (1 + margin) - margin,
      block.z + point[2] * (1 + margin) - margin,
    ];
  }

  /** Append one warned block: a faint dark volume and an orange wireframe that pulses. */
  function appendWarning(body, lines, block, progress, time) {
    const urgency = Math.max(0, Math.min(1, progress));
    const corners = CORNER_POINTS.map((_, corner) => pushedCorner(block, corner, 0.012));

    for (const face of FACE_LOOPS) {
      for (const corner of QUAD_INDICES) {
        const point = corners[face[corner]];
        body.push(point[0], point[1], point[2], 0.02, 0.015, 0.025, 0.36 * urgency);
      }
    }

    const pulse = 0.75 + 0.25 * Math.sin(time * 7 + block.x * 1.7 + block.z * 0.9);
    const alpha = (0.22 + 0.62 * urgency) * pulse;
    for (const [from, to] of EDGE_PAIRS) {
      for (const point of [corners[from], corners[to]]) {
        lines.push(point[0], point[1], point[2], 1.0, 0.55, 0.2, alpha);
      }
    }
  }

  const warningBodies = [];
  const warningLines = [];

  function bindFlat(vp, eye, sky) {
    gl.useProgram(flatProgram.program);
    const u = flatProgram.uniforms;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uCam, eye);
    gl.uniform3fv(u.uFogColor, sky.fog);
    gl.bindBuffer(gl.ARRAY_BUFFER, flatBuffer);
    gl.enableVertexAttribArray(flatProgram.attributes.aPos);
    gl.enableVertexAttribArray(flatProgram.attributes.aColor);
  }

  /** Seven floats per vertex: position then rgba colour. */
  function uploadFlat(vertices) {
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(flatProgram.attributes.aPos, 3, gl.FLOAT, false, 7 * 4, 0);
    gl.vertexAttribPointer(flatProgram.attributes.aColor, 4, gl.FLOAT, false, 7 * 4, 12);
  }

  function drawWarnings(vp, eye, warnings, sky, time) {
    if (!warnings || warnings.length === 0) return;
    warningBodies.length = 0;
    warningLines.length = 0;
    for (const block of warnings) appendWarning(warningBodies, warningLines, block, block.progress, time);

    bindFlat(vp, eye, sky);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);

    uploadFlat(warningBodies);
    gl.drawArrays(gl.TRIANGLES, 0, warningBodies.length / 7);

    uploadFlat(warningLines);
    gl.drawArrays(gl.LINES, 0, warningLines.length / 7);

    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  const debrisVertices = [];

  /** Append a debris cube, spun about y by `rot` and tilted about x by 0.7 * rot. */
  function appendDebrisCube(out, cube) {
    const [r, g, b, a] = cube.color;
    const half = cube.size / 2;
    const yaw = Math.cos(cube.rot);
    const yawSin = Math.sin(cube.rot);
    const tilt = cube.rot * 0.7;
    const tiltCos = Math.cos(tilt);
    const tiltSin = Math.sin(tilt);

    const rotate = ([x, y, z]) => {
      const tiltedY = y * tiltCos - z * tiltSin;
      const tiltedZ = y * tiltSin + z * tiltCos;
      const spunX = x * yaw - tiltedZ * yawSin;
      const spunZ = x * yawSin + tiltedZ * yaw;
      return [cube.x + spunX, cube.y + tiltedY, cube.z + spunZ];
    };

    for (const face of DEBRIS_FACES) {
      const shade = face.lit;
      for (const corner of QUAD_INDICES) {
        const unit = face.corners[corner];
        const point = rotate([unit[0] * half, unit[1] * half, unit[2] * half]);
        out.push(point[0], point[1], point[2], r * shade, g * shade, b * shade, a);
      }
    }
  }

  function drawDebris(vp, eye, debris, sky) {
    if (!debris || debris.length === 0) return;
    debrisVertices.length = 0;
    for (const cube of debris) appendDebrisCube(debrisVertices, cube);

    bindFlat(vp, eye, sky);
    uploadFlat(debrisVertices);
    gl.drawArrays(gl.TRIANGLES, 0, debrisVertices.length / 7);
  }

  const wraithVertices = [];

  /**
   * Wraith cubes: the same spinning-cube path as debris, drawn with blending so the spirits read as
   * translucent. Their colour already carries the birth tint, windup flare and hit flash.
   */
  function drawWraiths(vp, eye, wraiths, sky) {
    if (!wraiths || wraiths.length === 0) return;
    wraithVertices.length = 0;
    for (const cube of wraiths) appendDebrisCube(wraithVertices, cube);

    bindFlat(vp, eye, sky);
    uploadFlat(wraithVertices);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, wraithVertices.length / 7);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  const dustVertices = [];

  function drawDust(vp, eye, dust, sky) {
    if (!dust || dust.length === 0) return;
    dustVertices.length = 0;
    for (const mote of dust) {
      dustVertices.push(mote.x, mote.y, mote.z, mote.size, mote.color[0], mote.color[1], mote.color[2], mote.alpha);
    }

    gl.useProgram(dustProgram.program);
    const u = dustProgram.uniforms;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uCam, eye);
    gl.uniform3fv(u.uFogColor, sky.fog);
    gl.uniform1f(u.uScale, VIEW.height * 0.9);
    gl.bindBuffer(gl.ARRAY_BUFFER, dustBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(dustVertices), gl.DYNAMIC_DRAW);

    const { aPos, aSize, aColor } = dustProgram.attributes;
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aSize);
    gl.enableVertexAttribArray(aColor);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 8 * 4, 0);
    gl.vertexAttribPointer(aSize, 1, gl.FLOAT, false, 8 * 4, 12);
    gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, 8 * 4, 16);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, dustVertices.length / 8);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  const beamVertices = [];

  function drawBeams(vp, eye, beams, sky) {
    if (!beams || beams.length === 0) return;
    beamVertices.length = 0;

    const halfWidth = 0.16;
    for (const beam of beams) {
      const top = beam.y + 15;
      const sides = [
        [[beam.x - halfWidth, beam.y, beam.z], [beam.x + halfWidth, beam.y, beam.z], [beam.x + halfWidth, top, beam.z], [beam.x - halfWidth, top, beam.z]],
        [[beam.x, beam.y, beam.z - halfWidth], [beam.x, beam.y, beam.z + halfWidth], [beam.x, top, beam.z + halfWidth], [beam.x, top, beam.z - halfWidth]],
      ];
      for (const quad of sides) {
        for (const corner of QUAD_INDICES) {
          const point = quad[corner];
          beamVertices.push(point[0], point[1], point[2], 0.5, 0.95, 1.0, beam.alpha);
        }
      }
    }

    bindFlat(vp, eye, sky);
    uploadFlat(beamVertices);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, beamVertices.length / 7);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  const selectionVertices = [];

  function drawSelection(vp, eye, selection, sky) {
    if (!selection) return;
    selectionVertices.length = 0;

    const { x, y, z } = selection;
    const margin = 0.004;
    const corners = [];
    for (let index = 0; index < 8; index += 1) {
      corners.push([
        index & 1 ? x + 1 + margin : x - margin,
        index & 2 ? y + 1 + margin : y - margin,
        index & 4 ? z + 1 + margin : z - margin,
      ]);
    }

    for (const [from, to] of EDGE_PAIRS) {
      for (const point of [corners[from], corners[to]]) {
        selectionVertices.push(point[0], point[1], point[2], 0.95, 1.0, 0.98, 0.85);
      }
    }

    bindFlat(vp, eye, sky);
    uploadFlat(selectionVertices);
    gl.drawArrays(gl.LINES, 0, selectionVertices.length / 7);
  }

  /** One whole frame, back to front: sky, terrain, warnings, debris, wraiths, beams, dust, aim box. */
  function render(world, scene, dirty, buildChunkMesh) {
    refreshChunks(world, dirty, buildChunkMesh);

    const sky = skyAt(scene.clock ?? 0);
    gl.viewport(0, 0, VIEW.width, VIEW.height);
    gl.clearColor(sky.fog[0] * 0.5, sky.fog[1] * 0.5, sky.fog[2] * 0.5, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);

    const aspect = VIEW.width / VIEW.height;
    const projectionMatrix = projection(FOV, aspect, 0.08, 420);
    const forward = lookAxes(scene.yaw, scene.pitch).forward;
    const focus = [scene.eye[0] + forward[0], scene.eye[1] + forward[1], scene.eye[2] + forward[2]];
    const viewProjection = compose(projectionMatrix, view(scene.eye, focus, [0, 1, 0]));

    drawSky(scene, sky);
    drawTerrain(viewProjection, scene.eye, sky);
    drawWarnings(viewProjection, scene.eye, scene.warnings, sky, scene.time);
    drawDebris(viewProjection, scene.eye, scene.debris, sky);
    drawWraiths(viewProjection, scene.eye, scene.wraiths, sky);
    drawBeams(viewProjection, scene.eye, scene.beams, sky);
    drawDust(viewProjection, scene.eye, scene.dust, sky);
    drawSelection(viewProjection, scene.eye, scene.selection, sky);
  }

  return { render, gl };
}
