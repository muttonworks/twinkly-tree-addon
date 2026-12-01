// src/tree/gameOfLife.ts
var R_PENTOMINO = [
  [0, -1],
  [1, -1],
  [-1, 0],
  [0, 0],
  [0, 1]
];
var GLIDER_NE = [
  [0, 1],
  [1, 0],
  [-1, -1],
  [0, -1],
  [1, -1]
];
var GLIDER_NW = [
  [0, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1]
];
var ACORN = [
  [-3, -1],
  [-2, -1],
  [-2, 1],
  [0, 0],
  [1, -1],
  [2, -1],
  [3, -1]
];
var PULSAR_MINI = [
  [-2, 0],
  [-1, 0],
  [0, 0],
  [1, 0],
  [2, 0],
  [0, -2],
  [0, -1],
  [0, 1],
  [0, 2]
];
var RESEED_PATTERNS = [R_PENTOMINO, GLIDER_NE, ACORN, GLIDER_NW, PULSAR_MINI];
var GameOfLifeGrid = class {
  cols;
  rows;
  curr;
  prev;
  nextBuf;
  age;
  trail;
  prngState;
  recentHashes = [];
  stagnantTicks = 0;
  generation = 0;
  constructor(cols = 30, rows = 22, seed = 42) {
    this.cols = cols;
    this.rows = rows;
    const size = cols * rows;
    this.curr = new Uint8Array(size);
    this.prev = new Uint8Array(size);
    this.nextBuf = new Uint8Array(size);
    this.age = new Uint16Array(size);
    this.trail = new Float32Array(size);
    this.prngState = seed >>> 0 || 1;
    this.reset(seed);
  }
  nextRand() {
    this.prngState = this.prngState + 1831565813 >>> 0;
    let t = Math.imul(this.prngState ^ this.prngState >>> 15, 1 | this.prngState);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  wrapCol(c) {
    return (c % this.cols + this.cols) % this.cols;
  }
  wrapRow(r) {
    return (r % this.rows + this.rows) % this.rows;
  }
  idx(c, r) {
    return this.wrapRow(r) * this.cols + this.wrapCol(c);
  }
  clear() {
    this.curr.fill(0);
    this.prev.fill(0);
    this.age.fill(0);
    this.trail.fill(0);
    this.recentHashes = [];
    this.stagnantTicks = 0;
    this.generation = 0;
  }
  reset(seed = 42) {
    this.prngState = seed >>> 0 || 1;
    this.clear();
    this.stampPattern(Math.floor(this.cols * 0.18), Math.floor(this.rows * 0.45), R_PENTOMINO);
    this.stampPattern(Math.floor(this.cols * 0.62), Math.floor(this.rows * 0.55), ACORN);
    this.stampPattern(Math.floor(this.cols * 0.4), Math.floor(this.rows * 0.25), GLIDER_NE);
    this.stampPattern(Math.floor(this.cols * 0.85), Math.floor(this.rows * 0.3), GLIDER_NW);
    this.prev.set(this.curr);
  }
  getCell(c, r) {
    return this.curr[this.idx(c, r)] === 1;
  }
  setCell(c, r, alive) {
    const i = this.idx(c, r);
    this.curr[i] = alive ? 1 : 0;
    this.age[i] = alive ? Math.max(1, this.age[i]) : 0;
  }
  stampPattern(centerCol, centerRow, offsets) {
    for (const [dc, dr] of offsets) {
      const i = this.idx(centerCol + dc, centerRow + dr);
      this.curr[i] = 1;
      this.age[i] = 1;
      this.trail[i] = 0;
    }
  }
  seedAtTreeCoord([x, y, z]) {
    const theta = Math.atan2(z, x);
    const u = (theta / (Math.PI * 2) + 1) % 1;
    const col = Math.floor(u * this.cols);
    const row = Math.max(0, Math.min(this.rows - 1, Math.floor(y * this.rows)));
    this.stampPattern(col, row, R_PENTOMINO);
    this.stagnantTicks = 0;
  }
  liveCount() {
    let count = 0;
    for (let i = 0; i < this.curr.length; i++) {
      count += this.curr[i];
    }
    return count;
  }
  computeHash() {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < this.curr.length; i++) {
      if (this.curr[i]) {
        h ^= i + 1;
        h = Math.imul(h, 16777619) >>> 0;
      }
    }
    return h;
  }
  step(autoReseed = true) {
    this.prev.set(this.curr);
    const cols = this.cols;
    const rows = this.rows;
    let aliveTotal = 0;
    for (let r = 0; r < rows; r++) {
      const rUp = r === 0 ? rows - 1 : r - 1;
      const rDn = r === rows - 1 ? 0 : r + 1;
      const rowOff = r * cols;
      const upOff = rUp * cols;
      const dnOff = rDn * cols;
      for (let c = 0; c < cols; c++) {
        const cL = c === 0 ? cols - 1 : c - 1;
        const cR = c === cols - 1 ? 0 : c + 1;
        const neighbors = this.curr[upOff + cL] + this.curr[upOff + c] + this.curr[upOff + cR] + this.curr[rowOff + cL] + this.curr[rowOff + cR] + this.curr[dnOff + cL] + this.curr[dnOff + c] + this.curr[dnOff + cR];
        const i = rowOff + c;
        const wasAlive = this.curr[i] === 1;
        const nowAlive = wasAlive ? neighbors === 2 || neighbors === 3 : neighbors === 3;
        this.nextBuf[i] = nowAlive ? 1 : 0;
        if (nowAlive) {
          aliveTotal++;
          this.age[i] = wasAlive ? Math.min(60, this.age[i] + 1) : 1;
          this.trail[i] = 0;
        } else {
          this.age[i] = 0;
          this.trail[i] = wasAlive ? 1 : this.trail[i] * 0.56;
        }
      }
    }
    this.curr.set(this.nextBuf);
    this.generation++;
    if (autoReseed) {
      const hash = this.computeHash();
      const repeated = this.recentHashes.includes(hash);
      this.recentHashes.push(hash);
      if (this.recentHashes.length > 6) this.recentHashes.shift();
      if (repeated || aliveTotal < 16) {
        this.stagnantTicks++;
      } else {
        this.stagnantTicks = 0;
      }
      if (aliveTotal === 0 || this.stagnantTicks >= 7) {
        const pat = RESEED_PATTERNS[Math.floor(this.nextRand() * RESEED_PATTERNS.length)];
        const col = Math.floor(this.nextRand() * cols);
        const row = Math.floor(2 + this.nextRand() * Math.max(1, rows - 4));
        this.stampPattern(col, row, pat);
        if (aliveTotal < 12) {
          const col2 = (col + Math.floor(cols / 2)) % cols;
          const row2 = Math.floor(2 + this.nextRand() * Math.max(1, rows - 4));
          this.stampPattern(col2, row2, GLIDER_NE);
        }
        this.stagnantTicks = 0;
      }
    }
  }
  getGeneration() {
    return this.generation;
  }
  sampleCellValue(c, r, blend) {
    const i = this.idx(c, r);
    const p = this.prev[i];
    const n = this.curr[i];
    const alive = p + (n - p) * blend;
    const born = p === 0 && n === 1 ? Math.sin(blend * Math.PI) : 0;
    const ageNorm = Math.min(1, this.age[i] / 12);
    const trail = this.trail[i] * (1 - blend * 0.45);
    return { alive, born, age: ageNorm, trail };
  }
  sampleAt([x, y, z], blend, scale) {
    const theta = Math.atan2(z, x);
    const u = (theta / (Math.PI * 2) + 1) % 1;
    const fx = u * this.cols;
    const fy = Math.max(0, Math.min(0.9999, y)) * this.rows;
    const c0 = Math.floor(fx);
    const r0 = Math.floor(fy);
    if (scale <= 0.85) {
      return this.sampleCellValue(c0, r0, blend);
    }
    const tx = fx - c0;
    const ty = fy - r0;
    const soft = Math.min(1, (scale - 0.85) / 0.8);
    const wx = 0.5 + (tx - 0.5) * (1 - soft * 0.55);
    const wy = 0.5 + (ty - 0.5) * (1 - soft * 0.55);
    const s00 = this.sampleCellValue(c0, r0, blend);
    const s10 = this.sampleCellValue(c0 + 1, r0, blend);
    const s01 = this.sampleCellValue(c0, r0 + 1, blend);
    const s11 = this.sampleCellValue(c0 + 1, r0 + 1, blend);
    const lerp4 = (a, b, c, d) => (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
    return {
      alive: lerp4(s00.alive, s10.alive, s01.alive, s11.alive),
      born: lerp4(s00.born, s10.born, s01.born, s11.born),
      age: lerp4(s00.age, s10.age, s01.age, s11.age),
      trail: lerp4(s00.trail, s10.trail, s01.trail, s11.trail)
    };
  }
};
var sharedLife = new GameOfLifeGrid(30, 22, 42);
var GENERATIONS_PER_SEC = 3.6;
function syncSharedGameOfLife(tSec) {
  const targetSteps = Math.max(0, Math.floor(tSec * GENERATIONS_PER_SEC));
  const blend = Math.max(0, Math.min(1, tSec * GENERATIONS_PER_SEC - targetSteps));
  if (targetSteps < sharedLife.getGeneration()) {
    sharedLife.reset(42);
  }
  const maxCatchup = Math.min(targetSteps - sharedLife.getGeneration(), 40);
  for (let i = 0; i < maxCatchup; i++) {
    sharedLife.step(true);
  }
  return { grid: sharedLife, blend };
}
function seedGameOfLifeAtCoord(coord) {
  sharedLife.seedAtTreeCoord(coord);
}

// src/tree/layout.ts
function hash01(index, seed) {
  let x = (index + 1) * 374761393 + (seed + 11) * 668265263;
  x = (x ^ x >>> 13) * 1274126177;
  x = x ^ x >>> 16;
  return (x >>> 0) / 4294967295;
}
function generateConicalTreeLayout(ledCount = 700, seed = 42) {
  const leds = [];
  const totalTurns = 21.5;
  for (let i = 0; i < ledCount; i++) {
    const u = ledCount > 1 ? i / (ledCount - 1) : 0;
    const yBase = 1 - Math.sqrt(1 - u * 0.992);
    const yJitter = (hash01(i * 3 + 1, seed) - 0.5) * 0.024;
    const y = Math.max(0.01, Math.min(0.995, yBase + yJitter));
    const coneRadius = Math.max(0.035, (1 - y) * 0.88 + 0.03);
    const boughWave = 1 + 0.065 * Math.sin(y * Math.PI * 12);
    const depthFactor = 0.78 + hash01(i * 3 + 2, seed) * 0.28;
    const r = Math.min(0.98, coneRadius * boughWave * depthFactor);
    const angle = u * totalTurns * Math.PI * 2 + (hash01(i * 3 + 3, seed) - 0.5) * 0.35;
    const pos = [Math.cos(angle) * r, y, Math.sin(angle) * r];
    leds.push({ id: i, position: pos });
  }
  return leds;
}
function parseTwinklyLayout(payload) {
  const coords = payload.coordinates ?? [];
  return coords.map((pt, idx) => ({
    id: idx,
    position: [Number(pt.x) || 0, Number(pt.y) || 0, Number(pt.z) || 0]
  }));
}

// src/tree/geometryShapes.ts
var ICO_CACHE = (() => {
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw = [
    [-1, phi, 0],
    [1, phi, 0],
    [-1, -phi, 0],
    [1, -phi, 0],
    [0, -1, phi],
    [0, 1, phi],
    [0, -1, -phi],
    [0, 1, -phi],
    [phi, 0, -1],
    [phi, 0, 1],
    [-phi, 0, -1],
    [-phi, 0, 1]
  ];
  const vertices = raw.map(([x, y, z]) => {
    const len = Math.hypot(x, y, z);
    return [x / len, y / len, z / len];
  });
  const edges = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const d = Math.hypot(
        vertices[i][0] - vertices[j][0],
        vertices[i][1] - vertices[j][1],
        vertices[i][2] - vertices[j][2]
      );
      if (d < 1.15) {
        edges.push([i, j]);
      }
    }
  }
  return { vertices, edges };
})();
function buildIcosahedron() {
  return ICO_CACHE;
}
var TESS_VERTICES_4D = [];
var TESS_EDGES = [];
(() => {
  for (let mask = 0; mask < 16; mask++) {
    TESS_VERTICES_4D.push([
      mask & 1 ? 1 : -1,
      mask & 2 ? 1 : -1,
      mask & 4 ? 1 : -1,
      mask & 8 ? 1 : -1
    ]);
  }
  for (let i = 0; i < 16; i++) {
    for (let bit = 0; bit < 4; bit++) {
      const j = i ^ 1 << bit;
      if (j > i) TESS_EDGES.push([i, j]);
    }
  }
})();
function projectTesseract4d(t) {
  const aXW = t * 0.72;
  const aYZ = t * 0.44;
  const aXZ = t * 0.31;
  const cXW = Math.cos(aXW);
  const sXW = Math.sin(aXW);
  const cYZ = Math.cos(aYZ);
  const sYZ = Math.sin(aYZ);
  const cXZ = Math.cos(aXZ);
  const sXZ = Math.sin(aXZ);
  const vertices = [];
  const wDepths = [];
  for (const [vx, vy, vz, vw] of TESS_VERTICES_4D) {
    const x1 = vx * cXW - vw * sXW;
    const w1 = vx * sXW + vw * cXW;
    const y2 = vy * cYZ - vz * sYZ;
    const z2 = vy * sYZ + vz * cYZ;
    const x3 = x1 * cXZ - z2 * sXZ;
    const z3 = x1 * sXZ + z2 * cXZ;
    const proj = 1.65 / (2.55 - w1);
    vertices.push([x3 * proj, y2 * proj, z3 * proj]);
    wDepths.push((w1 + 1.45) / 2.9);
  }
  return { vertices, edges: TESS_EDGES, wDepths };
}
var CONE_MIN_Y = 0.12;
var CONE_MAX_Y = 1.92;
var CONE_WORLD_H = 2.05;
function mirrorConeRadius(y) {
  return Math.max(0.05, (1 - y / CONE_WORLD_H) * 0.66 + 0.03);
}
var LASER_WAYPOINTS = (() => {
  const pts = [];
  let px = 0.38;
  let py = 0.45;
  let pz = 0.22;
  let vx = 0.76;
  let vy = 0.36;
  let vz = 0.54;
  const vLen = Math.hypot(vx, vy, vz);
  vx /= vLen;
  vy /= vLen;
  vz /= vLen;
  let cumLen = 0;
  pts.push({ pos: [px, py, pz], cumLen });
  const stepDt = 0.014;
  for (let b = 0; b < 280; b++) {
    let segLen = 0;
    for (let s = 0; s < 260; s++) {
      const nx = px + vx * stepDt;
      const ny = py + vy * stepDt;
      const nz = pz + vz * stepDt;
      segLen += stepDt;
      let hit = false;
      let normX = 0;
      let normY = 0;
      let normZ = 0;
      if (ny <= CONE_MIN_Y) {
        hit = true;
        normY = 1;
      } else if (ny >= CONE_MAX_Y) {
        hit = true;
        normY = -1;
      } else {
        const r = Math.hypot(nx, nz);
        const maxR = mirrorConeRadius(ny);
        if (r >= maxR && r > 1e-4) {
          hit = true;
          const slope = 0.66 / CONE_WORLD_H;
          const nLen = Math.hypot(1, slope);
          normX = -(nx / r) / nLen;
          normY = -slope / nLen;
          normZ = -(nz / r) / nLen;
        }
      }
      if (hit) {
        px = nx;
        py = Math.max(CONE_MIN_Y, Math.min(CONE_MAX_Y, ny));
        pz = nz;
        const rNow = Math.hypot(px, pz);
        const rCap = mirrorConeRadius(py);
        if (rNow > rCap && rNow > 1e-4) {
          px = px / rNow * (rCap - 4e-3);
          pz = pz / rNow * (rCap - 4e-3);
        }
        const dot = vx * normX + vy * normY + vz * normZ;
        vx = vx - 2 * dot * normX + Math.sin(b * 1.7) * 0.03;
        vy = vy - 2 * dot * normY + Math.cos(b * 2.3) * 0.02;
        vz = vz - 2 * dot * normZ + Math.sin(b * 2.9) * 0.03;
        const nl = Math.hypot(vx, vy, vz);
        vx /= nl;
        vy /= nl;
        vz /= nl;
        cumLen += segLen;
        pts.push({ pos: [px, py, pz], cumLen });
        break;
      }
      px = nx;
      py = ny;
      pz = nz;
    }
  }
  return pts;
})();
var TOTAL_LASER_LEN = LASER_WAYPOINTS[LASER_WAYPOINTS.length - 1].cumLen;
function traceMirrorConeLaser(t) {
  const beamSpeed = 2.05;
  const trailLen = 4.6;
  const headDist = (t * beamSpeed % TOTAL_LASER_LEN + TOTAL_LASER_LEN) % TOTAL_LASER_LEN;
  let lo = 0;
  let hi = LASER_WAYPOINTS.length - 1;
  while (lo + 1 < hi) {
    const mid = lo + hi >> 1;
    if (LASER_WAYPOINTS[mid].cumLen <= headDist) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const w0 = LASER_WAYPOINTS[lo];
  const w1 = LASER_WAYPOINTS[hi];
  const span = Math.max(1e-5, w1.cumLen - w0.cumLen);
  const frac = (headDist - w0.cumLen) / span;
  const head = [
    w0.pos[0] + (w1.pos[0] - w0.pos[0]) * frac,
    w0.pos[1] + (w1.pos[1] - w0.pos[1]) * frac,
    w0.pos[2] + (w1.pos[2] - w0.pos[2]) * frac
  ];
  const segments = [{ start: w0.pos, end: head, age: 0 }];
  const impacts = [];
  let cursor = lo;
  let walked = headDist - w0.cumLen;
  while (cursor > 0 && walked < trailLen && segments.length < 9) {
    const prev = LASER_WAYPOINTS[cursor - 1];
    const curr = LASER_WAYPOINTS[cursor];
    const age = walked / trailLen;
    impacts.push({ pos: curr.pos, age });
    segments.push({ start: prev.pos, end: curr.pos, age });
    walked += curr.cumLen - prev.cumLen;
    cursor--;
  }
  return { head, segments, impacts };
}

// src/tree/palettes.ts
var PALETTE_DEFINITIONS = [
  {
    id: "scene_default",
    label: "Scene Default (Native)",
    swatches: ["#ff5a36", "#ffd166", "#22e5a0", "#4ea8ff", "#c77dff"],
    stops: []
  },
  {
    id: "christmas_classic",
    label: "Classic Christmas (Red \xB7 Pine \xB7 Gold \xB7 W)",
    swatches: ["#ff1e24", "#00c94f", "#ffb703", "#fff1d0"],
    stops: [
      [1, 0.03, 0.03, 0],
      // Ruby Red
      [0.02, 0.96, 0.16, 0],
      // Pine Emerald
      [1, 0.56, 0, 0.18],
      // Warm Gold
      [0.12, 0.08, 0.02, 0.96]
      // Pure Warm White
    ]
  },
  {
    id: "candy_cane",
    label: "Candy Cane (Crimson & Warm White)",
    swatches: ["#ff1220", "#fff0d4", "#e00028", "#ffe9c2"],
    stops: [
      [1, 0.02, 0.05, 0],
      // Crimson Red
      [0.08, 0.04, 0.02, 1],
      // Pure Warm White
      [0.95, 0.04, 0.12, 0.04],
      // Peppermint Red
      [0.16, 0.08, 0.03, 0.95]
      // Cream White
    ]
  },
  {
    id: "champagne_gold",
    label: "Champagne & Gold (Warm W \xB7 Honey \xB7 Rose)",
    swatches: ["#fff3d6", "#ffb833", "#ff8c69", "#ffe8b8"],
    stops: [
      [0.06, 0.04, 0.01, 1],
      // Pure 2700K Warm White
      [1, 0.54, 0.02, 0.35],
      // Honey Gold
      [0.95, 0.28, 0.18, 0.22],
      // Soft Rose Gold
      [0.32, 0.18, 0.02, 0.92]
      // Champagne Sparkle
    ]
  },
  {
    id: "nordic_ice",
    label: "Nordic Ice (Glacier \xB7 Sapphire \xB7 Frost)",
    swatches: ["#00d9ff", "#1e5bff", "#a8e6ff", "#ffffff"],
    stops: [
      [0, 0.78, 1, 0.05],
      // Glacier Cyan
      [0.04, 0.22, 1, 0],
      // Deep Winter Sapphire
      [0.24, 0.65, 1, 0.45],
      // Ice Blue
      [0.2, 0.36, 0.75, 0.85]
      // Frost White
    ]
  },
  {
    id: "ember_hearth",
    label: "Hearth & Ember (Ruby \xB7 Flame \xB7 Amber)",
    swatches: ["#d90429", "#ff4d00", "#ff9e00", "#ffdf9e"],
    stops: [
      [1, 0.04, 0.01, 0],
      // Deep Ruby Coal
      [1, 0.26, 0, 0],
      // Molten Orange
      [1, 0.62, 0.02, 0.16],
      // Hearth Amber
      [0.45, 0.22, 0.02, 0.88]
      // Candle Flame W
    ]
  },
  {
    id: "forest_fairy",
    label: "Enchanted Forest (Emerald \xB7 Mint \xB7 Gold)",
    swatches: ["#00b84c", "#2bffa8", "#ffd13b", "#fff0c8"],
    stops: [
      [0, 0.92, 0.22, 0],
      // Forest Emerald
      [0.04, 1, 0.62, 0.1],
      // Bioluminescent Mint
      [0.92, 0.68, 0.04, 0.24],
      // Firefly Gold
      [0.14, 0.38, 0.12, 0.85]
      // Fairy Dew W
    ]
  },
  {
    id: "cyber_neon",
    label: "Cyber Neon (Magenta \xB7 Cyan \xB7 Electric Violet)",
    swatches: ["#ff008c", "#00f0ff", "#8b1dff", "#ff47c2"],
    stops: [
      [1, 0.02, 0.52, 0],
      // Hot Magenta
      [0, 0.92, 1, 0.04],
      // Electric Cyan
      [0.52, 0.06, 1, 0],
      // Ultraviolet
      [1, 0.18, 0.72, 0.15]
      // Neon Pink
    ]
  },
  {
    id: "rainbow_prism",
    label: "Full Prism Rainbow",
    swatches: ["#ff2a2a", "#ffb800", "#00e65b", "#00b8ff", "#a238ff"],
    stops: [
      [1, 0.05, 0.05, 0],
      // Red
      [1, 0.72, 0, 0.05],
      // Gold
      [0.02, 0.96, 0.32, 0],
      // Green
      [0, 0.65, 1, 0],
      // Cyan-Blue
      [0.68, 0.08, 1, 0]
      // Violet
    ]
  }
];
var PALETTE_BY_ID = new Map(
  PALETTE_DEFINITIONS.map((p) => [p.id, p])
);
function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}
function rgbToHue(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (max < 1e-5 || delta < 1e-5) {
    return { hue: 0, sat: 0, max };
  }
  let h = 0;
  if (max === r) {
    h = (g - b) / delta % 6;
  } else if (max === g) {
    h = (b - r) / delta + 2;
  } else {
    h = (r - g) / delta + 4;
  }
  h /= 6;
  if (h < 0) h += 1;
  return { hue: h, sat: delta / max, max };
}
function sampleCyclicStops(stops, t) {
  const n = stops.length;
  const wrapped = (t % 1 + 1) % 1;
  const scaled = wrapped * n;
  const i0 = Math.floor(scaled) % n;
  const i1 = (i0 + 1) % n;
  const f = scaled - Math.floor(scaled);
  const a = stops[i0];
  const b = stops[i1];
  return [
    a[0] + (b[0] - a[0]) * f,
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
    a[3] + (b[3] - a[3]) * f
  ];
}
function getPaletteDefinition(id) {
  return PALETTE_BY_ID.get(id) ?? PALETTE_DEFINITIONS[0];
}
function applyPaletteToRgbw(color, paletteId, spatialPhase, warmFloor = 0) {
  if (paletteId === "scene_default") return color;
  const def = PALETTE_BY_ID.get(paletteId);
  if (!def || def.stops.length === 0) return color;
  const [r, g, b, w] = color;
  const { hue, sat, max: rgbMax } = rgbToHue(r, g, b);
  const wAboveFloor = Math.max(0, w - warmFloor);
  const energy = Math.max(rgbMax, wAboveFloor);
  if (energy < 1e-4) {
    return [0, 0, 0, clamp01(w)];
  }
  const hueWeight = clamp01(sat * 1.4);
  const tVal = hue * hueWeight + spatialPhase * (1 - hueWeight);
  const [pr, pg, pb, pw] = sampleCyclicStops(def.stops, tVal);
  const sparkW = Math.max(0, wAboveFloor - rgbMax * 0.65) * 0.35;
  return [
    clamp01(pr * energy),
    clamp01(pg * energy),
    clamp01(pb * energy),
    clamp01(Math.min(w, warmFloor) + pw * energy + sparkW)
  ];
}

