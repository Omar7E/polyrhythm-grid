// Which puzzles run on a given day. The API holds the answers; the app only gets clues.
import { COUNTRIES, BY_CODE, hashString, rng, shuffle, isState, shortestPath } from './core';
import { LANDMARKS } from './landmarks';

export const DAILY_PUZZLES = ['shape', 'flag', 'hotcold', 'pins', 'hop'] as const;
export type DailyPuzzle = (typeof DAILY_PUZZLES)[number];
export const MAX_GUESSES: Record<DailyPuzzle, number> = { shape: 6, flag: 6, hotcold: 99, pins: 5, hop: 0 };

const EPOCH = Date.UTC(2026, 0, 1);
export const dayNumber = (day: string) => Math.floor((Date.parse(day + 'T00:00:00Z') - EPOCH) / 86400000) + 1;

const seeded = (day: string, what: string) => rng(hashString(`geoquest:${day}:${what}`));

// Cycle through a shuffled list so answers don't repeat until the list is used up.
function cycle(list: string[], day: string, what: string) {
  const n = dayNumber(day) - 1;
  const round = Math.floor(n / list.length);
  const order = shuffle(list, rng(hashString(`geoquest:${what}:${round}`)));
  return order[((n % list.length) + list.length) % list.length];
}

const SHAPE_POOL = COUNTRIES.filter((c) => isState(c) && c.hasShape && c.area > 8000).map((c) => c.code);
const FLAG_POOL = COUNTRIES.filter((c) => c.kind !== 'continent').map((c) => c.code);
const HOT_POOL = COUNTRIES.filter(isState).map((c) => c.code);
const MAINLAND = COUNTRIES.filter((c) => isState(c) && c.borders.length > 0).map((c) => c.code);

export function dailyAnswer(day: string, puzzle: DailyPuzzle) {
  switch (puzzle) {
    case 'shape': return { target: cycle(SHAPE_POOL, day, 'shape') };
    case 'flag': return { target: cycle(FLAG_POOL, day, 'flag') };
    case 'hotcold': return { target: cycle(HOT_POOL, day, 'hotcold') };
    case 'pins': return { places: dailyPlaces(day) };
    case 'hop': return dailyHop(day);
  }
}

export function dailyPlaces(day: string) {
  const r = seeded(day, 'pins');
  const lm = shuffle(LANDMARKS, r).slice(0, 3).map((l) => ({ label: l.name, sub: 'Landmark', lat: l.lat, lng: l.lng, code: l.code }));
  const caps = shuffle(COUNTRIES.filter(isState), r).slice(0, 2).map((c) => ({
    label: c.capital[0], sub: `Capital of ${c.name}`, lat: c.capLatLng[0], lng: c.capLatLng[1], code: c.code,
  }));
  return shuffle([...lm, ...caps], r);
}

export function dailyHop(day: string) {
  const r = seeded(day, 'hop');
  for (let i = 0; i < 500; i++) {
    const a = MAINLAND[Math.floor(r() * MAINLAND.length)], b = MAINLAND[Math.floor(r() * MAINLAND.length)];
    const p = shortestPath(a, b);
    if (p && p.length >= 5 && p.length <= 8) return { from: a, to: b, shortest: p.length - 2 };
  }
  return { from: 'FR', to: 'PL', shortest: 1 };
}

export const nameOf = (code: string) => BY_CODE[code]?.name ?? code;

/** Border Hop: how useful is a stop, and is the route complete? */
export function hopStatus(from: string, to: string, shortest: number, code: string): 'best' | 'close' | 'off' {
  const dFrom = shortestPath(from, code)?.length ?? 99, dTo = shortestPath(code, to)?.length ?? 99;
  const extra = dFrom + dTo - 3 - shortest; // 0 = lies on a shortest route
  return extra <= 0 ? 'best' : extra <= 2 ? 'close' : 'off';
}
export const hopComplete = (from: string, to: string, stops: string[]) => !!shortestPath(from, to, new Set(stops));
export const hopLimit = (shortest: number) => shortest + 4;
export const hopScore = (stops: number, shortest: number) => Math.max(100, 1000 - (stops - shortest) * 150);

/** A random Border Hop with 2 to 6 countries in between. */
export function randomHop(rand: () => number) {
  for (let i = 0; i < 2000; i++) {
    const a = MAINLAND[Math.floor(rand() * MAINLAND.length)], b = MAINLAND[Math.floor(rand() * MAINLAND.length)];
    const p = shortestPath(a, b);
    if (p && p.length >= 4 && p.length <= 8) return { from: a, to: b, shortest: p.length - 2 };
  }
  return { from: 'ES', to: 'PL', shortest: 2 };
}
