import { recordAttempt, recordScore, getStat } from '../profile';
import { refreshIcons } from '../icons';
import { sfx } from '../sound';

const PROGRESS_KEY = 'road-arcade:bounce-level';
const LIVES_KEY = 'road-arcade:bounce-lives';

// ---- classic Bounce palette ----
const C_BG = '#bfe6f5';
const C_BRICK = '#d6381c';
const C_BRICK_LIGHT = '#ef6a4f';
const C_BRICK_DARK = '#9c1c0c';
const C_SPIKE = '#2f63b8';
const C_SPIKE_DARK = '#173a78';
const C_RING = '#f4b423';
const C_BALL = '#e23b1e';
const C_BALL_HI = '#ff9a82';
const C_DOOR = '#7a4a12';

const C_SPRING = '#f4b423';
const C_SPRING_DARK = '#a8740a';

const VIEW_ROWS = 9; // rows visible -> sets tile scale
const BALL_RADIUS = 0.34;
const GRAVITY = 16;
const MOVE_SPEED = 4.7;
const JUMP_VELOCITY = 7.9; // normal jump (~2 tiles)
const SPRING_VELOCITY = 12.4; // springboard launch (~4.5 tiles -> reach upper tiers)
const LEVEL_COUNT = 50;
const MAX_LIVES = 5;

interface Point {
  x: number;
  y: number;
}
interface Ring {
  x: number;
  y: number;
  r: number;
}
interface Spike {
  c: number;
  row: number;
}
interface Spring {
  c: number;
  row: number; // top surface row the spring sits on
}
interface Arrow {
  x: number;
  y: number;
  dir: 'up' | 'down';
}

interface LevelData {
  rows: number;
  width: number;
  wall: Uint8Array;
  door: Int16Array;
  doorCount: number;
  spikes: Spike[];
  springs: Spring[];
  springSet: Set<number>; // tileKey (row*width+col) of supporting tiles with a spring
  arrows: Arrow[];
  keys: Point[];
  rings: Ring[];
  start: Point;
  exit: { x: number; y: number; r: number };
}

