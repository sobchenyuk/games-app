# GAMES — Дорожня Аркада

Vanilla TypeScript + Vite. Без фреймворків. Одна HTML-сторінка, SPA через DOM.

## Структура

```
src/
  main.ts          — точка входу, роутер між іграми
  games.ts         — список ігор (GAMES[])
  home.ts          — головний екран
  icons.ts         — всі Lucide-іконки (tree-shaken, додавати сюди)
  style.css        — весь CSS проекту
  sound.ts         — звук
  profile.ts       — профіль гравця
  games/
    tetris.ts      — Тетріс
    sokoban.ts     — Сокобан (300 рівнів з sokoban-levels.ts)
    sokoban-levels.ts
    bounce.ts      — Боунс (Nokia-стиль, 50 рівнів)
    bloxx.ts       — Будівля
    memory.ts      — Мемори (пари карток)
```

## Як додати нову гру

1. `src/games/myGame.ts` — експортує `mountMyGame(root, onBack) → { destroy() }`
2. `src/games.ts` — додати запис в `GAMES[]`
3. `src/main.ts` — імпорт + `showMyGame()` + case в роутері
4. `src/icons.ts` — додати потрібні іконки в імпорт і `USED_ICONS`
5. `src/style.css` — CSS в кінець файлу

## Правила UI (обов'язково)

- **Мова**: весь текст тільки українською
- **Іконки**: тільки Lucide, імпортувати в `src/icons.ts`, викликати `refreshIcons()` після рендеру
- **Кнопка "Додому"**: у кожній грі, клас `home-btn`, іконка `home` + текст "Додому"
- **Тема**: світла, жовтий фон `#f6d743`, фіолетові кнопки `#8e44ff` / тінь `#6a2bc4`
- **Темні теми**: не використовувати
- **Цільовий пристрій**: Pixel 9 Pro XL (вертикальна орієнтація)

## Клавіатура (всі ігри)

- `hjkl` — neovim-рух (← ↓ ↑ →)
- `Escape` — повернутись додому
- Слухачі додавати через `document.addEventListener`, прибирати в `destroy()`

## CSS — ключові класи

| Клас | Призначення |
|------|-------------|
| `.game-screen` | корінь екрана гри, `flex column`, `height:100%` |
| `.sokoban-header` | хедер з інфо + кнопки, `position:relative` |
| `.sokoban-info` | рядок із лічильниками (flex row) |
| `.info-item` | один лічильник (іконка + значення) |
| `.home-btn` | фіолетова кнопка "Додому" |
| `.corner-btn` | кнопка у правому куті хедера |
| `.menu-btn` | кнопка модалки/меню |
| `.menu-btn.ghost` | сіра кнопка другорядної дії |
| `.lcd-screen` | зелений фрейм консолі з рамкою |
| `.lcd-main` | внутрішній flex-контейнер canvas |

## Bounce — особливості лейауту

Фрейм звужений по ширині, кнопки керування зовні фрейму:

```css
.bounce-layout { position: relative; }
.bounce-lcd { flex: 0 0 70%; width: 70%; height: 100%; margin-left: calc(15% + 25px); margin-right: auto; padding: 4px; }
.bounce-controls { position: absolute; inset: 0; display: flex; align-items: flex-end; justify-content: space-between; pointer-events: none; }
.bounce-controls .bounce-pad { pointer-events: auto; }
```

Кнопки керування: `bounce-move-btn` (64×64) і `bounce-jump-btn` (76×76), фіолетові, тінь знизу, ефект натискання translateY(4px).

## Memory — логіка

- 16 унікальних іконок Lucide для пар
- Сітки: 4×3 (6 пар), 4×4 (8 пар), 5×4 (10 пар) — вибираються випадково
- Рівні безкінечні, лічильник росте
- При вході — модалка "МЕМОРИ / Почати гру"
- Після рівня — тост 1.8с, потім автоматично наступний рівень
- 3D flip-анімація карток (CSS rotateY 180deg)
- Рубашка: фіолетова з `help-circle`; лице: біле з іконкою пари

## Доступні іконки Lucide (повний список)

`gamepad-2`, `user`, `blocks`, `spline`, `hash`, `home`, `package`, `circle`, `heart`, `key`, `chevron-left`, `chevron-right`, `chevron-up`, `chevron-down`, `chevrons-down`, `rotate-cw`, `rotate-ccw`, `building-2`, `star`, `trophy`, `zap`, `music`, `flame`, `sun`, `shield`, `gem`, `layers`, `help-circle`

## Що заплановано (available: false в games.ts)

- `snake` — Змійка
- `2048` — 2048
