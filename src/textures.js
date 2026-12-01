// The block atlas, painted at boot into one 2D canvas: a 4x4 grid of 16-pixel tiles, so the entry
// ships no image files. Turf has a speckled top and a ragged soil lip, slate is banded rock, and
// the glowing blocks are faceted gems around a bright core.

import { createRandom } from './random.js';

export const TILE = 16;
export const ATLAS_TILES = 4;
export const ATLAS_SIZE = TILE * ATLAS_TILES;

/** Drop `count` one-pixel sparks from `colors` over the clipped tile. */
function sprinkle(g, random, colors, count) {
  for (let i = 0; i < count; i += 1) {
    g.fillStyle = colors[Math.floor(random() * colors.length)];
    g.fillRect(Math.floor(random() * TILE), Math.floor(random() * TILE), 1, 1);
  }
}

function turfTop(g, random) {
  g.fillStyle = '#6aa84f';
  g.fillRect(0, 0, TILE, TILE);
  sprinkle(g, random, ['#7fbd5e', '#578f3f', '#8fce6c', '#4d8038'], 70);

  // A few short blades rising out of the speckle.
  g.fillStyle = '#8fce6c';
  for (let i = 0; i < 5; i += 1) {
    const x = Math.floor(random() * TILE);
    const y = Math.floor(random() * (TILE - 3));
    g.fillRect(x, y, 1, 3);
    g.fillRect(x + 1, y + 1, 1, 2);
  }
}

function turfSide(g, random) {
  g.fillStyle = '#6f4d34';
  g.fillRect(0, 0, TILE, TILE);
  sprinkle(g, random, ['#7d5a3d', '#5f402b', '#8a6848'], 40);

  g.fillStyle = '#6aa84f';
  g.fillRect(0, 0, TILE, 4);
  sprinkle(g, random, ['#7fbd5e', '#548d3c'], 16);

  // Grass of uneven lengths hanging over the lip.
  for (let x = 0; x < TILE; x += 2) {
    const drip = 3 + Math.floor(random() * 3);
    g.fillStyle = '#5b9343';
    g.fillRect(x, 4, 1, drip);
  }
}

function soil(g, random) {
  g.fillStyle = '#7b563a';
  g.fillRect(0, 0, TILE, TILE);
  sprinkle(g, random, ['#8b6446', '#68462e', '#936f4f', '#5c3d28'], 80);

  // Lighter grit catching the light.
  for (let i = 0; i < 4; i += 1) {
    g.fillStyle = '#a98b6c';
    g.fillRect(Math.floor(random() * (TILE - 2)), Math.floor(random() * (TILE - 2)), 2, 1);
  }
}

function slate(g, random) {
  g.fillStyle = '#5f6b78';
  g.fillRect(0, 0, TILE, TILE);

  for (let y = 0; y < TILE; y += 4) {
    g.fillStyle = y % 8 === 0 ? '#566170' : '#65717e';
    g.fillRect(0, y, TILE, 1);
  }
  sprinkle(g, random, ['#6d7a88', '#4c5663', '#778592'], 50);

  g.strokeStyle = '#3f4852';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(3.5, 1.5);
  g.lineTo(5.5, 6.5);
  g.lineTo(4.5, 10.5);
  g.lineTo(7.5, 14.5);
  g.stroke();

  g.fillStyle = '#7f8d9a';
  g.fillRect(11, 5, 2, 1);
}

function chalk(g, random) {
  g.fillStyle = '#d8d0bc';
  g.fillRect(0, 0, TILE, TILE);
  sprinkle(g, random, ['#c4baa2', '#ece6d4', '#cfc5ae', '#e3dcc9'], 70);

  g.strokeStyle = '#b3a78c';
  g.lineWidth = 1;
  g.beginPath();
  g.arc(7, 7, 4, 0.2, 2.4);
  g.stroke();

  g.fillStyle = '#bfb398';
  g.fillRect(3, 11, 5, 1);
}

function bark(g, random) {
  g.fillStyle = '#96633a';
  g.fillRect(0, 0, TILE, TILE);

  for (let y = 0; y < TILE; y += 5) {
    g.fillStyle = '#714a2b';
    g.fillRect(0, y + 4, TILE, 1);
  }

  for (let i = 0; i < 26; i += 1) {
    g.fillStyle = random() > 0.5 ? '#a87444' : '#87562f';
    const x = Math.floor(random() * TILE);
    const y = Math.floor(random() * TILE);
    g.fillRect(x, y, 2 + Math.floor(random() * 3), 1);
  }

  // Four pale knots, one near each corner.
  g.fillStyle = '#d9b07a';
  g.fillRect(2, 2, 1, 1);
  g.fillRect(13, 2, 1, 1);
  g.fillRect(2, 12, 1, 1);
  g.fillRect(13, 12, 1, 1);
}

