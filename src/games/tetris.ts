import { recordAttempt, recordScore, getStat } from '../profile';
import { refreshIcons } from '../icons';
import { sfx } from '../sound';

const COLS = 10;
const ROWS = 20;

type Cell = 0 | 1;

const LCD_INK = '#2f3b26';

const SHAPES: Record<string, { blocks: number[][][] }> = {
  I: { blocks: [
    [[0,1],[1,1],[2,1],[3,1]],
    [[2,0],[2,1],[2,2],[2,3]],
    [[0,2],[1,2],[2,2],[3,2]],
    [[1,0],[1,1],[1,2],[1,3]],
  ]},
  J: { blocks: [
    [[0,0],[0,1],[1,1],[2,1]],
    [[1,0],[2,0],[1,1],[1,2]],
    [[0,1],[1,1],[2,1],[2,2]],
    [[1,0],[1,1],[1,2],[0,2]],
  ]},
  L: { blocks: [
    [[2,0],[0,1],[1,1],[2,1]],
    [[1,0],[1,1],[1,2],[2,2]],
    [[0,1],[1,1],[2,1],[0,2]],
    [[0,0],[1,0],[1,1],[1,2]],
  ]},
  O: { blocks: [
    [[1,0],[2,0],[1,1],[2,1]],
    [[1,0],[2,0],[1,1],[2,1]],
    [[1,0],[2,0],[1,1],[2,1]],
    [[1,0],[2,0],[1,1],[2,1]],
  ]},
  S: { blocks: [
    [[1,0],[2,0],[0,1],[1,1]],
    [[1,0],[1,1],[2,1],[2,2]],
    [[1,1],[2,1],[0,2],[1,2]],
    [[0,0],[0,1],[1,1],[1,2]],
  ]},
  T: { blocks: [
    [[1,0],[0,1],[1,1],[2,1]],
    [[1,0],[1,1],[2,1],[1,2]],
    [[0,1],[1,1],[2,1],[1,2]],
    [[1,0],[0,1],[1,1],[1,2]],
  ]},
  Z: { blocks: [
    [[0,0],[1,0],[1,1],[2,1]],
    [[2,0],[1,1],[2,1],[1,2]],
    [[0,1],[1,1],[1,2],[2,2]],
    [[1,0],[0,1],[1,1],[0,2]],
  ]},
};

const SHAPE_KEYS = Object.keys(SHAPES);

interface Piece {
  type: string;
  rotation: number;
  x: number;
  y: number;
}

function randomPiece(): Piece {
  const type = SHAPE_KEYS[Math.floor(Math.random() * SHAPE_KEYS.length)];
  return { type, rotation: 0, x: 3, y: -2 };
}

function pieceCells(piece: Piece): number[][] {
  return SHAPES[piece.type].blocks[piece.rotation].map(([x, y]) => [x + piece.x, y + piece.y]);
}