// src/tree/scenes.ts
var WORLD_R = 0.72;
var WORLD_H = 2.05;
function clamp012(v) {
  return Math.max(0, Math.min(1, v));
}
function smoothstep(edge0, edge1, x) {
  const t = clamp012((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}
function fract(v) {
  return v - Math.floor(v);
}
function coneRadiusAtY(yNorm) {
  return Math.max(0.04, (1 - clamp012(yNorm)) * 0.88 + 0.03);
}
function toMeters([x, y, z]) {
  return [x * WORLD_R, y * WORLD_H, z * WORLD_R];
}
function hsvToRgb(h, s, v) {
  const wrapped = (h % 1 + 1) % 1;
  const i = Math.floor(wrapped * 6);
  const f = wrapped * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0:
      return [v, t, p];
    case 1:
      return [q, v, p];
    case 2:
      return [p, v, t];
    case 3:
      return [p, q, v];
    case 4:
      return [t, p, v];
    default:
      return [v, p, q];
  }
}
var LAVA_PALETTE = [
  [1, 0.22, 0.03],
  // molten orange-red
  [1, 0.56, 0.05],
  // amber wax
  [0.95, 0.08, 0.42],
  // magenta
  [0.52, 0.14, 1],
  // electric violet
  [0.06, 0.78, 0.96]
  // deep cyan
];
function computeMetaballs(t, scale) {
  const count = 10;
  const blobs = [];
  for (let i = 0; i < count; i++) {
    const riseSpeed = 0.085 + i % 4 * 0.024;
    const cycle = fract(t * riseSpeed + i * 0.173);
    const yNorm = -0.08 + cycle * 1.16;
    const yClamped = clamp012(yNorm);
    const shellR = coneRadiusAtY(yClamped) * (0.72 + 0.26 * Math.sin(t * 0.45 + i * 2.1));
    const angle = i * 2.39996 + Math.sin(t * 0.38 + i * 1.3) * 0.75 + cycle * 1.6;
    const lifeEnv = Math.sin(clamp012(cycle) * Math.PI);
    const baseRadiusM = (0.105 + i % 3 * 0.026) * (0.55 + 0.55 * lifeEnv) * (0.65 + 0.35 * (1 - yClamped));
    blobs.push({
      posM: [Math.cos(angle) * shellR * WORLD_R, yNorm * WORLD_H, Math.sin(angle) * shellR * WORLD_R],
      radiusM: baseRadiusM * scale,
      color: LAVA_PALETTE[i % LAVA_PALETTE.length]
    });
  }
  return blobs;
}
function fireflyPositionAt(i, time) {
  const phase = i * 2.17;
  const dir = i % 2 === 0 ? 1 : -1;
  const yNorm = 0.07 + 0.86 * (0.5 + 0.5 * Math.sin(time * (0.38 + i % 5 * 0.09) + phase));
  const angle = time * (0.85 + i % 4 * 0.28) * dir + phase + 0.55 * Math.sin(time * 1.45 + i * 3.1);
  const r = coneRadiusAtY(yNorm) * (0.9 + 0.1 * Math.sin(time * 1.8 + phase));
  return [Math.cos(angle) * r * WORLD_R, yNorm * WORLD_H, Math.sin(angle) * r * WORLD_R];
}
function computeFireflies(t) {
  const count = 18;
  const samples = [];
  for (let i = 0; i < count; i++) {
    const blinkWave = 0.5 + 0.5 * Math.sin(t * (1.8 + i % 5 * 0.42) + i * 2.7);
    const blink = 0.18 + 0.82 * Math.pow(blinkWave, 2.2);
    const hue = (0.12 + i % 4 * 0.045) % 1;
    const [r, g, b] = hsvToRgb(hue, 0.82, 1);
    const wGain = i % 3 === 0 ? 0.72 : 0.32;
    const headPos = fireflyPositionAt(i, t);
    samples.push({ posM: headPos, color: [r, g, b], w: wGain, strength: blink });
    const tail1 = fireflyPositionAt(i, t - 0.11);
    samples.push({ posM: tail1, color: [r, g * 0.85, b * 0.5], w: wGain * 0.4, strength: blink * 0.48 });
    const tail2 = fireflyPositionAt(i, t - 0.22);
    samples.push({ posM: tail2, color: [r * 0.9, g * 0.65, b * 0.3], w: wGain * 0.15, strength: blink * 0.22 });
  }
  return samples;
}
function computeSnowflakes(t) {
  const count = 28;
  const flakes = [];
  for (let i = 0; i < count; i++) {
    const fallSpeed = 0.14 + i % 5 * 0.032;
    const fallFrac = fract(i * 0.317 - t * fallSpeed);
    const yNorm = fallFrac;
    const swirl = i * 2.39996 + t * (0.28 + i % 3 * 0.12) + Math.sin(t * 1.1 + i) * 0.35;
    const r = coneRadiusAtY(yNorm) * (0.86 + 0.14 * Math.cos(i * 1.7 + t));
    flakes.push({
      posM: [Math.cos(swirl) * r * WORLD_R, yNorm * WORLD_H, Math.sin(swirl) * r * WORLD_R],
      brightness: 0.7 + 0.3 * Math.sin(t * 3.2 + i * 4.1)
    });
  }
  return flakes;
}
function computeRainStreaks(t) {
  const count = 18;
  const streaks = [];
  for (let i = 0; i < count; i++) {
    const speed = 0.062 + i % 5 * 0.0155;
    const raw = t * speed + i * 0.293;
    const lap = Math.floor(raw);
    const linear = fract(raw);
    const stickSlip = clamp012(linear + 0.022 * Math.sin(linear * Math.PI * 10 + i * 1.7));
    const yNorm = 1 - stickSlip;
    const baseAngle = i * 2.39996 + lap * 1.15;
    const angle = baseAngle + 0.085 * Math.sin(yNorm * 13 + i * 2.3);
    streaks.push({
      angle,
      yM: yNorm * WORLD_H,
      wigglePhase: i * 2.3,
      brightness: 0.72 + 0.28 * Math.sin(t * 1.4 + i * 3.1)
    });
  }
  return streaks;
}
function computeLightningState(t) {
  const windowSec = 10;
  const cycle = t % windowSec;
  const strikeIdx = Math.floor(t / windowSec);
  const strikeStart = 6.6 + strikeIdx * 37 % 9 * 0.32;
  const boltAngle = strikeIdx * 2.39996;
  const forkAngle = boltAngle + (strikeIdx % 2 === 0 ? 0.62 : -0.62);
  if (cycle < strikeStart) {
    return { boltPower: 0, sheetFlash: 0, boltFrontY: 1, boltAngle, forkAngle };
  }
  const age = cycle - strikeStart;
  let boltPower = 0;
  let sheetFlash = 0;
  let boltFrontY = 0;
  if (age < 0.045) {
    boltFrontY = 1 - age / 0.045;
    boltPower = 0.85;
    sheetFlash = 0.22;
  } else if (age < 0.105) {
    boltPower = 1;
    sheetFlash = 0.82;
  } else if (age < 0.155) {
    boltPower = 0.05;
    sheetFlash = 0.03;
  } else if (age < 0.205) {
    boltPower = 1;
    sheetFlash = 0.92;
  } else if (age < 0.235) {
    boltPower = 0.06;
    sheetFlash = 0.04;
  } else if (age < 0.265) {
    boltPower = 0.55;
    sheetFlash = 0.35;
  }
  return {
    boltPower,
    sheetFlash,
    boltFrontY,
    boltAngle,
    forkAngle
  };
}
function sampleFireworksOverlay(posM, timeSec, fireworks, scale) {
  let ar = 0;
  let ag = 0;
  let ab = 0;
  let aw = 0;
  for (const fw of fireworks) {
    const age = timeSec - fw.startTimeSec;
    if (age < 0 || age > 2.5) continue;
    const targetM = toMeters(fw.targetPos);
    const climbDur = 0.42;
    if (age < climbDur) {
      const p = age / climbDur;
      const rx = targetM[0] * p;
      const ry = targetM[1] * p;
      const rz = targetM[2] * p;
      const d = Math.hypot(posM[0] - rx, posM[1] - ry, posM[2] - rz);
      const rocketR = 0.085 * scale;
      const glow = Math.exp(-(d * d) / (rocketR * rocketR));
      aw += glow * 1;
      ar += glow * 0.65;
      ag += glow * 0.35;
    } else {
      const burstAge = age - climbDur;
      const progress = burstAge / (2.5 - climbDur);
      const shellR = (0.04 + Math.pow(progress, 0.62) * 0.85) * scale;
      const droopM = burstAge * burstAge * 0.16;
      const d = Math.hypot(
        posM[0] - targetM[0],
        posM[1] - (targetM[1] - droopM),
        posM[2] - targetM[2]
      );
      const thickness = (0.075 + progress * 0.05) * scale;
      const shell = Math.exp(-Math.pow((d - shellR) / thickness, 2));
      const fade = Math.pow(1 - progress, 1.35);
      const [cr, cg, cb] = hsvToRgb(fw.hue + progress * 0.12, 0.92, 1);
      const sparkle = 0.68 + 0.32 * Math.sin(posM[0] * 32 + posM[1] * 28 + posM[2] * 35 + burstAge * 20);
      ar += cr * shell * fade * 1.3 * sparkle;
      ag += cg * shell * fade * 1.3 * sparkle;
      ab += cb * shell * fade * 1.3 * sparkle;
      aw += shell * Math.pow(1 - progress, 2.8) * 0.9;
    }
  }
  return [ar, ag, ab, aw];
}
function rotate3d(px, py, pz, ax, ay, az) {
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  const cy = Math.cos(ay);
  const sy = Math.sin(ay);
  const cz = Math.cos(az);
  const sz = Math.sin(az);
  const x1 = px * cz - py * sz;
  const y1 = px * sz + py * cz;
  const y2 = y1 * cx - pz * sx;
  const z2 = y1 * sx + pz * cx;
  const x3 = x1 * cy + z2 * sy;
  const z3 = -x1 * sy + z2 * cy;
  return [x3, y2, z3];
}
var RUBIKS_COLORS = [
  [1, 0.04, 0.04, 0],
  // Red
  [1, 0.42, 0, 0],
  // Orange
  [1, 0.88, 0.02, 0.08],
  // Yellow
  [0.04, 0.95, 0.18, 0],
  // Green
  [0.06, 0.28, 1, 0],
  // Blue
  [0.12, 0.1, 0.08, 0.95]
  // Pure White (dedicated W diode)
];
function distPointToSegment3d(p, a, b) {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const abLen2 = abx * abx + aby * aby + abz * abz + 1e-6;
  const tProj = clamp012(((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / abLen2);
  const cx = a[0] + abx * tProj;
  const cy = a[1] + aby * tProj;
  const cz = a[2] + abz * tProj;
  return Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz);
}
function evaluateTreeFrame(leds, timeSec, params, fireworks = []) {
  const t = timeSec * params.speed;
  const { scene, brightness, warmBase, intensity } = params;
  const palette = params.palette ?? "scene_default";
  const scale = Math.max(0.35, Math.min(2.2, params.scale ?? 1));
  const blobs = scene === "metaballs" ? computeMetaballs(t, scale) : null;
  const fireflies = scene === "fireflies" ? computeFireflies(t) : null;
  const snowflakes = scene === "snowglobe" ? computeSnowflakes(t) : null;
  const rainStreaks = scene === "storm" ? computeRainStreaks(t) : null;
  const lifeState = scene === "game_of_life" ? syncSharedGameOfLife(t) : null;
  const ax = t * 0.62;
  const az = t * 0.43;
  const cosX = Math.cos(ax);
  const sinX = Math.sin(ax);
  const cosZ = Math.cos(az);
  const sinZ = Math.sin(az);
  const planePitch = Math.PI * 0.48 * (0.5 - 0.5 * Math.cos(t * 0.27));
  const planeYaw = t * 0.41;
  const planeNx = Math.sin(planePitch) * Math.cos(planeYaw);
  const planeNy = Math.cos(planePitch);
  const planeNz = Math.sin(planePitch) * Math.sin(planeYaw);
  const planeSweepSpan = 0.68 * Math.abs(planeNy) + 0.54 * Math.hypot(planeNx, planeNz);
  const planeOffset = Math.sin(t * 1.05) * planeSweepSpan;
  const planeSweepDir = Math.cos(t * 1.05) >= 0 ? 1 : -1;
  const planeHue = (0.52 + planePitch / (Math.PI * 0.5) * 0.38 + t * 0.03) % 1;
  const rubiksN = scale > 1.35 ? 2 : scale < 0.75 ? 4 : 3;
  const twistPeriod = 2.2;
  const twistIdx = Math.floor(t / twistPeriod);
  const twistPhase = t % twistPeriod / 0.85;
  const twistAxis = twistIdx % 3;
  const twistLayer = (twistIdx * 7 + 1) % rubiksN;
  const twistDir = twistIdx % 2 === 0 ? 1 : -1;
  const twistAngle = smoothstep(0, 1, twistPhase) * (Math.PI * 0.5) * twistDir;
  const cosTw = Math.cos(twistAngle);
  const sinTw = Math.sin(twistAngle);
  const waveEmitters = [
    [Math.cos(t * 0.42) * 0.85, WORLD_H * (0.28 + 0.18 * Math.sin(t * 0.31)), Math.sin(t * 0.42) * 0.85],
    [Math.cos(t * 0.35 + 2.1) * 0.78, WORLD_H * (0.68 + 0.16 * Math.cos(t * 0.29)), Math.sin(t * 0.35 + 2.1) * 0.78],
    [Math.cos(-t * 0.48 + 4.2) * 0.55, WORLD_H * (0.48 + 0.28 * Math.sin(t * 0.37 + 1)), Math.sin(-t * 0.48 + 4.2) * 0.55]
  ];
  const laserTrace = scene === "laser_pinball" ? traceMirrorConeLaser(t) : null;
  const icoMesh = scene === "wireframe_poly" ? buildIcosahedron() : null;
  const icoRadius = 0.5 + 0.14 * Math.sin(t * 0.55);
  const icoVertsWorld = icoMesh ? icoMesh.vertices.map(([vx, vy, vz]) => {
    const [rx, ry, rz] = rotate3d(vx * icoRadius, vy * icoRadius, vz * icoRadius, t * 0.42, t * 0.58, t * 0.27);
    return [rx, ry + WORLD_H * 0.42, rz];
  }) : null;
  const tessRaw = scene === "tesseract_4d" ? projectTesseract4d(t) : null;
  const tessScale = 0.38;
  const tessVertsWorld = tessRaw ? tessRaw.vertices.map(([vx, vy, vz]) => [vx * tessScale, vy * tessScale + WORLD_H * 0.42, vz * tessScale]) : null;
  const lightning = scene === "storm" ? computeLightningState(t) : null;
  const fireflyRadM = 0.072 * scale;
  const fireflyDenom = fireflyRadM * fireflyRadM;
  const flakeRadM = 0.068 * scale;
  const flakeDenom = flakeRadM * flakeRadM;
  return leds.map((led) => {
    const [x, y, z] = led.position;
    const posM = toMeters(led.position);
    const [mx, my, mz] = posM;
    let r = 0;
    let g = 0;
    let b = 0;
    let w = warmBase * 0.55;
    switch (scene) {
      case "metaballs": {
        let field = 0;
        let wr = 0;
        let wg = 0;
        let wb = 0;
        for (const blob of blobs) {
          const dx = mx - blob.posM[0];
          const dy = my - blob.posM[1];
          const dz = mz - blob.posM[2];
          const d2 = dx * dx + dy * dy + dz * dz + 25e-4;
          const contrib = blob.radiusM * blob.radiusM / d2;
          field += contrib;
          wr += blob.color[0] * contrib;
          wg += blob.color[1] * contrib;
          wb += blob.color[2] * contrib;
        }
        const thresholdScale = 0.72 + intensity * 0.45;
        const mask = smoothstep(0.98, 1.62, field * thresholdScale);
        const inv = field > 1e-3 ? 1 / field : 0;
        const basePool = smoothstep(0.16, 0.02, y) * 0.45 * intensity;
        r = wr * inv * mask + basePool * 0.95;
        g = wg * inv * mask + basePool * 0.24;
        b = wb * inv * mask + basePool * 0.04;
        w = warmBase * 0.35 + smoothstep(2.1, 3.8, field) * 0.32;
        break;
      }
      case "lighthouse": {
        const theta = Math.atan2(z, x);
        const beamTightness = 14 / Math.max(0.5, scale);
        const beamAngle = theta - t * 1.15 + y * 1.1;
        const mainBeam = Math.pow(Math.max(0, Math.cos(beamAngle)), beamTightness);
        const counterBeam = Math.pow(Math.max(0, Math.cos(beamAngle + Math.PI)), beamTightness * 0.8);
        const stainedBand = 0.5 + 0.5 * Math.sin(theta * (4 / scale) + t * 0.55 - y * (6 / scale));
        const [sr, sg, sb] = hsvToRgb((0.55 + stainedBand * 0.35 + t * 0.04) % 1, 0.88, 0.24 * intensity);
        const [cr, cg, cb] = hsvToRgb((0.06 + y * 0.14) % 1, 0.88, counterBeam * 0.95);
        r = sr + cr + mainBeam * 0.45;
        g = sg + cg + mainBeam * 0.35;
        b = sb + cb + mainBeam * 0.15;
        w = warmBase * 0.25 + mainBeam * 0.98;
        break;
      }
      case "fireflies": {
        w = warmBase * (0.28 + 0.12 * Math.sin(t * 1.5 + led.id * 0.71));
        const gain = 0.75 + intensity * 0.5;
        for (const fly of fireflies) {
          const dx = mx - fly.posM[0];
          const dy = my - fly.posM[1];
          const dz = mz - fly.posM[2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > fireflyDenom * 6.5) continue;
          const glow = Math.exp(-d2 / fireflyDenom) * fly.strength * gain;
          r += fly.color[0] * glow;
          g += fly.color[1] * glow;
          b += fly.color[2] * glow;
          w += fly.w * glow;
        }
        break;
      }
      case "snowglobe": {
        let flakeGlow = 0;
        for (const flake of snowflakes) {
          const dx = mx - flake.posM[0];
          const dy = my - flake.posM[1];
          const dz = mz - flake.posM[2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > flakeDenom * 6) continue;
          flakeGlow += Math.exp(-d2 / flakeDenom) * flake.brightness;
        }
        flakeGlow = clamp012(flakeGlow * (0.85 + intensity * 0.4));
        const driftLevel = 0.1 + 0.06 * (0.5 + 0.5 * Math.sin(t * 0.22));
        const snowdrift = smoothstep(driftLevel + 0.06, driftLevel - 0.03, y);
        r = 0.015 + flakeGlow * 0.24;
        g = 0.055 + flakeGlow * 0.44;
        b = 0.17 + flakeGlow * 0.72;
        w = warmBase * 0.2 + flakeGlow * 0.92 + snowdrift * 0.9;
        break;
      }
      case "aurora": {
        const freq = 1 / scale;
        const curtain1 = Math.sin(mx * 5.2 * freq + Math.sin(mz * 4.2 * freq + t * 0.55) * 1.4 - t * 0.72);
        const curtain2 = Math.cos(mz * 5.6 * freq - Math.sin(mx * 3.8 * freq - t * 0.45) * 1.3 + t * 0.58);
        const ribbon = smoothstep(0.12, 0.88, (curtain1 * 0.58 + curtain2 * 0.42) * (0.72 + intensity * 0.4));
        const verticalFade = smoothstep(0.03, 0.22, y) * smoothstep(1, 0.74, y);
        const band = ribbon * verticalFade;
        const hue = 0.34 + y * 0.34 + 0.06 * Math.sin(t * 0.3 + mx * 3);
        const [ar, ag, ab] = hsvToRgb(hue, 0.92, band);
        const star = smoothstep(0.962, 0.996, Math.sin(led.id * 12.9898 + t * 1.4));
        r = ar;
        g = ag;
        b = ab + 0.025 * (1 - band);
        w = warmBase * 0.2 + star * 0.9;
        break;
      }
      case "slicing_torus": {
        const px = mx;
        const py = my - WORLD_H * 0.48;
        const pz = mz;
        const rx = px * cosZ - py * sinZ;
        const ry1 = px * sinZ + py * cosZ;
        const ry = ry1 * cosX - pz * sinX;
        const rz = ry1 * sinX + pz * cosX;
        const majorR = 0.56 * scale;
        const minorR = 0.085 * scale;
        const qx = Math.hypot(rx, rz) - majorR;
        const sdf = Math.hypot(qx, ry) - minorR;
        const thickness = (0.055 + intensity * 0.028) * scale;
        const shell = Math.exp(-Math.pow(sdf / thickness, 2));
        const hue = (0.58 + Math.atan2(rz, rx) / (Math.PI * 2) * 0.35 + t * 0.08) % 1;
        const [tr, tg, tb] = hsvToRgb(hue, 0.9, shell);
        r = tr;
        g = tg;
        b = tb;
        w = warmBase * 0.25 + smoothstep(0.84, 0.99, shell) * 0.48;
        break;
      }
      case "slicing_plane": {
        const signedDist = mx * planeNx + (my - WORLD_H * 0.42) * planeNy + mz * planeNz - planeOffset;
        const laserWidth = 0.074 * scale;
        const edge = Math.exp(-Math.pow(signedDist / laserWidth, 2));
        const trailDist = -signedDist * planeSweepDir;
        const wake = trailDist > 0 ? Math.exp(-trailDist / (0.16 * scale)) * 0.36 * intensity : 0;
        const [pr, pg, pb] = hsvToRgb(planeHue, 0.9, 1);
        const total = clamp012(edge * (0.85 + intensity * 0.35) + wake);
        r = pr * total;
        g = pg * total;
        b = pb * total;
        w = warmBase * 0.15 + Math.pow(edge, 1.8) * 0.88;
        break;
      }
      case "rubiks_cube": {
        const halfSize = 0.86;
        let [lx, ly, lz] = rotate3d(mx, my - WORLD_H * 0.48, mz, t * 0.44, t * 0.31, t * 0.21);
        const maxCoord = Math.max(Math.abs(lx), Math.abs(ly), Math.abs(lz));
        const insideMask = smoothstep(halfSize + 0.05, halfSize - 0.03, maxCoord);
        if (insideMask > 5e-3) {
          const axisCoord = twistAxis === 0 ? lx : twistAxis === 1 ? ly : lz;
          const layerIdx = Math.max(0, Math.min(rubiksN - 1, Math.floor((axisCoord / halfSize + 1) * 0.5 * rubiksN)));
          if (layerIdx === twistLayer && Math.abs(twistAngle) > 1e-3) {
            if (twistAxis === 0) {
              const ny = ly * cosTw - lz * sinTw;
              const nz = ly * sinTw + lz * cosTw;
              ly = ny;
              lz = nz;
            } else if (twistAxis === 1) {
              const nx = lx * cosTw - lz * sinTw;
              const nz = lx * sinTw + lz * cosTw;
              lx = nx;
              lz = nz;
            } else {
              const nx = lx * cosTw - ly * sinTw;
              const ny = lx * sinTw + ly * cosTw;
              lx = nx;
              ly = ny;
            }
          }
          const gx = (lx / halfSize + 1) * 0.5 * rubiksN;
          const gy = (ly / halfSize + 1) * 0.5 * rubiksN;
          const gz = (lz / halfSize + 1) * 0.5 * rubiksN;
          const cx = Math.max(0, Math.min(rubiksN - 1, Math.floor(gx)));
          const cy = Math.max(0, Math.min(rubiksN - 1, Math.floor(gy)));
          const cz = Math.max(0, Math.min(rubiksN - 1, Math.floor(gz)));
          const edgeDist = Math.min(
            Math.min(fract(gx), 1 - fract(gx)),
            Math.min(fract(gy), 1 - fract(gy)),
            Math.min(fract(gz), 1 - fract(gz))
          );
          const groutMask = smoothstep(0.05, 0.13, edgeDist);
          const axAbs = Math.abs(lx);
          const ayAbs = Math.abs(ly);
          const azAbs = Math.abs(lz);
          let faceColorIdx;
          if (axAbs >= ayAbs && axAbs >= azAbs) {
            faceColorIdx = lx >= 0 ? 0 : 1;
          } else if (ayAbs >= axAbs && ayAbs >= azAbs) {
            faceColorIdx = ly >= 0 ? 5 : 2;
          } else {
            faceColorIdx = lz >= 0 ? 4 : 3;
          }
          const stickerIdx = (faceColorIdx + ((cx + cy * 2 + cz * 3) % 3 === 0 ? 0 : (cx + cy + cz) % 6)) % 6;
          const [cr, cg, cb, cw] = RUBIKS_COLORS[stickerIdx];
          const mask = insideMask * groutMask * (0.75 + intensity * 0.35);
          r = cr * mask;
          g = cg * mask;
          b = cb * mask;
          w = warmBase * 0.12 + cw * mask;
        } else {
          w = warmBase * 0.12;
        }
        break;
      }
      case "dna_helix": {
        const turns = 2.5;
        const spin = t * 0.85;
        const a1 = y * Math.PI * 2 * turns + spin;
        const a2 = a1 + Math.PI;
        const hr = coneRadiusAtY(y) * 0.84 * WORLD_R;
        const d1 = Math.hypot(mx - Math.cos(a1) * hr, mz - Math.sin(a1) * hr);
        const d2 = Math.hypot(mx - Math.cos(a2) * hr, mz - Math.sin(a2) * hr);
        const strandR = 0.085 * scale;
        const s1 = Math.exp(-(d1 * d1) / (strandR * strandR));
        const s2 = Math.exp(-(d2 * d2) / (strandR * strandR));
        const rungStep = 0.18;
        const rungY = Math.round(my / rungStep) * rungStep;
        const rungYNorm = clamp012(rungY / WORLD_H);
        const ra1 = rungYNorm * Math.PI * 2 * turns + spin;
        const rhr = coneRadiusAtY(rungYNorm) * 0.84 * WORLD_R;
        const pA = [Math.cos(ra1) * rhr, rungY, Math.sin(ra1) * rhr];
        const pB = [-pA[0], rungY, -pA[2]];
        const dRung = distPointToSegment3d(posM, pA, pB);
        const rungR = 0.052 * scale;
        const rung = Math.exp(-(dRung * dRung) / (rungR * rungR)) * 0.85;
        const gain = 0.8 + intensity * 0.35;
        r = (s1 * 0.05 + s2 * 1 + rung * 0.65) * gain;
        g = (s1 * 0.82 + s2 * 0.14 + rung * 0.52) * gain;
        b = (s1 * 1 + s2 * 0.56 + rung * 0.12) * gain;
        w = warmBase * 0.14 + rung * 0.85 + Math.max(s1, s2) * 0.2;
        break;
      }
      case "wave_interference": {
        const k = 13.5 / scale;
        let waveSum = 0;
        for (const em of waveEmitters) {
          const d = Math.hypot(mx - em[0], my - em[1], mz - em[2]);
          waveSum += Math.sin(d * k - t * 3.8);
        }
        const norm = waveSum / waveEmitters.length;
        const crest = smoothstep(0.28 - intensity * 0.12, 0.9, norm);
        const nodeFlash = smoothstep(0.74, 0.98, norm);
        const hue = (0.54 + y * 0.24 + norm * 0.12 + t * 0.03) % 1;
        const [wr, wg, wb] = hsvToRgb(hue, 0.9, crest);
        r = wr;
        g = wg;
        b = wb;
        w = warmBase * 0.14 + nodeFlash * 0.92;
        break;
      }
      case "gyroscope": {
        const px = mx;
        const py = my - WORLD_H * 0.42;
        const pz = mz;
        const tube = 0.078 * scale;
        const [r1x, r1y, r1z] = rotate3d(px, py, pz, t * 0.72, t * 0.34, 0.2);
        const sdf1 = Math.hypot(Math.hypot(r1x, r1z) - 0.58, r1y);
        const g1 = Math.exp(-Math.pow(sdf1 / tube, 2));
        const glint1 = g1 * Math.pow(Math.max(0, Math.cos(Math.atan2(r1z, r1x) * 4)), 8);
        const [r2x, r2y, r2z] = rotate3d(px, py, pz, t * 0.41 + 1.1, t * 0.98, t * 0.52);
        const sdf2 = Math.hypot(Math.hypot(r2x, r2y) - 0.44, r2z);
        const g2 = Math.exp(-Math.pow(sdf2 / tube, 2));
        const [r3x, r3y, r3z] = rotate3d(px, py, pz, t * 1.28, t * 0.63, t * 0.85);
        const sdf3 = Math.hypot(Math.hypot(r3y, r3z) - 0.31, r3x);
        const g3 = Math.exp(-Math.pow(sdf3 / (tube * 0.95), 2));
        const coreD = Math.hypot(px, py, pz);
        const core = Math.exp(-Math.pow(coreD / (0.16 * scale), 2)) * (0.55 + 0.35 * Math.sin(t * 2.4));
        const gain = 0.85 + intensity * 0.35;
        r = (g1 * 0.05 + g2 * 1 + g3 * 0.92 + core * 0.4) * gain;
        g = (g1 * 0.82 + g2 * 0.62 + g3 * 0.12 + core * 0.32) * gain;
        b = (g1 * 1 + g2 * 0.08 + g3 * 0.96 + core * 0.15) * gain;
        w = warmBase * 0.12 + glint1 * 0.85 + core * 0.9 + g2 * 0.28;
        break;
      }
      case "laser_pinball": {
        const beamR = 0.115 * scale;
        let beamEnergy = 0;
        let oldestWeight = 0;
        for (const seg of laserTrace.segments) {
          const d = distPointToSegment3d(posM, seg.start, seg.end);
          if (d > beamR * 3) continue;
          const fade = Math.pow(1 - seg.age, 1.35);
          const contrib = Math.exp(-(d * d) / (beamR * beamR)) * fade;
          if (contrib > beamEnergy) {
            beamEnergy = contrib;
            oldestWeight = seg.age;
          }
        }
        const headD = Math.hypot(
          mx - laserTrace.head[0],
          my - laserTrace.head[1],
          mz - laserTrace.head[2]
        );
        const headGlow = Math.exp(-(headD * headD) / Math.pow(0.145 * scale, 2));
        let spark = 0;
        for (const imp of laserTrace.impacts) {
          if (imp.age > 0.55) continue;
          const id = Math.hypot(mx - imp.pos[0], my - imp.pos[1], mz - imp.pos[2]);
          if (id > 0.35) continue;
          const sFade = 1 - imp.age / 0.55;
          spark = Math.max(spark, Math.exp(-(id * id) / Math.pow(0.14 * scale, 2)) * sFade);
        }
        const hue = (0.52 + oldestWeight * 0.34 + t * 0.05) % 1;
        const [lr, lg, lb] = hsvToRgb(hue, 0.92, clamp012(beamEnergy * (0.9 + intensity * 0.35)));
        r = lr + headGlow * 0.65 + spark * 0.55;
        g = lg + headGlow * 0.45 + spark * 0.45;
        b = lb + headGlow * 0.35 + spark * 0.2;
        w = warmBase * 0.1 + headGlow * 1 + spark * 0.95 + Math.pow(beamEnergy, 2.2) * 0.35;
        break;
      }
      case "wireframe_poly": {
        const edgeR = 0.092 * scale;
        let minEdgeD = 999;
        for (const [aIdx, bIdx] of icoMesh.edges) {
          const d = distPointToSegment3d(posM, icoVertsWorld[aIdx], icoVertsWorld[bIdx]);
          if (d < minEdgeD) minEdgeD = d;
        }
        const edgeGlow = Math.exp(-(minEdgeD * minEdgeD) / (edgeR * edgeR));
        let minVertD = 999;
        for (const v of icoVertsWorld) {
          const d = Math.hypot(mx - v[0], my - v[1], mz - v[2]);
          if (d < minVertD) minVertD = d;
        }
        const vertGlow = Math.exp(-(minVertD * minVertD) / Math.pow(0.115 * scale, 2));
        const hue = (0.42 + y * 0.22 + t * 0.04) % 1;
        const [er, eg, eb] = hsvToRgb(hue, 0.9, clamp012(edgeGlow * (0.85 + intensity * 0.35)));
        r = er + vertGlow * 0.5;
        g = eg + vertGlow * 0.42;
        b = eb + vertGlow * 0.25;
        w = warmBase * 0.12 + vertGlow * 1 + Math.pow(edgeGlow, 2.2) * 0.22;
        break;
      }
      case "tesseract_4d": {
        const edgeR = 0.095 * scale;
        let bestGlow = 0;
        let bestWDepth = 0.5;
        for (const [aIdx, bIdx] of tessRaw.edges) {
          const d = distPointToSegment3d(posM, tessVertsWorld[aIdx], tessVertsWorld[bIdx]);
          if (d > edgeR * 3) continue;
          const gVal = Math.exp(-(d * d) / (edgeR * edgeR));
          if (gVal > bestGlow) {
            bestGlow = gVal;
            bestWDepth = 0.5 * (tessRaw.wDepths[aIdx] + tessRaw.wDepths[bIdx]);
          }
        }
        let vertGlow = 0;
        for (let i = 0; i < tessVertsWorld.length; i++) {
          const v = tessVertsWorld[i];
          const d = Math.hypot(mx - v[0], my - v[1], mz - v[2]);
          if (d > 0.28) continue;
          const vg = Math.exp(-(d * d) / Math.pow(0.11 * scale, 2)) * (0.55 + 0.45 * tessRaw.wDepths[i]);
          if (vg > vertGlow) vertGlow = vg;
        }
        const hue = (0.76 - bestWDepth * 0.62 + 1) % 1;
        const [tr, tg, tb] = hsvToRgb(hue, 0.92, clamp012(bestGlow * (0.85 + intensity * 0.35)));
        r = tr + vertGlow * 0.55;
        g = tg + vertGlow * 0.45;
        b = tb + vertGlow * 0.3;
        w = warmBase * 0.12 + vertGlow * 0.95 + bestGlow * bestWDepth * 0.35;
        break;
      }
      case "game_of_life": {
        const cell = lifeState.grid.sampleAt(led.position, lifeState.blend, scale);
        const liveEnergy = clamp012(cell.alive * (0.75 + intensity * 0.4));
        const hue = 0.36 + cell.age * 0.3;
        const [lr, lg, lb] = hsvToRgb(hue, 0.88, liveEnergy);
        const ember = cell.trail * 0.45 * intensity;
        r = lr + ember * 0.95;
        g = lg + ember * 0.24;
        b = lb + ember * 0.08;
        w = warmBase * 0.2 + cell.born * 0.92 + liveEnergy * 0.14;
        break;
      }
      case "warm_living": {
        const twinkle = 0.76 + 0.24 * Math.sin(t * 1.9 + led.id * 1.73);
        w = (0.52 + warmBase * 0.48) * twinkle;
        const eventCycle = t % 9;
        if (eventCycle < 3.5) {
          const p = eventCycle / 3.5;
          const sy = 1 - p;
          const sTheta = p * Math.PI * 6;
          const sR = coneRadiusAtY(sy) * 0.95;
          const d = Math.hypot(
            mx - Math.cos(sTheta) * sR * WORLD_R,
            my - sy * WORLD_H,
            mz - Math.sin(sTheta) * sR * WORLD_R
          );
          const cometR = 0.13 * scale;
          const comet = Math.exp(-(d * d) / (cometR * cometR)) * intensity;
          r = comet * 1;
          g = comet * 0.62;
          b = comet * 0.1;
          w += comet * 0.65;
        } else if (eventCycle > 5 && eventCycle < 8.2) {
          const p = (eventCycle - 5) / 3.2;
          const waveY = 1.05 - p * 1.15;
          const band = Math.exp(-Math.pow((y - waveY) / (0.075 * scale), 2)) * intensity;
          r = band * 0.95;
          g = band * 0.36;
          b = band * 0.05;
          w += band * 0.28;
        }
        break;
      }
      case "storm": {
        const cloudNoise = 0.5 + 0.5 * Math.sin(mx * 4.8 + t * 0.45 + Math.cos(mz * 4.4 - t * 0.35));
        const upperMask = smoothstep(0.55, 0.94, y);
        r = 5e-3 + upperMask * cloudNoise * 0.025;
        g = 0.015 + upperMask * cloudNoise * 0.065;
        b = 0.045 + upperMask * cloudNoise * 0.22;
        w = warmBase * 0.06;
        const theta = Math.atan2(z, x);
        const horizR = Math.hypot(mx, mz);
        let beadGlow = 0;
        let trailGlow = 0;
        for (const drop of rainStreaks) {
          const dy = my - drop.yM;
          if (dy < -0.14 * scale || dy > 0.48 * scale) continue;
          const trailYNorm = clamp012(my / WORLD_H);
          const dropYNorm = clamp012(drop.yM / WORLD_H);
          const trailAngle = drop.angle + 0.085 * (Math.sin(trailYNorm * 13 + drop.wigglePhase) - Math.sin(dropYNorm * 13 + drop.wigglePhase));
          let dAngle = Math.abs(theta - trailAngle) % (Math.PI * 2);
          if (dAngle > Math.PI) dAngle = Math.PI * 2 - dAngle;
          const arcDistM = dAngle * horizR;
          const headR = 0.056 * scale;
          beadGlow += Math.exp(-(arcDistM * arcDistM + dy * dy) / (headR * headR)) * drop.brightness;
          if (dy > 0) {
            const trailW = 0.042 * scale;
            const trailH = 0.26 * scale;
            trailGlow += Math.exp(-(arcDistM * arcDistM) / (trailW * trailW) - dy * dy / (trailH * trailH)) * drop.brightness * 0.42;
          }
        }
        const bead = clamp012(beadGlow * (0.85 + intensity * 0.35));
        const trail = clamp012(trailGlow * (0.75 + intensity * 0.35));
        r += bead * 0.16 + trail * 0.04;
        g += bead * 0.56 + trail * 0.28;
        b += bead * 0.96 + trail * 0.65;
        w += bead * 0.48 + trail * 0.08;
        if (lightning.boltPower > 0.01) {
          const sheet = lightning.sheetFlash * (0.32 + 0.58 * upperMask + 0.2 * cloudNoise);
          r += sheet * 0.35;
          g += sheet * 0.52;
          b += sheet * 0.95;
          w += sheet * 0.68;
          if (y >= lightning.boltFrontY) {
            const boltR = coneRadiusAtY(y) * 0.88 * WORLD_R;
            const boltX = Math.cos(lightning.boltAngle) * boltR + Math.sin(my * 12.5 + lightning.boltAngle) * 0.085;
            const boltZ = Math.sin(lightning.boltAngle) * boltR + Math.cos(my * 14.5 + lightning.boltAngle) * 0.085;
            const distBolt = Math.hypot(mx - boltX, mz - boltZ);
            const boltWidth = 0.11 * scale;
            let bolt = Math.exp(-(distBolt * distBolt) / (boltWidth * boltWidth));
            if (y < 0.66) {
              const forkT = (0.66 - y) / 0.66;
              const fAng = lightning.boltAngle + (lightning.forkAngle - lightning.boltAngle) * forkT;
              const forkX = Math.cos(fAng) * boltR + Math.sin(my * 16 + fAng) * 0.06;
              const forkZ = Math.sin(fAng) * boltR + Math.cos(my * 18 + fAng) * 0.06;
              const distFork = Math.hypot(mx - forkX, mz - forkZ);
              const forkWidth = 0.085 * scale;
              bolt = Math.max(bolt, Math.exp(-(distFork * distFork) / (forkWidth * forkWidth)) * 0.85);
            }
            const strike = bolt * lightning.boltPower;
            r += strike * 0.55;
            g += strike * 0.72;
            b += strike * 1;
            w += strike * 1;
          }
        }
        break;
      }
      case "channel_test": {
        w = 0;
        if (y < 0.25) {
          r = 1;
        } else if (y < 0.5) {
          g = 1;
        } else if (y < 0.75) {
          b = 1;
        } else {
          w = 1;
        }
        break;
      }
    }
    if (palette !== "scene_default" && scene !== "channel_test") {
      const spatialPhase = fract(y * 0.72 + (Math.atan2(z, x) / (Math.PI * 2) + 0.5) * 0.28 + t * 0.03);
      [r, g, b, w] = applyPaletteToRgbw([r, g, b, w], palette, spatialPhase, warmBase * 0.45);
    }
    if (fireworks.length > 0) {
      const [fr, fg, fb, fw] = sampleFireworksOverlay(posM, timeSec, fireworks, scale);
      r += fr;
      g += fg;
      b += fb;
      w += fw;
    }
    return [
      clamp012(r * brightness),
      clamp012(g * brightness),
      clamp012(b * brightness),
      clamp012(w * brightness)
    ];
  });
}

// src/tree/tapoSync.ts
var SCENE_NATIVE_BACKDROPS = {
  metaballs: [
    [1, 0.24, 0.04, 0],
    [1, 0.56, 0.05, 0.1],
    [0.88, 0.08, 0.42, 0],
    [0.45, 0.12, 0.95, 0]
  ],
  lighthouse: [
    [0.12, 0.08, 0.02, 0.92],
    [0.05, 0.65, 0.95, 0.05],
    [0.95, 0.42, 0.08, 0.15]
  ],
  fireflies: [
    [0.85, 0.72, 0.06, 0.25],
    [0.14, 0.55, 0.18, 0.1],
    [0.24, 0.16, 0.03, 0.85]
  ],
  snowglobe: [
    [0.04, 0.35, 0.95, 0.1],
    [0.18, 0.55, 1, 0.45],
    [0.12, 0.24, 0.65, 0.8]
  ],
  aurora: [
    [0, 0.95, 0.38, 0],
    [0, 0.78, 0.95, 0],
    [0.52, 0.12, 0.98, 0]
  ],
  slicing_plane: [
    [0, 0.82, 1, 0.05],
    [0.05, 0.92, 0.45, 0],
    [0.95, 0.15, 0.62, 0.05]
  ],
  rubiks_cube: [
    [1, 0.06, 0.06, 0],
    [1, 0.68, 0.02, 0.05],
    [0.04, 0.92, 0.22, 0],
    [0.06, 0.3, 1, 0]
  ],
  dna_helix: [
    [0.05, 0.82, 1, 0.05],
    [1, 0.14, 0.55, 0.05],
    [0.35, 0.22, 0.04, 0.85]
  ],
  wave_interference: [
    [0.02, 0.68, 1, 0],
    [0.36, 0.2, 1, 0],
    [0.14, 0.55, 0.88, 0.45]
  ],
  gyroscope: [
    [0.05, 0.82, 1, 0],
    [1, 0.6, 0.05, 0.18],
    [0.9, 0.12, 0.95, 0]
  ],
  laser_pinball: [
    [0, 0.88, 1, 0.05],
    [0.85, 0.1, 0.95, 0],
    [0.2, 0.14, 0.65, 0.2]
  ],
  wireframe_poly: [
    [0.02, 0.92, 0.52, 0],
    [0.05, 0.72, 1, 0.1],
    [0.18, 0.14, 0.04, 0.88]
  ],
  tesseract_4d: [
    [0.52, 0.08, 1, 0],
    [0.04, 0.78, 1, 0],
    [1, 0.68, 0.06, 0.2]
  ],
  slicing_torus: [
    [0.08, 0.62, 1, 0],
    [0.58, 0.12, 1, 0],
    [0.15, 0.88, 0.75, 0.15]
  ],
  game_of_life: [
    [0.04, 0.95, 0.42, 0],
    [0, 0.72, 0.95, 0],
    [0.24, 0.16, 0.88, 0]
  ],
  warm_living: [
    [0.08, 0.04, 0.01, 1],
    [0.45, 0.22, 0.02, 0.88],
    [0.92, 0.46, 0.04, 0.35]
  ],
  storm: [
    [0.02, 0.1, 0.55, 0],
    [0.05, 0.28, 0.82, 0.05],
    [0.03, 0.14, 0.42, 0]
  ],
  channel_test: [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1]
  ]
};
function clampInt(v, min, max) {
  return Math.max(min, Math.min(max, Math.round(v)));
}
function rgbwToTapoHsb([r, g, b, w], brightnessPct) {
  const rgbMax = Math.max(r, g, b);
  const rgbWeight = Math.min(1, rgbMax * 1.5);
  const ur = r + w * 1;
  const ug = g + w * (0.78 + 0.22 * rgbWeight);
  const ub = b + w * (0.44 + 0.56 * rgbWeight);
  const max = Math.max(ur, ug, ub);
  const min = Math.min(ur, ug, ub);
  const delta = max - min;
  let hDeg = 32;
  let satPct = 28;
  if (max > 1e-4 && delta > 1e-4) {
    let h = 0;
    if (max === ur) {
      h = (ug - ub) / delta % 6;
    } else if (max === ug) {
      h = (ub - ur) / delta + 2;
    } else {
      h = (ur - ug) / delta + 4;
    }
    hDeg = (h * 60 % 360 + 360) % 360;
    satPct = delta / max * 100;
  }
  return [clampInt(hDeg, 0, 359), clampInt(satPct, 0, 100), clampInt(brightnessPct, 1, 100)];
}
function buildTapoStripEffect(scene, palette, backdropBrightnessPct = 45) {
  const clampedBright = clampInt(backdropBrightnessPct, 5, 100);
  const palDef = getPaletteDefinition(palette);
  const stops = palette !== "scene_default" && palDef.stops.length > 0 ? palDef.stops : SCENE_NATIVE_BACKDROPS[scene] ?? SCENE_NATIVE_BACKDROPS.warm_living;
  const hsbStops = stops.map((c, idx) => {
    const subtleScale = idx % 2 === 0 ? 1 : 0.82;
    return rgbwToTapoHsb(c, Math.max(10, Math.round(clampedBright * subtleScale)));
  });
  const useRandomAmbient = scene === "storm" || scene === "fireflies" || scene === "warm_living" || scene === "snowglobe";
  if (useRandomAmbient) {
    const effectiveBright = scene === "storm" ? Math.max(12, Math.round(clampedBright * 0.72)) : clampedBright;
    const hues = hsbStops.map((s) => s[0]);
    const minH = Math.min(...hues);
    const maxH = Math.max(...hues);
    const hueSpan = maxH - minH;
    const hueRange = hueSpan <= 110 ? [minH, Math.max(minH + 6, maxH)] : [Math.max(0, hues[0] - 18), Math.min(359, hues[0] + 18)];
    const sats = hsbStops.map((s) => s[1]);
    const minS = Math.max(12, Math.min(...sats));
    const maxS = Math.min(100, Math.max(minS + 8, Math.max(...sats)));
    return {
      service: "random_effect",
      summary: `${palette === "scene_default" ? scene : palDef.label} (gentle shimmer @ ${effectiveBright}%)`,
      data: {
        init_states: hsbStops[0],
        backgrounds: hsbStops,
        brightness: effectiveBright,
        hue_range: hueRange,
        saturation_range: [minS, maxS],
        brightness_range: [Math.max(8, Math.round(effectiveBright * 0.45)), effectiveBright],
        transition_range: [2200, 4800],
        fadeoff: 2200,
        duration: 400
      }
    };
  }
  return {
    service: "sequence_effect",
    summary: `${palette === "scene_default" ? scene : palDef.label} (wave @ ${clampedBright}%)`,
    data: {
      sequence: hsbStops,
      brightness: clampedBright,
      spread: 16,
      transition: 900,
      duration: 0,
      direction: 4,
      repeat_times: 0
    }
  };
}

// src/tree/twinklyProtocol.ts
var TWINKLY_V3_MAX_PAYLOAD = 900;
function toByte(v) {
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}
function encodeRgbwFrameBytes(colors, byteOrder) {
  const out = new Uint8Array(colors.length * 4);
  for (let i = 0; i < colors.length; i++) {
    const [r, g, b, w] = colors[i];
    const base = i * 4;
    if (byteOrder === "WRGB") {
      out[base] = toByte(w);
      out[base + 1] = toByte(r);
      out[base + 2] = toByte(g);
      out[base + 3] = toByte(b);
    } else {
      out[base] = toByte(r);
      out[base + 1] = toByte(g);
      out[base + 2] = toByte(b);
      out[base + 3] = toByte(w);
    }
  }
  return out;
}
function buildTwinklyUdpV3Packets(frameBytes, rawAuthToken8) {
  if (rawAuthToken8.length !== 8) {
    throw new Error(`Twinkly UDP v3 expects an 8-byte auth token, got ${rawAuthToken8.length}`);
  }
  const packets = [];
  let fragmentIdx = 0;
  for (let offset = 0; offset < frameBytes.length; offset += TWINKLY_V3_MAX_PAYLOAD) {
    const chunkLen = Math.min(TWINKLY_V3_MAX_PAYLOAD, frameBytes.length - offset);
    const pkt = new Uint8Array(12 + chunkLen);
    pkt[0] = 3;
    pkt.set(rawAuthToken8, 1);
    pkt[9] = 0;
    pkt[10] = 0;
    pkt[11] = fragmentIdx & 255;
    pkt.set(frameBytes.subarray(offset, offset + chunkLen), 12);
    packets.push(pkt);
    fragmentIdx += 1;
  }
  return packets;
}

// src/tree/types.ts
var DEFAULT_TREE_PARAMS = {
  scene: "metaballs",
  palette: "scene_default",
  speed: 1,
  brightness: 0.92,
  warmBase: 0.04,
  intensity: 0.85,
  scale: 1
};

// src/daemon/haState.ts
var HA_TREE_ENTITIES = {
  enabled: "input_boolean.tree_enabled",
  scene: "input_select.tree_scene",
  palette: "input_select.tree_palette",
  brightness: "input_number.tree_brightness",
  speed: "input_number.tree_speed",
  scale: "input_number.tree_scale",
  syncParis: "input_boolean.tree_sync_paris",
  parisBrightness: "input_number.tree_paris_brightness",
  firework: "input_button.tree_firework"
};
var SCENE_OPTIONS = [
  { id: "metaballs", label: "Lava-Lamp Metaballs" },
  { id: "warm_living", label: "Living Warm-White" },
  { id: "aurora", label: "Northern Lights" },
  { id: "fireflies", label: "Swarming Fireflies" },
  { id: "snowglobe", label: "3D Snowglobe" },
  { id: "storm", label: "Thunderstorm & Rain" },
  { id: "lighthouse", label: "Interior Lighthouse" },
  { id: "slicing_plane", label: "Conic Section Laser Plane" },
  { id: "rubiks_cube", label: "Twisting Rubik's Cube" },
  { id: "dna_helix", label: "3D Double Helix" },
  { id: "wave_interference", label: "3D Wave Interference" },
  { id: "gyroscope", label: "Nested Gyroscope" },
  { id: "laser_pinball", label: "Mirror-Cone Laser" },
  { id: "wireframe_poly", label: "Wireframe Icosahedron" },
  { id: "tesseract_4d", label: "4D Rotating Hypercube" },
  { id: "slicing_torus", label: "Rotating Torus Slice" },
  { id: "game_of_life", label: "Conway's Game of Life" }
];
var PALETTE_OPTIONS = [
  { id: "scene_default", label: "Scene Default" },
  { id: "christmas_classic", label: "Classic Christmas" },
  { id: "candy_cane", label: "Candy Cane" },
  { id: "champagne_gold", label: "Champagne & Gold" },
  { id: "nordic_ice", label: "Nordic Ice" },
  { id: "ember_hearth", label: "Hearth & Ember" },
  { id: "forest_fairy", label: "Enchanted Forest" },
  { id: "cyber_neon", label: "Cyber Neon" },
  { id: "rainbow_prism", label: "Full Prism Rainbow" }
];
var SCENE_BY_LABEL = new Map(SCENE_OPTIONS.map((o) => [o.label, o.id]));
var SCENE_BY_ID = new Set(SCENE_OPTIONS.map((o) => o.id));
var PALETTE_BY_LABEL = new Map(PALETTE_OPTIONS.map((o) => [o.label, o.id]));
var PALETTE_BY_ID2 = new Set(PALETTE_OPTIONS.map((o) => o.id));
function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
function parseNumber(raw, fallback) {
  if (raw === void 0 || raw === "unknown" || raw === "unavailable") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function parseHaStatesToDaemonState(states) {
  const enabled = states[HA_TREE_ENTITIES.enabled] === "on";
  const syncParis = states[HA_TREE_ENTITIES.syncParis] === "on";
  const rawScene = states[HA_TREE_ENTITIES.scene] ?? "";
  const scene = SCENE_BY_LABEL.get(rawScene) ?? (SCENE_BY_ID.has(rawScene) ? rawScene : DEFAULT_TREE_PARAMS.scene);
  const rawPalette = states[HA_TREE_ENTITIES.palette] ?? "";
  const palette = PALETTE_BY_LABEL.get(rawPalette) ?? (PALETTE_BY_ID2.has(rawPalette) ? rawPalette : DEFAULT_TREE_PARAMS.palette);
  const brightnessPct = clamp(parseNumber(states[HA_TREE_ENTITIES.brightness], 90), 5, 100);
  const speed = clamp(parseNumber(states[HA_TREE_ENTITIES.speed], DEFAULT_TREE_PARAMS.speed), 0.15, 2.5);
  const scale = clamp(parseNumber(states[HA_TREE_ENTITIES.scale], DEFAULT_TREE_PARAMS.scale), 0.4, 2);
  const parisBrightnessPct = Math.round(
    clamp(parseNumber(states[HA_TREE_ENTITIES.parisBrightness], 45), 5, 100)
  );
  const rawFw = states[HA_TREE_ENTITIES.firework];
  const fireworkStamp = rawFw && rawFw !== "unknown" && rawFw !== "unavailable" ? rawFw : null;
  return {
    enabled,
    syncParis,
    parisBrightnessPct,
    renderParams: {
      ...DEFAULT_TREE_PARAMS,
      scene,
      palette,
      brightness: brightnessPct / 100,
      speed,
      scale
    },
    fireworkStamp
  };
}
export {
  HA_TREE_ENTITIES,
  PALETTE_OPTIONS,
  SCENE_OPTIONS,
  buildTapoStripEffect,
  buildTwinklyUdpV3Packets,
  encodeRgbwFrameBytes,
  evaluateTreeFrame,
  generateConicalTreeLayout,
  parseHaStatesToDaemonState,
  parseTwinklyLayout,
  seedGameOfLifeAtCoord
};
