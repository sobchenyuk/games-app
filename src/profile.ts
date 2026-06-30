export interface GameStat {
  attempts: number;
  bestScore: number;
  lastScore: number;
}

interface ProfileData {
  name: string;
  stats: Record<string, GameStat>;
}

const STORAGE_KEY = 'road-arcade:profile';

function load(): ProfileData {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return { name: 'Гравець', stats: {} };
  }
  try {
    return JSON.parse(raw) as ProfileData;
  } catch {
    return { name: 'Гравець', stats: {} };
  }
}

function save(data: ProfileData) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function getProfile(): ProfileData {
  return load();
}

export function recordAttempt(gameId: string): void {
  const data = load();
  const stat = data.stats[gameId] ?? { attempts: 0, bestScore: 0, lastScore: 0 };
  stat.attempts += 1;
  data.stats[gameId] = stat;
  save(data);
}

export function recordScore(gameId: string, score: number): void {
  const data = load();
  const stat = data.stats[gameId] ?? { attempts: 0, bestScore: 0, lastScore: 0 };
  stat.lastScore = score;
  if (score > stat.bestScore) stat.bestScore = score;
  data.stats[gameId] = stat;
  save(data);
}

export function getStat(gameId: string): GameStat {
  const data = load();
  return data.stats[gameId] ?? { attempts: 0, bestScore: 0, lastScore: 0 };
}