export class TetrisGame {
  private board: Cell[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  private current: Piece = randomPiece();
  private next: Piece = randomPiece();
  private score = 0;
  private lines = 0;
  private dropInterval = 800;
  private dropTimer = 0;
  private lastTime = 0;
  private running = false;
  private paused = false;
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private nextCtx: CanvasRenderingContext2D;
  private nextCanvas: HTMLCanvasElement;
  private cellSize = 24;
  private rafId = 0;
  private onScoreChange: (score: number, lines: number) => void;
  private onGameOver: (score: number) => void;

  constructor(
    canvas: HTMLCanvasElement,
    nextCanvas: HTMLCanvasElement,
    onScoreChange: (score: number, lines: number) => void,
    onGameOver: (score: number) => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.nextCanvas = nextCanvas;
    this.nextCtx = nextCanvas.getContext('2d')!;
    this.onScoreChange = onScoreChange;
    this.onGameOver = onGameOver;
    this.resize();
  }

  resize() {
    const parent = this.canvas.parentElement!;
    const maxW = parent.clientWidth - 24;
    const maxH = parent.clientHeight - 24;
    this.cellSize = Math.floor(Math.min(maxW / COLS, maxH / ROWS));
    this.canvas.width = this.cellSize * COLS;
    this.canvas.height = this.cellSize * ROWS;
    this.nextCanvas.width = this.nextCanvas.clientWidth;
    this.nextCanvas.height = this.nextCanvas.clientHeight;
    this.draw();
  }

  start() {
    this.board = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
    this.current = randomPiece();
    this.next = randomPiece();
    this.score = 0;
    this.lines = 0;
    this.dropInterval = 800;
    this.running = true;
    this.paused = false;
    this.lastTime = performance.now();
    this.onScoreChange(this.score, this.lines);
    this.loop(this.lastTime);
  }

  stop() {
    this.running = false;
    this.paused = false;
    cancelAnimationFrame(this.rafId);
  }

  get isPaused() {
    return this.paused;
  }

  togglePause() {
    if (!this.running) return;
    this.paused = !this.paused;
    if (!this.paused) this.lastTime = performance.now();
    sfx.uiClick();
    this.draw();
  }

  private loop = (time: number) => {
    if (!this.running) return;
    if (this.paused) {
      this.lastTime = time;
      this.rafId = requestAnimationFrame(this.loop);
      return;
    }
    const delta = time - this.lastTime;
    this.lastTime = time;
    this.dropTimer += delta;
    if (this.dropTimer >= this.dropInterval) {
      this.dropTimer = 0;
      this.softDrop();
    }
    this.draw();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private collides(piece: Piece): boolean {
    for (const [x, y] of pieceCells(piece)) {
      if (x < 0 || x >= COLS || y >= ROWS) return true;
      if (y >= 0 && this.board[y][x]) return true;
    }
    return false;
  }

  private lockPiece() {
    for (const [x, y] of pieceCells(this.current)) {
      if (y < 0) {
        this.endGame();
        return;
      }
      this.board[y][x] = 1;
    }
    sfx.lock();
    this.cascadeSettle();
    this.current = this.next;
    this.next = randomPiece();
    if (this.collides(this.current)) {
      this.endGame();
    }
  }

  // after a piece locks, any overhanging cells (e.g. the dangling end of a J/L/T/S/Z
  // piece resting on uneven terrain) fall independently to fill gaps below them,
  // instead of staying stuck mid-air as a rigid block shape. Line clears can then
  // expose further gaps, so gravity and clearing alternate until the board is stable.
  private cascadeSettle() {
    let totalCleared = 0;
    while (true) {
      this.applyGravity();
      const cleared = this.clearLinesOnce();
      if (cleared === 0) break;
      sfx.lineClear(cleared);
      const points = [0, 100, 300, 500, 800][cleared] ?? 800;
      this.score += points;
      this.lines += cleared;
      this.dropInterval = Math.max(150, 800 - this.lines * 15);
      totalCleared += cleared;
    }
    if (totalCleared > 0) this.onScoreChange(this.score, this.lines);
  }

  // drop every filled cell in each column down to rest on whatever is below it,
  // collapsing gaps left under overhangs.
  private applyGravity() {
    for (let x = 0; x < COLS; x++) {
      const filledCount = this.board.reduce((n, row) => n + (row[x] ? 1 : 0), 0);
      for (let y = 0; y < ROWS; y++) {
        this.board[y][x] = y >= ROWS - filledCount ? 1 : 0;
      }
    }
  }

  private clearLinesOnce(): number {
    let cleared = 0;
    for (let y = ROWS - 1; y >= 0; y--) {
      if (this.board[y].every((c) => c !== 0)) {
        this.board.splice(y, 1);
        this.board.unshift(Array(COLS).fill(0));
        cleared++;
        y++;
      }
    }
    return cleared;
  }

  private endGame() {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    sfx.gameOver();
    recordScore('tetris', this.score);
    this.onGameOver(this.score);
  }

  moveLeft() {
    if (!this.running || this.paused) return;
    const p = { ...this.current, x: this.current.x - 1 };
    if (!this.collides(p)) {
      this.current = p;
      sfx.move();
    }
    this.draw();
  }

  moveRight() {
    if (!this.running || this.paused) return;
    const p = { ...this.current, x: this.current.x + 1 };
    if (!this.collides(p)) {
      this.current = p;
      sfx.move();
    }
    this.draw();
  }

  rotate() {
    if (!this.running || this.paused) return;
    const p = { ...this.current, rotation: (this.current.rotation + 1) % 4 };
    if (!this.collides(p)) {
      this.current = p;
      sfx.rotate();
    } else {
      const kicked = { ...p, x: p.x - 1 };
      if (!this.collides(kicked)) {
        this.current = kicked;
        sfx.rotate();
      } else {
        const kicked2 = { ...p, x: p.x + 1 };
        if (!this.collides(kicked2)) {
          this.current = kicked2;
          sfx.rotate();
        }
      }
    }
    this.draw();
  }

  softDrop() {
    if (!this.running || this.paused) return;
    const p = { ...this.current, y: this.current.y + 1 };
    if (!this.collides(p)) {
      this.current = p;
      sfx.softDrop();
    } else {
      this.lockPiece();
    }
    this.draw();
  }

  hardDrop() {
    if (!this.running || this.paused) return;
    let p = { ...this.current };
    while (!this.collides({ ...p, y: p.y + 1 })) {
      p = { ...p, y: p.y + 1 };
    }
    this.current = p;
    sfx.hardDrop();
    this.lockPiece();
    this.draw();
  }

  private draw() {
    const ctx = this.ctx;
    const size = this.cellSize;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (this.board[y][x]) {
          this.drawCell(ctx, x, y, size);
        }
      }
    }

    if (this.running) {
      const ghost = this.ghostPiece();
      for (const [x, y] of pieceCells(ghost)) {
        if (y >= 0) this.drawGhostCell(ctx, x, y, size);
      }
      for (const [x, y] of pieceCells(this.current)) {
        if (y >= 0) this.drawCell(ctx, x, y, size);
      }
    }

    ctx.strokeStyle = 'rgba(47,59,38,0.15)';
    for (let x = 0; x <= COLS; x++) {
      ctx.beginPath();
      ctx.moveTo(x * size, 0);
      ctx.lineTo(x * size, ROWS * size);
      ctx.stroke();
    }
    for (let y = 0; y <= ROWS; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * size);
      ctx.lineTo(COLS * size, y * size);
      ctx.stroke();
    }

