import { refreshIcons } from '../icons';

const ALL_ICONS = [
  'heart', 'star', 'trophy', 'key', 'home', 'circle',
  'gamepad-2', 'package', 'building-2', 'blocks',
  'zap', 'music', 'flame', 'sun', 'shield', 'gem',
];

// Grid sizes for infinite levels — cycle randomly, max 5×4
const GRIDS = [
  { cols: 4, rows: 3 },
  { cols: 4, rows: 4 },
  { cols: 5, rows: 4 },
  { cols: 5, rows: 4 },
];

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function randomGrid() {
  return GRIDS[Math.floor(Math.random() * GRIDS.length)];
}

function buildCards(cols: number, rows: number): string[] {
  const pairs = (cols * rows) / 2;
  const icons = shuffle(ALL_ICONS).slice(0, pairs);
  return shuffle([...icons, ...icons]);
}

export function mountMemory(root: HTMLElement, onBack: () => void) {
  let level = 1;
  let moves = 0;
  let flipped: number[] = [];
  let matched: Set<number> = new Set();
  let locked = false;
  let cards: string[] = [];
  let cols = 0;
  let rows = 0;

  root.innerHTML = `
    <div class="game-screen memory-screen">
      <div class="memory-header">
        <div class="sokoban-info">
          <div class="info-item">
            <span class="info-label">Рівень</span>
            <span class="info-value"><b id="mem-level">1</b></span>
          </div>
          <div class="info-item">
            <span class="info-label">Ходів</span>
            <span class="info-value"><b id="mem-moves">0</b></span>
          </div>
          <div class="info-item">
            <span class="info-label">Пар</span>
            <span class="info-value"><b id="mem-pairs">0</b>/<span id="mem-pairs-total">0</span></span>
          </div>
        </div>
        <button class="home-btn" id="mem-home-btn">
          <i data-lucide="home"></i>
          <span>Додому</span>
        </button>
      </div>

      <div class="memory-field" id="memory-field"></div>

      <!-- entry modal -->
      <div class="memory-overlay" id="memory-start-overlay">
        <div class="memory-result">МЕМОРИ</div>
        <div class="memory-moves-result">Знайди всі пари карток</div>
        <button class="menu-btn" id="mem-start-btn">Почати гру</button>
      </div>

      <!-- level-done toast -->
      <div class="memory-overlay hidden" id="memory-done-overlay">
        <div class="memory-result" id="mem-done-text"></div>
        <div class="memory-moves-result" id="mem-done-moves"></div>
      </div>
    </div>
  `;

  const field = root.querySelector('#memory-field') as HTMLElement;
  const startOverlay = root.querySelector('#memory-start-overlay') as HTMLElement;
  const doneOverlay = root.querySelector('#memory-done-overlay') as HTMLElement;
  const levelEl = root.querySelector('#mem-level')!;
  const movesEl = root.querySelector('#mem-moves')!;
  const pairsEl = root.querySelector('#mem-pairs')!;
  const pairsTotalEl = root.querySelector('#mem-pairs-total')!;

  function updateHeader() {
    levelEl.textContent = `${level}`;
    movesEl.textContent = `${moves}`;
    pairsEl.textContent = `${matched.size / 2}`;
    pairsTotalEl.textContent = `${cards.length / 2}`;
  }

  function renderField() {
    const grid = randomGrid();
    cols = grid.cols;
    rows = grid.rows;
    cards = buildCards(cols, rows);
    flipped = [];
    matched = new Set();
    locked = false;
    moves = 0;

    field.style.setProperty('--mem-cols', String(cols));
    field.style.setProperty('--mem-rows', String(rows));
    field.innerHTML = cards.map((icon, i) => `
      <div class="mem-card" data-index="${i}">
        <div class="mem-card-inner">
          <div class="mem-card-back">
            <i data-lucide="help-circle"></i>
          </div>
          <div class="mem-card-front">
            <i data-lucide="${icon}"></i>
          </div>
        </div>
      </div>
    `).join('');

    updateHeader();
    refreshIcons();

    field.querySelectorAll('.mem-card').forEach(card => {
      card.addEventListener('click', () => onCardClick(card as HTMLElement));
    });
  }

  function onCardClick(card: HTMLElement) {
    if (locked) return;
    const i = Number(card.dataset.index);
    if (matched.has(i) || flipped.includes(i)) return;

    card.classList.add('flipped');
    flipped.push(i);

    if (flipped.length === 2) {
      moves++;
      updateHeader();
      locked = true;

      const [a, b] = flipped;
      if (cards[a] === cards[b]) {
        matched.add(a);
        matched.add(b);
        field.querySelector(`[data-index="${a}"]`)!.classList.add('matched');
        field.querySelector(`[data-index="${b}"]`)!.classList.add('matched');
        flipped = [];
        locked = false;
        updateHeader();

        if (matched.size === cards.length) {
          setTimeout(() => showDone(), 400);
        }
      } else {
        setTimeout(() => {
          field.querySelector(`[data-index="${a}"]`)!.classList.remove('flipped');
          field.querySelector(`[data-index="${b}"]`)!.classList.remove('flipped');
          flipped = [];
          locked = false;
        }, 900);
      }
    }
  }

  function showDone() {
    root.querySelector('#mem-done-text')!.textContent = `Рівень ${level} пройдено!`;
    root.querySelector('#mem-done-moves')!.textContent = `Ходів: ${moves}`;
    doneOverlay.classList.remove('hidden');
    setTimeout(() => {
      doneOverlay.classList.add('hidden');
      level++;
      renderField();
    }, 1800);
  }

  root.querySelector('#mem-home-btn')!.addEventListener('click', () => onBack());

  root.querySelector('#mem-start-btn')!.addEventListener('click', () => {
    startOverlay.classList.add('hidden');
    renderField();
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onBack();
  };
  document.addEventListener('keydown', onKey);

  // show entry modal, render field behind it
  renderField();
  refreshIcons();

  return {
    destroy() {
      document.removeEventListener('keydown', onKey);
    },
  };
}
