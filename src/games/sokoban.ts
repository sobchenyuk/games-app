import { recordAttempt, recordScore, getStat } from '../profile';
import { refreshIcons } from '../icons';
import { SOKOBAN_LEVELS as LEVELS } from './sokoban-levels';
import { sfx } from '../sound';

const INK = '#2f3b26';
const PROGRESS_KEY = 'road-arcade:sokoban-level';

interface Point {
  x: number;
  y: number;
}

interface LevelState {
  width: number;
  height: number;
  walls: Set<string>;
  targets: Set<string>;
  boxes: Set<string>;
  player: Point;
}

function key(x: number, y: number): string {
  return `${x},${y}`;
}

function parseLevel(rows: string[]): LevelState {
  const walls = new Set<string>();
  const targets = new Set<string>();
  const boxes = new Set<string>();
  let player: Point = { x: 0, y: 0 };
  const height = rows.length;
  const width = Math.max(...rows.map((r) => r.length));

  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '#') walls.add(key(x, y));
      if (ch === '.' || ch === '+') targets.add(key(x, y));
      if (ch === '$' || ch === '*') boxes.add(key(x, y));
      if (ch === '@' || ch === '+') player = { x, y };
    }
  });

  return { width, height, walls, targets, boxes, player };
}

export class SokobanGame {
  private levelIndex = 0;
  private state: LevelState = parseLevel(LEVELS[0]);
  private moves = 0;
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private cellSize = 24;
  private onProgress: (level: number, moves: number) => void;
  private onLevelComplete: (level: number, isLast: boolean) => void;

  constructor(
    canvas: HTMLCanvasElement,
    onProgress: (level: number, moves: number) => void,
    onLevelComplete: (level: number, isLast: boolean) => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.onProgress = onProgress;
    this.onLevelComplete = onLevelComplete;
    this.resize();
  }

  resize() {
    const parent = this.canvas.parentElement!;
    const maxW = parent.clientWidth - 24;
    const maxH = parent.clientHeight - 24;
    this.cellSize = Math.floor(Math.min(maxW / this.state.width, maxH / this.state.height));
    this.canvas.width = this.cellSize * this.state.width;
    this.canvas.height = this.cellSize * this.state.height;
    this.draw();
  }

  loadLevel(index: number) {
    this.levelIndex = ((index % LEVELS.length) + LEVELS.length) % LEVELS.length;
    this.state = parseLevel(LEVELS[this.levelIndex]);
    this.moves = 0;
    localStorage.setItem(PROGRESS_KEY, String(this.levelIndex));
    this.onProgress(this.levelIndex + 1, this.moves);
    this.resize();
  }

  static lastLevel(): number {
    const raw = localStorage.getItem(PROGRESS_KEY);
    const n = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n >= 0 && n < LEVELS.length ? n : 0;
  }

  static levelCount(): number {
    return LEVELS.length;
  }

  restartLevel() {
    this.loadLevel(this.levelIndex);
  }

  private isWin(): boolean {
    for (const t of this.state.targets) {
      if (!this.state.boxes.has(t)) return false;
    }
    return true;
  }

  move(dx: number, dy: number) {
    const { player, walls, boxes } = this.state;
    const nx = player.x + dx;
    const ny = player.y + dy;
    const nKey = key(nx, ny);

    if (walls.has(nKey)) {
      sfx.wallBump();
      return;
    }

    if (boxes.has(nKey)) {
      const bnx = nx + dx;
      const bny = ny + dy;
      const bnKey = key(bnx, bny);
      if (walls.has(bnKey) || boxes.has(bnKey)) {
        sfx.wallBump();
        return;
      }
      boxes.delete(nKey);
      boxes.add(bnKey);
      if (this.state.targets.has(bnKey)) sfx.boxOnTarget();
      else if (this.state.targets.has(nKey)) sfx.boxOffTarget();
      else sfx.push();
    } else {
      sfx.step();
    }

    this.state.player = { x: nx, y: ny };
    this.moves += 1;
    this.onProgress(this.levelIndex + 1, this.moves);
    this.draw();

    if (this.isWin()) {
      sfx.levelWin();
      const isLast = this.levelIndex === LEVELS.length - 1;
      this.onLevelComplete(this.levelIndex + 1, isLast);
    }
  }

  nextLevel() {
    this.loadLevel(this.levelIndex + 1);
  }

  prevLevel() {
    this.loadLevel(this.levelIndex - 1);
  }

