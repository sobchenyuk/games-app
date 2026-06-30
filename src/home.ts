import { GAMES } from './games';
import { getProfile } from './profile';
import { refreshIcons } from './icons';

export function renderHome(root: HTMLElement, onOpenGame: (gameId: string) => void) {
  const profile = getProfile();
  const statRows = Object.entries(profile.stats);

  root.innerHTML = `
    <div class="home">
      <h1><i data-lucide="gamepad-2"></i> Дорожня Аркада</h1>
      <div class="profile-card">
        <div class="profile-header">
          <div class="profile-avatar"><i data-lucide="user"></i></div>
          <div>
            <div class="profile-name">${profile.name}</div>
            <div class="profile-sub">Статистика ігор</div>
          </div>
        </div>
        ${
          statRows.length === 0
            ? '<div class="stats-empty">Ще немає зіграних партій</div>'
            : `
          <table class="stats-table">
            <thead>
              <tr><th>Гра</th><th>Спроби</th><th>Рекорд</th></tr>
            </thead>
            <tbody>
              ${statRows
                .map(([id, s]) => {
                  const title = GAMES.find((g) => g.id === id)?.title ?? id;
                  return `<tr><td>${title}</td><td>${s.attempts}</td><td>${s.bestScore}</td></tr>`;
                })
                .join('')}
            </tbody>
          </table>`
        }
      </div>

      <div class="game-grid" id="game-grid"></div>
    </div>
  `;

  const grid = root.querySelector('#game-grid')!;
  for (const game of GAMES) {
    const card = document.createElement('div');
    card.className = `game-card${game.available ? '' : ' disabled'}`;
    card.innerHTML = `
      <i data-lucide="${game.icon}" class="game-icon"></i>
      <div class="game-title">${game.title}</div>
    `;
    if (game.available) {
      card.addEventListener('click', () => onOpenGame(game.id));
    }
    grid.appendChild(card);
  }

  refreshIcons();
}
