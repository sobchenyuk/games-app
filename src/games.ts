export interface GameDef {
  id: string;
  title: string;
  icon: string;
  available: boolean;
}

export const GAMES: GameDef[] = [
  { id: 'tetris', title: 'Тетріс', icon: 'blocks', available: true },
  { id: 'sokoban', title: 'Сокобан', icon: 'package', available: true },
  { id: 'bounce', title: 'Боунс', icon: 'circle', available: true },
  { id: 'bloxx', title: 'Будівля', icon: 'building-2', available: true },
  { id: 'memory', title: 'Мемори', icon: 'layers', available: true },
  { id: 'snake', title: 'Змійка', icon: 'spline', available: false },
  { id: '2048', title: '2048', icon: 'hash', available: false },
];
