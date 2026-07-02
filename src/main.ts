import './style.css';
import { renderHome } from './home';
import { mountTetris } from './games/tetris';
import { mountSokoban } from './games/sokoban';
import { mountBounce } from './games/bounce';
import { mountBloxx } from './games/bloxx';
import { mountMemory } from './games/memory';

const app = document.querySelector<HTMLDivElement>('#app')!;

let current: { destroy(): void } | null = null;

function leave() {
  if (current) {
    current.destroy();
    current = null;
  }
}

function showHome() {
  leave();
  renderHome(app, (gameId) => {
    if (gameId === 'tetris') showTetris();
    else if (gameId === 'sokoban') showSokoban();
    else if (gameId === 'bounce') showBounce();
    else if (gameId === 'bloxx') showBloxx();
    else if (gameId === 'memory') showMemory();
  });
}

function showTetris() {
  leave();
  current = mountTetris(app, () => showHome());
}

function showSokoban() {
  leave();
  current = mountSokoban(app, () => showHome());
}

function showBounce() {
  leave();
  current = mountBounce(app, () => showHome());
}

function showBloxx() {
  leave();
  current = mountBloxx(app, () => showHome());
}

function showMemory() {
  leave();
  current = mountMemory(app, () => showHome());
}

showHome();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    import('virtual:pwa-register').then(({ registerSW }) => {
      registerSW({ immediate: true });
    }).catch(() => {});
  });
}
