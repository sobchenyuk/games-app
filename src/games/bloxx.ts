import { recordAttempt, recordScore, getStat } from '../profile';
import { refreshIcons } from '../icons';
import { sfx } from '../sound';

const LIVES_KEY = 'road-arcade:bloxx-lives';
const TOWER_KEY = 'road-arcade:bloxx-tower';
const MAX_LIVES = 5;

const COLS = 7; // playfield width in tiles (narrow -> tall portrait tower)
const BLOCK_W = 2.4; // standard block width in tiles
const MIN_OVERLAP = 0.3; // below this overlap width the block misses entirely
const HOVER_HEIGHT = 1.25; // the swinging block hovers this many tiles above the tower top
const TOP_MARGIN_ROWS = HOVER_HEIGHT + 3.5; // headroom kept above the tower top (extra so the top floor + hovering block clear the HUD chips)
const FALL_SPEED = 10; // tiles/sec while the block drops
const GRAVITY = 18; // tiles/sec^2 for tumbling debris
const MISS_SETTLE = 0.9; // seconds to watch debris fall before the life is actually lost

const C_BG_TOP = '#6f9fd6';
const C_BG_BOTTOM = '#bcd8ef';
const C_SKYLINE = '#8fa3b8';
const C_SKYLINE_DARK = '#7690a8';
const C_CRANE = '#3a3f47';
const C_CABLE = '#222';
const C_WINDOW = '#1c2a3a';
const C_WINDOW_FRAME = '#0d141d';
const C_WINDOW_SHINE = '#3f5b78';
const C_SPARK = '#ffd23f';
const C_GROUND = '#9a7350';
const C_GROUND_DARK = '#6e4f33';
const C_FENCE = '#d6a833';
const C_FENCE_DARK = '#a67d22';
const C_SKIN = '#f0b985';

// loud, distinct outfit colors for the tiny tenants that jump out of falling blocks
const PERSON_COLORS = [
  '#e84545', '#3f7fe0', '#f4b423', '#3fb86a',
  '#a855f7', '#ff7ab8', '#22c3c3', '#ff8a2b',
];

const FLOOR_COLORS = [
  { body: '#c9712b', dark: '#7d3f12', light: '#e89a4f' }, // residential (brick)
  { body: '#3f6ea8', dark: '#1f3c63', light: '#6c98cf' }, // commercial
  { body: '#4f9456', dark: '#285a2c', light: '#79bd7d' }, // office
  { body: '#c9a23f', dark: '#8a6a1a', light: '#e8c772' }, // luxury
];

interface Floor {
  x: number;
  w: number;
  colorIdx: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

interface Debris {
  x: number; // centre x, tiles
  y: number; // centre y, tiles
  w: number;
  h: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  colorIdx: number;
  life: number;
}

interface Person {
  x: number; // centre x, tiles
  y: number; // centre y, tiles
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  outfit: string;
  life: number;
}

function rng(seed: number) {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

export class BloxxGame {
  private floors: Floor[] = [];
  private blockX = 0;
  private blockY = 0;
  private blockColorIdx = 0;
  private phase: 'swing' | 'falling' | 'miss' = 'swing';
  private missTimer = 0;
  private swingTime = 0;
  private lives = MAX_LIVES;
  private combo = 0;
  private rand = rng(1);
  private running = false;
  private lastTime = 0;
  private rafId = 0;
  private sparks: Spark[] = [];
  private debris: Debris[] = [];
  private people: Person[] = [];
  private lastOutfit = '';
  private cameraY = 0;
  private visibleRows = 8;
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private onGameOver: () => void;

  constructor(canvas: HTMLCanvasElement, onGameOver: () => void) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.onGameOver = onGameOver;
    this.lives = BloxxGame.loadLives();
    this.resize();
    this.reset();
    this.snapCamera();
  }

  resize() {
    const parent = this.canvas.parentElement!;
    this.canvas.width = Math.max(50, parent.clientWidth - 8);
    this.canvas.height = Math.max(50, parent.clientHeight - 8);
    // fill the available width with COLS tiles -> tile scale is width-driven,
    // so a tall portrait canvas simply reveals more rows instead of wasting space
    const tileScale = this.canvas.width / COLS;
    this.visibleRows = this.canvas.height / tileScale;
    this.draw();
  }

  static loadLives(): number {
    const raw = localStorage.getItem(LIVES_KEY);
    const n = raw ? parseInt(raw, 10) : MAX_LIVES;
    return Number.isFinite(n) && n > 0 && n <= MAX_LIVES ? n : MAX_LIVES;
  }
  private saveLives() {
    localStorage.setItem(LIVES_KEY, String(this.lives));
  }
  static bestScore(): number {
    return getStat('bloxx').bestScore;
  }

  private saveTower() {
    localStorage.setItem(
      TOWER_KEY,
      JSON.stringify({ floors: this.floors.slice(1), combo: this.combo, lives: this.lives })
    );
  }
  static loadTower(): { floors: Floor[]; combo: number; lives: number } | null {
    const raw = localStorage.getItem(TOWER_KEY);
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      if (!Array.isArray(data.floors)) return null;
      return data;
    } catch {
      return null;
    }
  }
  static hasSavedGame(): boolean {
    const saved = BloxxGame.loadTower();
    return !!saved && saved.floors.length > 0;
  }