function rng(seed: number) {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

// Multi-tier maze: several FULL horizontal floors stacked vertically (up to 2 above
// and 2 below the start floor). Go UP via a springboard that launches through a hole
// in the floor above; go DOWN by dropping through a hole in the current floor. Arrows
// mark where a floor exists above/below. Rings are spread over every floor, so the
// player must explore up and down to collect them all and open the exit.
const TIER_GAP = 4; // rows between adjacent floor surfaces

function buildLevel(n: number): LevelData {
  const rand = rng(n + 1);
  const tiers = Math.min(5, 3 + Math.floor(n / 16)); // 3..5 full floors
  const width = Math.min(34, 18 + Math.floor(n / 2));
  const topFloor = 3;
  const floorRow: number[] = [];
  for (let i = 0; i < tiers; i++) floorRow.push(topFloor + i * TIER_GAP);
  const rows = floorRow[tiers - 1] + 2;
  const startTier = Math.floor(tiers / 2);
  const exitTier = 0; // top floor -> must climb to finish
  const spikeChance = n < 2 ? 0 : n < 10 ? 0.5 : 0.8;

  const wall = new Uint8Array(rows * width).fill(0);
  const door = new Int16Array(rows * width).fill(-1);
  const idx = (r: number, c: number) => r * width + c;

  // solid full floors
  for (let i = 0; i < tiers; i++) {
    for (let c = 0; c < width; c++) wall[idx(floorRow[i], c)] = 1;
  }
  // thick ground below the bottom floor + side borders + a ceiling line
  for (let c = 0; c < width; c++) {
    for (let r = floorRow[tiers - 1] + 1; r < rows; r++) wall[idx(r, c)] = 1;
    wall[idx(0, c)] = 1;
  }
  for (let r = 0; r < rows; r++) {
    wall[idx(r, 0)] = 1;
    wall[idx(r, width - 1)] = 1;
  }

  const springs: Spring[] = [];
  const springSet = new Set<number>();
  const arrows: Arrow[] = [];
  const spikes: Spike[] = [];
  const rings: Ring[] = [];

  const punchHole = (row: number, c: number, w: number) => {
    for (let i = 0; i < w; i++) {
      if (c + i > 0 && c + i < width - 1) wall[idx(row, c + i)] = 0;
    }
  };

  // connect each adjacent pair of floors with a DOWN hole and an UP spring.
  // The spring placed in one iteration sits on `lower`, which becomes the next
  // iteration's `upper` floor. So each iteration must keep its holes clear of the
  // spring column already sitting on that floor — otherwise the hole either strands
  // the spring in mid-air (no support tile) or seals the passage the ball below
  // launches up through. `springCol` carries that column down between iterations.
  const pickCol = () => 3 + Math.floor(rand() * (width - 8));
  let springCol = -100; // spring column resting on the current `upper` floor (none yet)
  for (let i = 0; i < tiers - 1; i++) {
    const upper = floorRow[i];
    const lower = floorRow[i + 1];
    // a 2-wide hole starting at c must not overlap the spring tile on this floor
    const clearsSpring = (c: number) => c !== springCol && c + 1 !== springCol;

    // down hole in the upper floor (drop to the lower floor)
    let cDown = pickCol();
    for (let g = 0; g < 24 && !clearsSpring(cDown); g++) cDown = pickCol();
    punchHole(upper, cDown, 2);
    arrows.push({ x: cDown + 1, y: upper - 1.2, dir: 'down' });

    // up spring on the lower floor + hole above it in the upper floor
    let cUp = pickCol();
    for (let g = 0; g < 24 && (Math.abs(cUp - cDown) < 3 || !clearsSpring(cUp)); g++) cUp = pickCol();
    punchHole(upper, cUp, 2);
    springs.push({ c: cUp, row: lower });
    springSet.add(lower * width + cUp);
    arrows.push({ x: cUp + 0.5, y: lower - 1.4, dir: 'up' });

    springCol = cUp; // this spring rests on `lower` = next iteration's `upper` floor
  }

  // per-floor content: rings + spike obstacles
  for (let i = 0; i < tiers; i++) {
    const fr = floorRow[i];
    const ringCount = 1 + (rand() < 0.6 ? 1 : 0);
    for (let k = 0; k < ringCount; k++) {
      const rc = 2 + Math.floor(rand() * (width - 4));
      if (wall[idx(fr, rc)] === 0) continue; // skip over holes
      rings.push({ x: rc + 0.5, y: fr - (rand() < 0.5 ? 0.7 : 1.3), r: 0.46 });
    }
    if (spikeChance > 0 && rand() < spikeChance) {
      // a spike must sit on a solid tile that isn't already occupied by a spring,
      // otherwise the two render on the same tile
      let sc = 3 + Math.floor(rand() * (width - 6));
      for (let g = 0; g < 16 && (wall[idx(fr, sc)] === 0 || springSet.has(idx(fr, sc))); g++) {
        sc = 3 + Math.floor(rand() * (width - 6));
      }
      if (wall[idx(fr, sc)] === 1 && !springSet.has(idx(fr, sc))) spikes.push({ c: sc, row: fr - 1 });
    }
  }
  // guarantee at least 3 rings
  while (rings.length < 3) {
    const i = Math.floor(rand() * tiers);
    const fr = floorRow[i];
    const rc = 2 + Math.floor(rand() * (width - 4));
    if (wall[idx(fr, rc)] === 1) rings.push({ x: rc + 0.5, y: fr - 0.7, r: 0.46 });
  }

  return {
    rows,
    width,
    wall,
    door,
    doorCount: 0,
    spikes,
    springs,
    springSet,
    arrows,
    keys: [],
    rings,
    start: { x: 1.6, y: floorRow[startTier] - BALL_RADIUS - 0.02 },
    exit: { x: width - 2.5, y: floorRow[exitTier] - 0.8, r: 0.6 },
  };
}

const LEVELS: LevelData[] = Array.from({ length: LEVEL_COUNT }, (_, i) => buildLevel(i));

function circleRectHit(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): { nx: number; ny: number; pen: number } | null {
  const closestX = Math.max(rx, Math.min(cx, rx + rw));
  const closestY = Math.max(ry, Math.min(cy, ry + rh));
  const dx = cx - closestX;
  const dy = cy - closestY;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return null;
  const d = Math.sqrt(d2) || 0.0001;
  return { nx: dx / d, ny: dy / d, pen: r - d };
}

interface BounceStatus {
  level: number;
  lives: number;
  keys: number;
  rings: number;
  totalRings: number;
}

export class BounceGame {
  private levelIndex = 0;
  private level: LevelData = LEVELS[0];
  private pos: Point = { x: 0, y: 0 };
  private vel: Point = { x: 0, y: 0 };
  private input = { left: false, right: false };
  private lives = MAX_LIVES;
  private keysHeld = 0;
  private collectedKeys = new Set<number>();
  private openDoors = new Set<number>();
  private collectedRings = new Set<number>();
  private jumpQueued = false;
  private grounded = false;
  private ballAngle = 0;
  private spin = 0;
  private time = 0;
  private running = false;
  private lastTime = 0;
  private rafId = 0;
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private cameraX = 0;
  private cameraY = 0;
  private onStatus: (s: BounceStatus) => void;
  private onWin: (level: number, isLast: boolean) => void;
  private onGameOver: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    onStatus: (s: BounceStatus) => void,
    onWin: (level: number, isLast: boolean) => void,
    onGameOver: () => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.onStatus = onStatus;
    this.onWin = onWin;
    this.onGameOver = onGameOver;
    this.lives = BounceGame.loadLives();
    this.resize();
  }

  resize() {
    const parent = this.canvas.parentElement!;
    this.canvas.width = Math.max(50, parent.clientWidth - 8);
    this.canvas.height = Math.max(50, parent.clientHeight - 8);
    this.draw();
  }

  static lastLevel(): number {
    const raw = localStorage.getItem(PROGRESS_KEY);
    const n = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n >= 0 && n < LEVEL_COUNT ? n : 0;
  }
  static levelCount(): number {
    return LEVEL_COUNT;
  }
  static loadLives(): number {
    const raw = localStorage.getItem(LIVES_KEY);
    const n = raw ? parseInt(raw, 10) : MAX_LIVES;
    return Number.isFinite(n) && n > 0 && n <= MAX_LIVES ? n : MAX_LIVES;
  }
  private saveLives() {
    localStorage.setItem(LIVES_KEY, String(this.lives));
  }

  private emit() {
    this.onStatus({
      level: this.levelIndex + 1,
      lives: this.lives,
      keys: this.keysHeld,
      rings: this.collectedRings.size,
      totalRings: this.level.rings.length,
    });
  }

  loadLevel(index: number) {
    this.levelIndex = ((index % LEVEL_COUNT) + LEVEL_COUNT) % LEVEL_COUNT;
    this.level = LEVELS[this.levelIndex];
    this.resetPickups();
    localStorage.setItem(PROGRESS_KEY, String(this.levelIndex));
    this.respawnPosition();
    this.emit();
    this.start();
  }
  nextLevel() {
    this.loadLevel(this.levelIndex + 1);
  }
  restartLevel() {
    this.resetPickups();
    this.respawnPosition();
    this.emit();
    this.start();
  }
  restartAfterGameOver() {
    this.lives = MAX_LIVES;
    this.saveLives();
    this.restartLevel();
  }
  // start over from the very first level with a full set of lives
  newGame() {
    this.lives = MAX_LIVES;
    this.saveLives();
    this.loadLevel(0);
  }
  // continue from the last reached level
  continueGame() {
    this.loadLevel(BounceGame.lastLevel());
  }

  private resetPickups() {
    this.keysHeld = 0;
    this.collectedKeys.clear();
    this.openDoors.clear();
    this.collectedRings.clear();
  }
  private respawnPosition() {
    this.pos = { ...this.level.start };
    this.vel = { x: 0, y: 0 };
    this.jumpQueued = false;
  }
  private loseLife() {
    this.lives -= 1;
    this.saveLives();
    if (this.lives <= 0) {
      this.running = false;
      cancelAnimationFrame(this.rafId);
      sfx.gameOver();
      this.onGameOver();
      return;
    }
    // restart the whole level from the beginning (rings/keys/doors back),
    // only the lives count stays decremented.
    this.resetPickups();
    this.respawnPosition();
    this.emit();
  }

  start() {
    this.running = true;
    this.lastTime = performance.now();
    cancelAnimationFrame(this.rafId);
    this.loop(this.lastTime);
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }
  setInput(dir: 'left' | 'right', active: boolean) {
    this.input[dir] = active;
  }
  jump() {
    // queue the jump; it fires on the next floor contact regardless of timing,
    // so a plain "up" press always works (no need to combine with anything).
    this.jumpQueued = true;
  }

  private isSolid(r: number, c: number): boolean {
    if (c < 0 || c >= this.level.width) return true;
    if (r < 0) return true;
    if (r >= this.level.rows) return false;
    if (this.level.wall[r * this.level.width + c]) return true;
    const d = this.level.door[r * this.level.width + c];
    return d >= 0 && !this.openDoors.has(d);
  }

  private loop = (time: number) => {
    if (!this.running) return;
    const dt = Math.min(0.032, (time - this.lastTime) / 1000);
    this.lastTime = time;
    this.spin += dt * 3;
    this.time += dt;
    this.step(dt);
    this.draw();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private step(dt: number) {
    if (this.input.left && !this.input.right) this.vel.x = -MOVE_SPEED;
    else if (this.input.right && !this.input.left) this.vel.x = MOVE_SPEED;
    else this.vel.x = 0;

    this.vel.y += GRAVITY * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;

    const r = BALL_RADIUS;
    const c0 = Math.floor(this.pos.x - r) - 1;
    const c1 = Math.floor(this.pos.x + r) + 1;
    const r0 = Math.floor(this.pos.y - r) - 1;
    const r1 = Math.floor(this.pos.y + r) + 1;
    let openedDoor = false;
    let launched = false;
    this.grounded = false;
    for (let rr = r0; rr <= r1; rr++) {
      for (let cc = c0; cc <= c1; cc++) {
        const di = rr >= 0 && rr < this.level.rows && cc >= 0 && cc < this.level.width
          ? this.level.door[rr * this.level.width + cc]
          : -1;
        if (di >= 0 && !this.openDoors.has(di) && this.keysHeld > 0) {
          const hit = circleRectHit(this.pos.x, this.pos.y, r, cc, rr, 1, 1);
          if (hit) {
            this.openDoors.add(di);
            this.keysHeld -= 1;
            openedDoor = true;
          }
        }
        if (!this.isSolid(rr, cc)) continue;
        const hit = circleRectHit(this.pos.x, this.pos.y, r, cc, rr, 1, 1);
        if (!hit) continue;
        this.pos.x += hit.nx * hit.pen;
        this.pos.y += hit.ny * hit.pen;
        if (hit.ny < -0.5) {
          // landed on top of a tile
          if (this.level.springSet.has(rr * this.level.width + cc)) {
            // springboard launch (the way up to higher tiers)
            this.vel.y = -SPRING_VELOCITY;
            launched = true;
            sfx.spring();
          } else {
            // rest on the floor and roll (no auto-bounce)
            if (this.vel.y > 1) sfx.bounce();
            if (this.vel.y > 0) this.vel.y = 0;
            this.grounded = true;
          }
        } else {
          // walls / ceiling: stop the velocity into the surface (no rebound)
          const vDotN = this.vel.x * hit.nx + this.vel.y * hit.ny;
          if (vDotN < 0) {
            this.vel.x -= vDotN * hit.nx;
            this.vel.y -= vDotN * hit.ny;
          }
        }
      }
    }
    if (launched) this.grounded = false;
    if (openedDoor) this.emit();

    // jump only on demand (button/up), only when on the ground
    if (this.jumpQueued && this.grounded) {
      this.vel.y = -JUMP_VELOCITY;
      this.grounded = false;
      this.jumpQueued = false;
      sfx.jump();
    }

    // rolling spin for the ball highlight
    this.ballAngle += (this.vel.x * dt) / BALL_RADIUS;

    this.level.keys.forEach((k, i) => {
      if (this.collectedKeys.has(i)) return;
      const dx = this.pos.x - k.x;
      const dy = this.pos.y - k.y;
      if (dx * dx + dy * dy < (r + 0.28) ** 2) {
        this.collectedKeys.add(i);
        this.keysHeld += 1;
        sfx.key();
        this.emit();
      }
    });

    this.level.rings.forEach((ring, i) => {
      if (this.collectedRings.has(i)) return;
      const dx = this.pos.x - ring.x;
      const dy = this.pos.y - ring.y;
      if (dx * dx + dy * dy < ring.r * ring.r) {
        this.collectedRings.add(i);
        sfx.ring();
        this.emit();
      }
    });

    for (const sp of this.level.spikes) {
      const dx = this.pos.x - (sp.c + 0.5);
      const dy = this.pos.y - (sp.row + 0.5 + this.spikeOffset(sp));
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.55) {
        sfx.hurt();
        this.loseLife();
        return;
      }
    }

    if (this.collectedRings.size === this.level.rings.length) {
      const dx = this.pos.x - this.level.exit.x;
      const dy = this.pos.y - this.level.exit.y;
      const reach = r + this.level.exit.r;
      if (dx * dx + dy * dy < reach * reach) {
        this.running = false;
        cancelAnimationFrame(this.rafId);
        sfx.exit();
        const isLast = this.levelIndex === LEVEL_COUNT - 1;
        recordScore('bounce', this.levelIndex + 1);
        this.onWin(this.levelIndex + 1, isLast);
        return;
      }
    }

    if (this.pos.y > this.level.rows + 1) this.loseLife();
  }

  // slow vertical drift for spike stars (floats up into the corridor and back to the floor);
  // phase offset per spike so they aren't in sync. Stays above the floor, never into bricks.
  private spikeOffset(sp: Spike): number {
    const amp = 1.6;
    return -amp * (0.5 + 0.5 * Math.sin(this.time * 0.9 + sp.c * 0.7 + sp.row * 1.3));
  }

  private draw() {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const scale = h / VIEW_ROWS;

    ctx.fillStyle = C_BG;
    ctx.fillRect(0, 0, w, h);

    const worldW = this.level.width * scale;
    const worldH = this.level.rows * scale;
    this.cameraX = Math.max(0, Math.min(this.pos.x * scale - w / 2, Math.max(0, worldW - w)));
    this.cameraY = Math.max(0, Math.min(this.pos.y * scale - h / 2, Math.max(0, worldH - h)));

    const col0 = Math.max(0, Math.floor(this.cameraX / scale) - 1);
    const col1 = Math.min(this.level.width - 1, Math.ceil((this.cameraX + w) / scale) + 1);
    const row0 = Math.max(0, Math.floor(this.cameraY / scale) - 1);
    const row1 = Math.min(this.level.rows - 1, Math.ceil((this.cameraY + h) / scale) + 1);

    ctx.save();
    ctx.translate(-this.cameraX, -this.cameraY);

    for (let c = col0; c <= col1; c++) {
      for (let r = row0; r <= row1; r++) {
        if (this.level.wall[r * this.level.width + c]) this.drawBrick(c * scale, r * scale, scale);
      }
    }

    if (this.level.doorCount > 0) {
      for (let c = col0; c <= col1; c++) {
        for (let r = row0; r <= row1; r++) {
          const id = this.level.door[r * this.level.width + c];
          if (id < 0 || this.openDoors.has(id)) continue;
          ctx.fillStyle = C_DOOR;
          ctx.fillRect(c * scale + scale * 0.16, r * scale, scale * 0.68, scale);
          ctx.strokeStyle = '#3f2606';
          ctx.lineWidth = 2;
          ctx.strokeRect(c * scale + scale * 0.16, r * scale, scale * 0.68, scale);
        }
      }
    }

    // springboards (sit on top of their support tile)
    for (const sp of this.level.springs) {
      this.drawSpring((sp.c + 0.5) * scale, sp.row * scale, scale);
    }

    // tier arrows (a floor exists above / below here)
    for (const a of this.level.arrows) {
      this.drawArrow(a.x * scale, a.y * scale, scale * 0.5, a.dir);
    }

    this.level.keys.forEach((k, i) => {
      if (this.collectedKeys.has(i)) return;
      const s = 0.26 * scale;
      const cx = k.x * scale;
      const cy = k.y * scale;
      ctx.fillStyle = C_RING;
      ctx.strokeStyle = '#a8740a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - s);
      ctx.lineTo(cx + s, cy);
      ctx.lineTo(cx, cy + s);
      ctx.lineTo(cx - s, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    this.level.rings.forEach((ring, i) => {
      if (this.collectedRings.has(i)) return;
      ctx.strokeStyle = C_RING;
      ctx.lineWidth = Math.max(3, scale * 0.12);
      ctx.beginPath();
      ctx.arc(ring.x * scale, ring.y * scale, ring.r * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#a8740a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ring.x * scale, ring.y * scale, ring.r * scale * 0.7, 0, Math.PI * 2);
      ctx.stroke();
    });

    for (const sp of this.level.spikes) {
      this.drawSpike((sp.c + 0.5) * scale, (sp.row + 0.5 + this.spikeOffset(sp)) * scale, scale * 0.5);
    }

    // exit hoop
    const exitActive = this.collectedRings.size === this.level.rings.length;
    const ex = this.level.exit;
    ctx.strokeStyle = exitActive ? C_RING : '#8a8f93';
    ctx.lineWidth = Math.max(4, scale * 0.16);
    ctx.beginPath();
    ctx.arc(ex.x * scale, ex.y * scale, ex.r * scale, 0, Math.PI * 2);
    ctx.stroke();

    // the red ball
    const bx = this.pos.x * scale;
    const by = this.pos.y * scale;
    const br = BALL_RADIUS * scale;
    ctx.fillStyle = C_BALL;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7a1606';
    ctx.lineWidth = 2;
    ctx.stroke();
    // highlight orbits the centre as the ball rolls
    ctx.fillStyle = C_BALL_HI;
    const hx = bx + Math.cos(this.ballAngle - 2.2) * br * 0.45;
    const hy = by + Math.sin(this.ballAngle - 2.2) * br * 0.45;
    ctx.beginPath();
    ctx.arc(hx, hy, br * 0.32, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawBrick(px: number, py: number, s: number) {
    const ctx = this.ctx;
    ctx.fillStyle = C_BRICK;
    ctx.fillRect(px, py, s, s);
    // bevel
    ctx.fillStyle = C_BRICK_LIGHT;
    ctx.fillRect(px, py, s, s * 0.14);
    ctx.fillRect(px, py, s * 0.14, s);
    ctx.fillStyle = C_BRICK_DARK;
    ctx.fillRect(px, py + s * 0.86, s, s * 0.14);
    ctx.fillRect(px + s * 0.86, py, s * 0.14, s);
    // mortar mid line
    ctx.strokeStyle = C_BRICK_DARK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, py + s * 0.5);
    ctx.lineTo(px + s, py + s * 0.5);
    ctx.stroke();
  }

  private drawSpike(cx: number, cy: number, r: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.spin);
    ctx.fillStyle = C_SPIKE;
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-r * 0.22, -r * 0.55);
      ctx.lineTo(0, -r);
      ctx.lineTo(r * 0.22, -r * 0.55);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = C_SPIKE_DARK;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // springboard drawn on top of its support tile (cx = centre, topY = tile top)
  private drawSpring(cx: number, topY: number, s: number) {
    const ctx = this.ctx;
    const w = s * 0.7;
    const coilTop = topY - s * 0.45;
    ctx.strokeStyle = C_SPRING;
    ctx.lineWidth = Math.max(3, s * 0.1);
    ctx.beginPath();
    let up = true;
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const px = cx - w / 2 + (w * i) / steps;
      const py = i === 0 ? topY : up ? coilTop : topY - s * 0.08;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      up = !up;
    }
    ctx.stroke();
    // base plate
    ctx.fillStyle = C_SPRING_DARK;
    ctx.fillRect(cx - w / 2, topY - s * 0.12, w, s * 0.12);
  }

  // up/down chevron showing a floor exists above/below this spot
  private drawArrow(cx: number, cy: number, s: number, dir: 'up' | 'down') {
    const ctx = this.ctx;
    const d = dir === 'up' ? -1 : 1;
    const bob = Math.sin(this.time * 3) * s * 0.12;
    ctx.save();
    ctx.translate(cx, cy + bob * d);
    ctx.strokeStyle = '#2f3b26';
    ctx.lineWidth = Math.max(3, s * 0.22);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let k = 0; k < 2; k++) {
      const off = k * s * 0.5 * d;
      ctx.beginPath();
      ctx.moveTo(-s * 0.45, off + d * s * 0.25);
      ctx.lineTo(0, off - d * s * 0.25);
      ctx.lineTo(s * 0.45, off + d * s * 0.25);
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function mountBounce(root: HTMLElement, onBack: () => void) {
  recordAttempt('bounce');
  getStat('bounce');

  root.innerHTML = `
    <div class="game-screen bounce-screen">
      <div class="sokoban-header">
        <div class="sokoban-info">
          <div class="info-item">
            <span class="info-label">Рівень</span>
            <span class="info-value"><b id="level-val">1</b> / ${BounceGame.levelCount()}</span>
          </div>
          <div class="info-item">
            <span class="info-label"><i data-lucide="heart"></i></span>
            <span class="info-value"><b id="lives-val">5</b></span>
          </div>
          <div class="info-item">
            <span class="info-label"><i data-lucide="circle"></i></span>
            <span class="info-value"><b id="rings-val">0</b>/<span id="rings-total">0</span></span>
          </div>
          <div class="info-item">
            <span class="info-label"><i data-lucide="key"></i></span>
            <span class="info-value"><b id="keys-val">0</b></span>
          </div>
        </div>
        <button class="home-btn" id="home-btn">
          <i data-lucide="home"></i>
          <span>Додому</span>
        </button>
        <button class="corner-btn" id="btn-restart">
          <i data-lucide="rotate-ccw"></i>
          <span>Спочатку</span>
        </button>
      </div>

      <div class="sokoban-layout bounce-layout">
        <div class="lcd-screen sokoban-screen bounce-lcd">
          <div class="lcd-main">
            <canvas id="bounce-canvas"></canvas>
            <div class="tetris-overlay hidden" id="bounce-overlay">
              <div id="overlay-text">Рівень пройдено!</div>
              <button id="overlay-btn">Далі</button>
            </div>
            <div class="bounce-menu" id="bounce-menu">
              <div class="menu-title">БОУНС</div>
              <button class="menu-btn" id="menu-continue">Продовжити</button>
              <button class="menu-btn ghost" id="menu-restart">Почати заново</button>
            </div>
          </div>
        </div>
        <div class="bounce-controls">
          <div class="bounce-pad bounce-pad-move">
            <button class="dpad-btn bounce-move-btn" id="btn-left"><i data-lucide="chevron-left"></i></button>
            <button class="dpad-btn bounce-move-btn" id="btn-right"><i data-lucide="chevron-right"></i></button>
          </div>
          <div class="bounce-pad bounce-pad-jump">
            <button class="dpad-btn bounce-jump-btn" id="btn-jump"><i data-lucide="chevron-up"></i></button>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvas = root.querySelector('#bounce-canvas') as HTMLCanvasElement;
  const levelVal = root.querySelector('#level-val')!;
  const livesVal = root.querySelector('#lives-val')!;
  const ringsVal = root.querySelector('#rings-val')!;
  const ringsTotal = root.querySelector('#rings-total')!;
  const keysVal = root.querySelector('#keys-val')!;
  const overlay = root.querySelector('#bounce-overlay') as HTMLElement;
  const overlayText = root.querySelector('#overlay-text')!;
  const overlayBtn = root.querySelector('#overlay-btn') as HTMLButtonElement;

  let overlayMode: 'win' | 'gameover' = 'win';

  const game = new BounceGame(
    canvas,
    (s) => {
      levelVal.textContent = `${s.level}`;
      livesVal.textContent = `${s.lives}`;
      ringsVal.textContent = `${s.rings}`;
      ringsTotal.textContent = `${s.totalRings}`;
      keysVal.textContent = `${s.keys}`;
    },
    (level, isLast) => {
      overlayMode = 'win';
      overlayText.textContent = isLast ? 'Усі рівні пройдено!' : `Рівень ${level} пройдено!`;
      overlayBtn.textContent = 'Далі';
      overlay.classList.remove('hidden');
    },
    () => {
      overlayMode = 'gameover';
      overlayText.textContent = 'Життя закінчились!';
      overlayBtn.textContent = 'Почати заново';
      overlay.classList.remove('hidden');
    }
  );

  root.querySelector('#home-btn')!.addEventListener('click', () => {
    game.stop();
    onBack();
  });

  overlayBtn.addEventListener('click', () => {
    overlay.classList.add('hidden');
    if (overlayMode === 'win') game.nextLevel();
    else game.restartAfterGameOver();
  });

  root.querySelector('#btn-restart')!.addEventListener('click', () => {
    overlay.classList.add('hidden');
    game.restartLevel();
  });

  const bindHold = (id: string, dir: 'left' | 'right') => {
    const btn = root.querySelector(id)!;
    const on = (e: Event) => {
      e.preventDefault();
      game.setInput(dir, true);
    };
    const off = (e: Event) => {
      e.preventDefault();
      game.setInput(dir, false);
    };
    btn.addEventListener('touchstart', on);
    btn.addEventListener('touchend', off);
    btn.addEventListener('touchcancel', off);
    btn.addEventListener('mousedown', on);
    btn.addEventListener('mouseup', off);
    btn.addEventListener('mouseleave', off);
  };

  bindHold('#btn-left', 'left');
  bindHold('#btn-right', 'right');

  const jumpBtn = root.querySelector('#btn-jump')!;
  const onJump = (e: Event) => {
    e.preventDefault();
    game.jump();
  };
  jumpBtn.addEventListener('touchstart', onJump);
  jumpBtn.addEventListener('mousedown', onJump);

  const onResize = () => game.resize();
  window.addEventListener('resize', onResize);

  // keyboard (neovim-style): h=left, l=right, k=up/jump, esc=restart
  const onKeyDown = (e: KeyboardEvent) => {
    switch (e.key) {
      case 'h':
      case 'ArrowLeft':
        game.setInput('left', true);
        e.preventDefault();
        break;
      case 'l':
      case 'ArrowRight':
        game.setInput('right', true);
        e.preventDefault();
        break;
      case 'k':
      case 'ArrowUp':
      case ' ':
        game.jump();
        e.preventDefault();
        break;
      case 'Escape':
        overlay.classList.add('hidden');
        game.restartLevel();
        break;
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === 'h' || e.key === 'ArrowLeft') game.setInput('left', false);
    else if (e.key === 'l' || e.key === 'ArrowRight') game.setInput('right', false);
  };
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);

  // title menu: continue / start over (game waits here until a choice is made)
  const menu = root.querySelector('#bounce-menu') as HTMLElement;
  root.querySelector('#menu-continue')!.addEventListener('click', () => {
    menu.classList.add('hidden');
    game.continueGame();
  });
  root.querySelector('#menu-restart')!.addEventListener('click', () => {
    menu.classList.add('hidden');
    game.newGame();
  });

  refreshIcons();
  game.resize(); // draw a static frame behind the menu

  return {
    destroy() {
      game.stop();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
    },
  };
}