    if (this.paused) {
      ctx.fillStyle = 'rgba(47,59,38,0.55)';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.fillStyle = '#fff';
      ctx.font = `700 ${Math.round(size * 1.1)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ПАУЗА', this.canvas.width / 2, this.canvas.height / 2);
    }

    this.drawNext();
  }

  private drawNext() {
    const ctx = this.nextCtx;
    const w = this.nextCanvas.width;
    const h = this.nextCanvas.height;
    ctx.clearRect(0, 0, w, h);
    const cells = SHAPES[this.next.type].blocks[0];
    const xs = cells.map((c) => c[0]);
    const ys = cells.map((c) => c[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const shapeW = maxX - minX + 1;
    const shapeH = maxY - minY + 1;
    const size = Math.floor(Math.min(w / (shapeW + 1), h / (shapeH + 1)));
    const offsetX = (w - shapeW * size) / 2;
    const offsetY = (h - shapeH * size) / 2;
    ctx.fillStyle = LCD_INK;
    for (const [cx, cy] of cells) {
      const x = offsetX + (cx - minX) * size;
      const y = offsetY + (cy - minY) * size;
      ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
    }
  }

  private ghostPiece(): Piece {
    let p = { ...this.current };
    while (!this.collides({ ...p, y: p.y + 1 })) {
      p = { ...p, y: p.y + 1 };
    }
    return p;
  }

  private drawCell(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
    ctx.fillStyle = LCD_INK;
    ctx.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  }

  private drawGhostCell(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
    ctx.strokeStyle = 'rgba(47,59,38,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x * size + 2, y * size + 2, size - 4, size - 4);
  }
}

export function mountTetris(root: HTMLElement, onBack: () => void) {
  recordAttempt('tetris');
  const stat = getStat('tetris');

  root.innerHTML = `
    <div class="game-screen">
      <div class="console-body">
        <button class="home-btn" id="home-btn">
          <i data-lucide="home"></i>
          <span>Додому</span>
        </button>

        <div class="lcd-screen">
          <div class="lcd-main">
            <canvas id="tetris-canvas"></canvas>
            <div class="tetris-overlay hidden" id="tetris-overlay">
              <div id="overlay-text">Гру закінчено</div>
              <button id="restart-btn">Ще раз</button>
            </div>
          </div>
          <div class="lcd-side">
            <div class="lcd-label">Далі</div>
            <canvas id="next-canvas"></canvas>
            <div class="lcd-divider"></div>
            <div class="lcd-label">Рахунок</div>
            <div class="lcd-digits" id="score-val">0</div>
            <div class="lcd-label">Рекорд</div>
            <div class="lcd-digits" id="best-val">${stat.bestScore}</div>
          </div>
        </div>

        <div class="console-controls">
          <div class="dpad">
            <button class="dpad-btn dpad-up" id="btn-drop"><i data-lucide="chevrons-down"></i></button>
            <button class="dpad-btn dpad-left" id="btn-left"><i data-lucide="chevron-left"></i></button>
            <button class="dpad-btn dpad-center"></button>
            <button class="dpad-btn dpad-right" id="btn-right"><i data-lucide="chevron-right"></i></button>
            <button class="dpad-btn dpad-down" id="btn-down"><i data-lucide="chevron-down"></i></button>
          </div>
          <div class="rotate-col">
            <button class="rotate-btn pause-btn" id="btn-pause">
              <i data-lucide="pause"></i>
              <span>ПАУЗА</span>
            </button>
            <button class="rotate-btn" id="btn-rotate">
              <i data-lucide="rotate-cw"></i>
              <span>ОБЕРТ</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvas = root.querySelector('#tetris-canvas') as HTMLCanvasElement;
  const nextCanvas = root.querySelector('#next-canvas') as HTMLCanvasElement;
  const scoreVal = root.querySelector('#score-val')!;
  const bestVal = root.querySelector('#best-val')!;
  const overlay = root.querySelector('#tetris-overlay') as HTMLElement;
  const overlayText = root.querySelector('#overlay-text')!;

  const game = new TetrisGame(
    canvas,
    nextCanvas,
    (score) => {
      scoreVal.textContent = `${score}`;
    },
    (score) => {
      overlayText.textContent = `Гру закінчено · Рахунок: ${score}`;
      overlay.classList.remove('hidden');
      const newStat = getStat('tetris');
      bestVal.textContent = `${newStat.bestScore}`;
    }
  );

  function startGame() {
    overlay.classList.add('hidden');
    recordAttempt('tetris');
    game.start();
    const pauseBtn = root.querySelector('#btn-pause')!;
    pauseBtn.innerHTML = '<i data-lucide="pause"></i><span>ПАУЗА</span>';
    refreshIcons();
  }

  root.querySelector('#home-btn')!.addEventListener('click', () => {
    game.stop();
    onBack();
  });

  root.querySelector('#restart-btn')!.addEventListener('click', startGame);

  const bind = (id: string, action: () => void) => {
    const btn = root.querySelector(id)!;
    btn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      action();
    });
    btn.addEventListener('click', action);
  };

  bind('#btn-left', () => game.moveLeft());
  bind('#btn-right', () => game.moveRight());
  bind('#btn-down', () => game.softDrop());
  bind('#btn-rotate', () => game.rotate());
  bind('#btn-drop', () => game.hardDrop());

  const pauseBtn = root.querySelector('#btn-pause') as HTMLButtonElement;
  bind('#btn-pause', () => {
    game.togglePause();
    pauseBtn.innerHTML = game.isPaused
      ? '<i data-lucide="play"></i><span>ГРАТИ</span>'
      : '<i data-lucide="pause"></i><span>ПАУЗА</span>';
    refreshIcons();
  });

  const onResize = () => game.resize();
  window.addEventListener('resize', onResize);

  // keyboard (neovim-style): h=left, l=right, j=down, k=up/rotate, space=drop, esc=restart
  const onKeyDown = (e: KeyboardEvent) => {
    switch (e.key) {
      case 'h':
      case 'ArrowLeft':
        game.moveLeft();
        e.preventDefault();
        break;
      case 'l':
      case 'ArrowRight':
        game.moveRight();
        e.preventDefault();
        break;
      case 'j':
      case 'ArrowDown':
        game.softDrop();
        e.preventDefault();
        break;
      case 'k':
      case 'ArrowUp':
        game.rotate();
        e.preventDefault();
        break;
      case ' ':
        game.hardDrop();
        e.preventDefault();
        break;
      case 'Escape':
        startGame();
        break;
    }
  };
  document.addEventListener('keydown', onKeyDown);

  refreshIcons();
  game.start();

  return {
    destroy() {
      game.stop();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKeyDown);
    },
  };
}