function cutLog(g, random) {
  g.fillStyle = '#a87444';
  g.fillRect(0, 0, TILE, TILE);

  // Concentric growth rings, the outermost the darkest.
  for (let radius = 7; radius >= 1; radius -= 2) {
    g.strokeStyle = radius === 7 ? '#714a2b' : '#8a5a33';
    g.beginPath();
    g.arc(8, 8, radius, 0, Math.PI * 2);
    g.stroke();
  }
  sprinkle(g, random, ['#b88550', '#96633a'], 20);
}

function amber(g, random) {
  g.fillStyle = '#a86a1e';
  g.fillRect(0, 0, TILE, TILE);
  g.fillStyle = '#f0a63c';
  g.fillRect(1, 1, 14, 14);

  g.fillStyle = '#ffd36e';
  g.beginPath();
  g.moveTo(8, 3);
  g.lineTo(13, 8);
  g.lineTo(8, 13);
  g.lineTo(3, 8);
  g.closePath();
  g.fill();

  g.fillStyle = '#fff0bb';
  g.fillRect(7, 6, 3, 3);
  sprinkle(g, random, ['#d98a2a', '#ffe09c'], 12);
}

function skyglass(g, random) {
  g.fillStyle = '#1f5f6b';
  g.fillRect(0, 0, TILE, TILE);
  g.fillStyle = '#2e8c8f';
  g.fillRect(1, 1, 14, 14);

  g.fillStyle = '#57d9d2';
  g.beginPath();
  g.moveTo(8, 2);
  g.lineTo(14, 8);
  g.lineTo(8, 14);
  g.lineTo(2, 8);
  g.closePath();
  g.fill();

  g.fillStyle = '#b8fbff';
  g.beginPath();
  g.moveTo(8, 4);
  g.lineTo(11, 8);
  g.lineTo(8, 9);
  g.lineTo(5, 8);
  g.closePath();
  g.fill();

  sprinkle(g, random, ['#7ff0e6', '#3aa9a8'], 14);
}

function anchorstone(g, random) {
  g.fillStyle = '#2c333f';
  g.fillRect(0, 0, TILE, TILE);
  sprinkle(g, random, ['#3d4552', '#242a34', '#4a5360'], 40);

  // A cyan hexagon ward: the mark of stone that will not shed.
  g.strokeStyle = '#6fe0d8';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(4.5, 4.5);
  g.lineTo(8, 2.5);
  g.lineTo(11.5, 4.5);
  g.lineTo(11.5, 11.5);
  g.lineTo(8, 13.5);
  g.lineTo(4.5, 11.5);
  g.closePath();
  g.stroke();

  g.fillStyle = '#6fe0d8';
  g.fillRect(7, 7, 2, 2);
}

function skyglassShard(g, random) {
  g.fillStyle = '#2b6d80';
  g.fillRect(0, 0, TILE, TILE);

  g.fillStyle = '#5ad9e8';
  g.beginPath();
  g.moveTo(8, 1);
  g.lineTo(13, 7);
  g.lineTo(10, 14);
  g.lineTo(6, 14);
  g.lineTo(3, 7);
  g.closePath();
  g.fill();

  g.fillStyle = '#a8f4ff';
  g.beginPath();
  g.moveTo(8, 3);
  g.lineTo(11, 7);
  g.lineTo(8, 12);
  g.lineTo(6, 7);
  g.closePath();
  g.fill();

  g.fillStyle = '#ffffff';
  g.fillRect(7, 5, 2, 3);
  sprinkle(g, random, ['#c9fbff', '#7ff0e6'], 10);
}

// Painters in atlas-slot order: turf top and side, soil, slate, chalk, bark side and cut end,
// amber, skyglass, anchorstone, then the shard itself.
const PAINTERS = [
  turfTop,
  turfSide,
  soil,
  slate,
  chalk,
  bark,
  cutLog,
  amber,
  skyglass,
  anchorstone,
  skyglassShard,
];

/** Paint every tile into one canvas the renderer uploads as a texture. */
export function createAtlas(seed = 1337) {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;

  const random = createRandom(seed);
  PAINTERS.forEach((paint, slot) => {
    g.save();
    g.translate((slot % ATLAS_TILES) * TILE, Math.floor(slot / ATLAS_TILES) * TILE);
    g.beginPath();
    g.rect(0, 0, TILE, TILE);
    g.clip();
    paint(g, random);
    g.restore();
  });
  return canvas;
}