  // snaps the camera straight to its resting position (no scroll-up animation),
  // used right after loading a saved tower so it doesn't replay the climb
  private snapCamera() {
    const desired = Math.max(0, this.floors.length - 1 - (this.visibleRows - TOP_MARGIN_ROWS));
    this.cameraY = desired;
  }

  private resetTower() {
    this.floors = [{ x: 0, w: COLS, colorIdx: -1 }]; // ground slab
    this.combo = 0;
    this.sparks = [];
    this.debris = [];
    this.people = [];
    this.cameraY = 0;
    this.spawnBlock();
  }
  private reset() {
    this.resetTower();
  }

  restart() {
    this.reset();
    this.start();
  }
  restartAfterGameOver() {
    this.lives = MAX_LIVES;
    this.saveLives();
    this.restart();
    this.saveTower();
  }

  // start over from scratch: full lives, empty tower
  newGame() {
    this.lives = MAX_LIVES;
    this.saveLives();
    this.resetTower();
    this.saveTower();
    this.snapCamera();
    this.start();
  }
  // resume whatever tower/lives were saved, if any
  continueGame() {
    const saved = BloxxGame.loadTower();
    if (saved && saved.floors.length > 0) {
      this.floors = [{ x: 0, w: COLS, colorIdx: -1 }, ...saved.floors];
      this.combo = saved.combo;
      this.lives = saved.lives > 0 ? saved.lives : MAX_LIVES;
      this.sparks = [];
      this.debris = [];
      this.people = [];
      this.spawnBlock();
    } else {
      this.resetTower();
    }
    this.snapCamera();
    this.start();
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

  private spawnBlock() {
    const top = this.floors[this.floors.length - 1];
    this.blockColorIdx = (this.floors.length - 1) % FLOOR_COLORS.length;
    this.blockX = Math.max(0, Math.min(COLS - BLOCK_W, top.x + (top.w - BLOCK_W) / 2));
    this.blockY = this.floors.length - 1 + HOVER_HEIGHT;
    this.phase = 'swing';
    this.swingTime = this.rand() * 10;
  }

  private swingSpeed(): number {
    const n = this.floors.length - 1;
    return 1.4 + Math.min(2.2, n * 0.06);
  }

  drop() {
    if (this.phase !== 'swing' || !this.running) return;
    this.phase = 'falling';
    sfx.softDrop();
  }

  private loop = (time: number) => {
    if (!this.running) return;
    const dt = Math.min(0.032, (time - this.lastTime) / 1000);
    this.lastTime = time;
    this.step(dt);
    this.draw();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private step(dt: number) {
    if (this.phase === 'swing') {
      this.swingTime += dt;
      const lo = 0;
      const hi = COLS - BLOCK_W;
      const span = Math.max(0.001, hi - lo);
      const t = 0.5 + 0.5 * Math.sin(this.swingTime * this.swingSpeed());
      this.blockX = lo + span * t;
    } else if (this.phase === 'falling') {
      this.blockY -= FALL_SPEED * dt;
      const targetY = this.floors.length - 1;
      if (this.blockY <= targetY) {
        this.blockY = targetY;
        this.resolveLanding();
      }
    } else if (this.phase === 'miss') {
      this.missTimer -= dt;
      if (this.missTimer <= 0) {
        this.phase = 'swing';
        this.loseLife();
      }
    }

    for (const s of this.sparks) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 6 * dt;
      s.life -= dt;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);

    for (const d of this.debris) {
      d.vy -= GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.vrot * dt;
      d.life -= dt;
    }
    this.debris = this.debris.filter((d) => d.life > 0 && d.y > -10);

    for (const p of this.people) {
      p.vy -= GRAVITY * 0.6 * dt; // fall a bit slower/flutterier than the masonry
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      p.life -= dt;
    }
    this.people = this.people.filter((p) => p.life > 0 && p.y > -10);

    // camera follows the top of the tower + the crane above it, filling the
    // available portrait height instead of a fixed row count
    const desired = Math.max(0, this.floors.length - 1 - (this.visibleRows - TOP_MARGIN_ROWS));
    this.cameraY += (desired - this.cameraY) * Math.min(1, dt * 6);
  }

  private resolveLanding() {
    const top = this.floors[this.floors.length - 1];
    const bStart = this.blockX;
    const bEnd = this.blockX + BLOCK_W;
    const tStart = top.x;
    const tEnd = top.x + top.w;
    const oStart = Math.max(bStart, tStart);
    const oEnd = Math.min(bEnd, tEnd);
    const overlap = oEnd - oStart;

    if (overlap < MIN_OVERLAP) {
      sfx.hurt();
      this.spawnDebris(bStart, this.blockY, BLOCK_W, this.blockColorIdx, bStart < tStart ? -1 : 1);
      this.phase = 'miss';
      this.missTimer = MISS_SETTLE;
      return;
    }

    const perfect = overlap > BLOCK_W - 0.12;
    this.floors.push({ x: oStart, w: overlap, colorIdx: this.blockColorIdx });

    // the bits that hung off either side tumble away instead of vanishing
    if (oStart > bStart) this.spawnDebris(bStart, this.floors.length - 1, oStart - bStart, this.blockColorIdx, -1);
    if (bEnd > oEnd) this.spawnDebris(oEnd, this.floors.length - 1, bEnd - oEnd, this.blockColorIdx, 1);

    if (perfect) {
      this.combo += 1;
      sfx.boxOnTarget();
      this.spawnSparks((oStart + oEnd) / 2, this.floors.length - 1, C_SPARK, 16);
    } else {
      this.combo = 0;
      sfx.bounce();
      this.spawnSparks((oStart + oEnd) / 2, this.floors.length - 1, C_SPARK, 6);
    }
    recordScore('bloxx', this.floors.length - 1);
    this.saveTower();
    this.spawnBlock();
  }

  // spawns one tumbling chunk; dir (-1/+1) biases which way it topples off the tower
  private spawnDebris(x: number, y: number, w: number, colorIdx: number, dir: -1 | 1) {
    this.debris.push({
      x: x + w / 2,
      y: y + 0.5,
      w,
      h: 1,
      vx: dir * (1.2 + this.rand() * 1.6),
      vy: 1 + this.rand() * 1.5,
      rot: 0,
      vrot: dir * (3 + this.rand() * 3),
      colorIdx,
      life: 2.5,
    });
    // a startled tenant jumps clear of the falling chunk, in a fresh outfit colour
    this.people.push({
      x: x + w / 2,
      y: y + 0.5,
      vx: dir * (1.6 + this.rand() * 2),
      vy: 2.2 + this.rand() * 1.6,
      rot: 0,
      vrot: dir * (4 + this.rand() * 4),
      outfit: this.nextOutfit(),
      life: 2,
    });
  }

  private nextOutfit(): string {
    let c = PERSON_COLORS[Math.floor(this.rand() * PERSON_COLORS.length)];
    let guard = 0;
    while (c === this.lastOutfit && guard++ < 8) {
      c = PERSON_COLORS[Math.floor(this.rand() * PERSON_COLORS.length)];
    }
    this.lastOutfit = c;
    return c;
  }

  private spawnSparks(x: number, y: number, color: string, count: number) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + this.rand();
      const speed = 2 + this.rand() * 3;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 1,
        life: 0.4 + this.rand() * 0.3,
      });
    }
    void color;
  }

  private loseLife() {
    this.lives -= 1;
    this.saveLives();
    if (this.lives <= 0) {
      this.running = false;
      cancelAnimationFrame(this.rafId);
      sfx.gameOver();
      this.saveTower();
      this.onGameOver();
      return;
    }
    this.reset();
    this.saveTower();
  }

  private draw() {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, C_BG_TOP);
    grad.addColorStop(1, C_BG_BOTTOM);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const tileScale = w / COLS;
    const offsetX = 0;

    const rowToScreenY = (row: number) => h - (row - this.cameraY) * tileScale - tileScale;

    ctx.save();

    // distant skyline silhouette, parallax-scrolled slower than the tower
    const skylineSeed = rng(7);
    ctx.fillStyle = C_SKYLINE;
    for (let i = 0; i < 6; i++) {
      const bw = tileScale * 1.1;
      const bx = i * bw * 1.4 - (this.cameraY * tileScale * 0.15) % (bw * 1.4 * 6);
      const bh = (0.4 + skylineSeed() * 0.5) * h;
      ctx.fillRect(bx, h - bh, bw, bh);
    }
    ctx.fillStyle = C_SKYLINE_DARK;
    for (let i = 0; i < 6; i++) {
      const bw = tileScale * 0.7;
      const bx = i * bw * 2.1 + tileScale - (this.cameraY * tileScale * 0.22) % (bw * 2.1 * 6);
      const bh = (0.25 + skylineSeed() * 0.35) * h;
      ctx.fillRect(bx, h - bh, bw, bh);
    }

    // ground: dirt lot with a construction fence
    const groundRow = 0;
    const gy = rowToScreenY(groundRow);
    ctx.fillStyle = C_GROUND;
    ctx.fillRect(offsetX, gy, COLS * tileScale, tileScale * 4);
    ctx.fillStyle = C_GROUND_DARK;
    ctx.fillRect(offsetX, gy, COLS * tileScale, tileScale * 0.16);
    const postW = tileScale * 0.08;
    for (let i = 0; i < COLS * 2; i++) {
      const fx = offsetX + i * (COLS * tileScale) / (COLS * 2);
      ctx.fillStyle = i % 2 === 0 ? C_FENCE : C_FENCE_DARK;
      ctx.fillRect(fx, gy - tileScale * 0.5, postW, tileScale * 0.5);
    }

    // floors
    for (let i = 1; i < this.floors.length; i++) {
      const f = this.floors[i];
      const fy = rowToScreenY(i);
      if (fy < -tileScale || fy > h + tileScale) continue;
      this.drawFloor(offsetX + f.x * tileScale, fy, f.w * tileScale, tileScale, f.colorIdx);
    }

    // crane cable: a single vertical line from the top of the screen down to
    // the block, sliding left/right with it as it swings back and forth
    if (this.phase !== 'miss') {
      const blockScreenX = offsetX + this.blockX * tileScale;
      const blockScreenY = rowToScreenY(this.blockY);
      const cableX = blockScreenX + (BLOCK_W * tileScale) / 2;
      ctx.strokeStyle = C_CABLE;
      ctx.lineWidth = Math.max(2, tileScale * 0.05);
      ctx.beginPath();
      ctx.moveTo(cableX, 0);
      ctx.lineTo(cableX, blockScreenY);
      ctx.stroke();
      ctx.fillStyle = C_CRANE;
      ctx.beginPath();
      ctx.arc(cableX, blockScreenY, tileScale * 0.07, 0, Math.PI * 2);
      ctx.fill();
      this.drawFloor(blockScreenX, blockScreenY, BLOCK_W * tileScale, tileScale, this.blockColorIdx);
    }

    // tumbling debris (misses + trimmed offcuts)
    for (const d of this.debris) {
      const cx = offsetX + d.x * tileScale;
      const cy = rowToScreenY(d.y - 0.5) + tileScale * 0.5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(d.rot);
      this.drawFloor(-(d.w * tileScale) / 2, -(d.h * tileScale) / 2, d.w * tileScale, d.h * tileScale, d.colorIdx);
      ctx.restore();
    }

    // tenants flung clear of the falling masonry, each in a distinct outfit
    for (const p of this.people) {
      const cx = offsetX + p.x * tileScale;
      const cy = rowToScreenY(p.y - 0.5) + tileScale * 0.5;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      this.drawPerson(tileScale * 0.42, p.outfit);
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    // sparks: golden X marks, Tower-Bloxx style
    for (const s of this.sparks) {
      const sx = offsetX + s.x * tileScale;
      const sy = rowToScreenY(s.y);
      ctx.globalAlpha = Math.max(0, s.life / 0.6);
      ctx.strokeStyle = C_SPARK;
      ctx.lineWidth = Math.max(1.5, tileScale * 0.05);
      ctx.lineCap = 'round';
      const r = Math.max(2, tileScale * 0.09);
      ctx.beginPath();
      ctx.moveTo(sx - r, sy - r);
      ctx.lineTo(sx + r, sy + r);
      ctx.moveTo(sx + r, sy - r);
      ctx.lineTo(sx - r, sy + r);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    this.drawHud(w);
  }

  private drawHud(w: number) {
    const ctx = this.ctx;
    const pad = 10;
    const chipH = 30;
    const best = BloxxGame.bestScore();
    const items: [string, string][] = [
      ['🏢', `${this.floors.length - 1}`],
      ['❤', `${this.lives}`],
      ['★', `${this.combo}`],
      ['🏆', `${best}`],
    ];
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    let x = pad;
    for (const [icon, value] of items) {
      const label = `${icon} ${value}`;
      const tw = ctx.measureText(label).width;
      const chipW = tw + 18;
      if (x + chipW > w - pad) break;
      ctx.fillStyle = 'rgba(20,20,20,0.45)';
      ctx.beginPath();
      ctx.roundRect(x, pad, chipW, chipH, 8);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(label, x + 9, pad + chipH / 2 + 1);
      x += chipW + 8;
    }
  }

  // tiny stylized figure, limbs spread in a "whoa, falling!" pose, centred on (0,0)
  private drawPerson(s: number, outfit: string) {
    const ctx = this.ctx;
    ctx.strokeStyle = outfit;
    ctx.lineWidth = s * 0.22;
    ctx.lineCap = 'round';
    // arms
    ctx.beginPath();
    ctx.moveTo(-s * 0.18, -s * 0.05);
    ctx.lineTo(-s * 0.55, -s * 0.45);
    ctx.moveTo(s * 0.18, -s * 0.05);
    ctx.lineTo(s * 0.55, -s * 0.45);
    ctx.stroke();
    // legs
    ctx.beginPath();
    ctx.moveTo(-s * 0.1, s * 0.35);
    ctx.lineTo(-s * 0.4, s * 0.75);
    ctx.moveTo(s * 0.1, s * 0.35);
    ctx.lineTo(s * 0.4, s * 0.75);
    ctx.stroke();
    // torso
    ctx.fillStyle = outfit;
    ctx.beginPath();
    ctx.roundRect(-s * 0.22, -s * 0.15, s * 0.44, s * 0.55, s * 0.16);
    ctx.fill();
    // head
    ctx.fillStyle = C_SKIN;
    ctx.beginPath();
    ctx.arc(0, -s * 0.42, s * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawFloor(px: number, py: number, w: number, h: number, colorIdx: number) {
    const ctx = this.ctx;
    const c = FLOOR_COLORS[((colorIdx % FLOOR_COLORS.length) + FLOOR_COLORS.length) % FLOOR_COLORS.length];
    ctx.fillStyle = c.body;
    ctx.fillRect(px, py, w, h);

    // cornice ledge along the top, dark mortar line along the bottom
    ctx.fillStyle = c.light;
    ctx.fillRect(px, py, w, h * 0.1);
    ctx.fillStyle = c.dark;
    ctx.fillRect(px, py + h * 0.92, w, h * 0.08);

    // two tall windows per floor (matches the classic brick-tower look)
    const winCount = 2;
    const winW = (w / winCount) * 0.62;
    const winH = h * 0.62;
    const winTop = py + h * 0.2;
    for (let i = 0; i < winCount; i++) {
      const cellW = w / winCount;
      const wx = px + i * cellW + (cellW - winW) / 2;
      ctx.fillStyle = C_WINDOW_FRAME;
      ctx.fillRect(wx - 1, winTop - 1, winW + 2, winH + 2);
      ctx.fillStyle = C_WINDOW;
      ctx.fillRect(wx, winTop, winW, winH);
      ctx.fillStyle = C_WINDOW_SHINE;
      ctx.fillRect(wx + winW * 0.12, winTop + winH * 0.08, winW * 0.22, winH * 0.5);
      ctx.fillStyle = C_WINDOW_FRAME;
      ctx.fillRect(wx + winW / 2 - 1, winTop, 2, winH);
    }
  }

}

export function mountBloxx(root: HTMLElement, onBack: () => void) {
  recordAttempt('bloxx');
  getStat('bloxx');

  root.innerHTML = `
    <div class="game-screen bloxx-screen">
      <div class="bloxx-topbar">
        <button class="home-btn" id="home-btn">
          <i data-lucide="home"></i>
          <span>Додому</span>
        </button>
      </div>

      <div class="bloxx-layout">
        <div class="lcd-screen sokoban-screen bloxx-lcd">
          <div class="lcd-main">
            <canvas id="bloxx-canvas"></canvas>
            <button class="bloxx-drop-btn" id="btn-drop">Поставити</button>
            <div class="tetris-overlay hidden" id="bloxx-overlay">
              <div id="overlay-text">Життя закінчились!</div>
              <button id="overlay-btn">Почати заново</button>
            </div>
            <div class="bounce-menu" id="bloxx-menu">
              <div class="menu-title">БУДІВЛЯ</div>
              <button class="menu-btn" id="menu-continue">Продовжити</button>
              <button class="menu-btn ghost" id="menu-restart">Почати з початку</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvas = root.querySelector('#bloxx-canvas') as HTMLCanvasElement;
  const overlay = root.querySelector('#bloxx-overlay') as HTMLElement;
  const overlayBtn = root.querySelector('#overlay-btn') as HTMLButtonElement;
  const dropBtn = root.querySelector('#btn-drop') as HTMLButtonElement;
  const menu = root.querySelector('#bloxx-menu') as HTMLElement;

  const game = new BloxxGame(canvas, () => {
    overlay.classList.remove('hidden');
  });

  root.querySelector('#home-btn')!.addEventListener('click', () => {
    game.stop();
    onBack();
  });

  overlayBtn.addEventListener('click', () => {
    overlay.classList.add('hidden');
    game.restartAfterGameOver();
  });

  // fullscreen continue/restart modal shown every time you enter the game
  root.querySelector('#menu-continue')!.addEventListener('click', () => {
    menu.classList.add('hidden');
    game.continueGame();
  });
  root.querySelector('#menu-restart')!.addEventListener('click', () => {
    menu.classList.add('hidden');
    game.newGame();
  });

  const onDrop = (e: Event) => {
    e.preventDefault();
    game.drop();
  };
  dropBtn.addEventListener('touchstart', onDrop);
  dropBtn.addEventListener('mousedown', onDrop);

  const onResize = () => game.resize();
  window.addEventListener('resize', onResize);

  const onKeyDown = (e: KeyboardEvent) => {
    switch (e.key) {
      case ' ':
      case 'k':
      case 'ArrowUp':
        game.drop();
        e.preventDefault();
        break;
      case 'Escape':
        overlay.classList.add('hidden');
        game.restart();
        break;
    }
  };
  document.addEventListener('keydown', onKeyDown);

  refreshIcons();
  game.resize(); // draw a static frame behind the menu

  return {
    destroy() {
      game.stop();
      dropBtn.removeEventListener('touchstart', onDrop);
      dropBtn.removeEventListener('mousedown', onDrop);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKeyDown);
    },
  };
}