  private draw() {
    const ctx = this.ctx;
    const size = this.cellSize;
    const { walls, targets, boxes, player } = this.state;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    for (const w of walls) {
      const [x, y] = w.split(',').map(Number);
      ctx.fillStyle = INK;
      ctx.fillRect(x * size, y * size, size, size);
    }

    for (const t of targets) {
      const [x, y] = t.split(',').map(Number);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x * size + size / 2, y * size + size / 2, size * 0.18, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const b of boxes) {
      const [x, y] = b.split(',').map(Number);
      const onTarget = targets.has(b);
      const pad = size * 0.12;
      if (onTarget) {
        ctx.fillStyle = INK;
        ctx.fillRect(x * size + pad, y * size + pad, size - pad * 2, size - pad * 2);
      } else {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.strokeRect(x * size + pad, y * size + pad, size - pad * 2, size - pad * 2);
        ctx.beginPath();
        ctx.moveTo(x * size + pad, y * size + pad);
        ctx.lineTo(x * size + size - pad, y * size + size - pad);
        ctx.moveTo(x * size + size - pad, y * size + pad);
        ctx.lineTo(x * size + pad, y * size + size - pad);
        ctx.stroke();
      }
    }

    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(player.x * size + size / 2, player.y * size + size / 2, size * 0.32, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function mountSokoban(root: HTMLElement, onBack: () => void) {
  recordAttempt('sokoban');
  getStat('sokoban');

  root.innerHTML = `
    <div class="game-screen">
      <div class="sokoban-header">
        <div class="sokoban-info">
          <div class="info-item">
            <span class="info-label">Рівень</span>
            <span class="info-value"><b id="level-val">1</b> / ${SokobanGame.levelCount()}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Ходи</span>
            <span class="info-value"><b id="moves-val">0</b></span>
          </div>
        </div>
        <button class="home-btn" id="home-btn">
          <i data-lucide="home"></i>
          <span>Додому</span>
        </button>
      </div>

      <div class="sokoban-layout">
        <div class="sokoban-navcol">
          <button class="nav-btn" id="btn-prev"><i data-lucide="chevron-left"></i></button>
          <button class="nav-btn" id="btn-next"><i data-lucide="chevron-right"></i></button>
        </div>

        <div class="lcd-screen sokoban-screen">
          <div class="lcd-main">
            <canvas id="sokoban-canvas"></canvas>
            <div class="tetris-overlay hidden" id="sokoban-overlay">
              <div id="overlay-text">Рівень пройдено!</div>
              <button id="next-btn">Далі</button>
            </div>
          </div>
        </div>

        <div class="sokoban-side">
          <div class="dpad dpad-sm">
            <button class="dpad-btn dpad-up" id="btn-up"><i data-lucide="chevron-up"></i></button>
            <button class="dpad-btn dpad-left" id="btn-left"><i data-lucide="chevron-left"></i></button>
            <button class="dpad-btn dpad-center"></button>
            <button class="dpad-btn dpad-right" id="btn-right"><i data-lucide="chevron-right"></i></button>
            <button class="dpad-btn dpad-down" id="btn-down"><i data-lucide="chevron-down"></i></button>
          </div>

          <button class="rotate-btn small" id="btn-restart">
            <i data-lucide="rotate-ccw"></i>
            <span>СПОЧАТКУ</span>
          </button>
        </div>
      </div>
    </div>
  `;

  const canvas = root.querySelector('#sokoban-canvas') as HTMLCanvasElement;
  const levelVal = root.querySelector('#level-val')!;
  const movesVal = root.querySelector('#moves-val')!;
  const overlay = root.querySelector('#sokoban-overlay') as HTMLElement;
  const overlayText = root.querySelector('#overlay-text')!;

  const game = new SokobanGame(
    canvas,
    (level, moves) => {
      levelVal.textContent = `${level}`;
      movesVal.textContent = `${moves}`;
    },
    (level, isLast) => {
      recordScore('sokoban', level);
      overlayText.textContent = isLast ? 'Усі рівні пройдено!' : `Рівень ${level} пройдено!`;
      overlay.classList.remove('hidden');
    }
  );

  root.querySelector('#home-btn')!.addEventListener('click', () => onBack());

  root.querySelector('#next-btn')!.addEventListener('click', () => {
    overlay.classList.add('hidden');
    game.nextLevel();
  });

  const bind = (id: string, action: () => void) => {
    const btn = root.querySelector(id)!;
    btn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      action();
    });
    btn.addEventListener('click', action);
  };

  bind('#btn-up', () => game.move(0, -1));
  bind('#btn-down', () => game.move(0, 1));
  bind('#btn-left', () => game.move(-1, 0));
  bind('#btn-right', () => game.move(1, 0));
  bind('#btn-restart', () => {
    recordAttempt('sokoban');
    overlay.classList.add('hidden');
    game.restartLevel();
  });
  bind('#btn-prev', () => {
    overlay.classList.add('hidden');
    game.prevLevel();
  });
  bind('#btn-next', () => {
    overlay.classList.add('hidden');
    game.nextLevel();
  });

  const onResize = () => game.resize();
  window.addEventListener('resize', onResize);

  // keyboard (neovim-style): h=left, j=down, k=up, l=right, esc=restart
  const onKeyDown = (e: KeyboardEvent) => {
    switch (e.key) {
      case 'h':
      case 'ArrowLeft':
        game.move(-1, 0);
        e.preventDefault();
        break;
      case 'l':
      case 'ArrowRight':
        game.move(1, 0);
        e.preventDefault();
        break;
      case 'k':
      case 'ArrowUp':
        game.move(0, -1);
        e.preventDefault();
        break;
      case 'j':
      case 'ArrowDown':
        game.move(0, 1);
        e.preventDefault();
        break;
      case 'Escape':
        overlay.classList.add('hidden');
        game.restartLevel();
        break;
    }
  };
  document.addEventListener('keydown', onKeyDown);

  refreshIcons();
  game.loadLevel(SokobanGame.lastLevel());

  return {
    destroy() {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKeyDown);
    },
  };
}
