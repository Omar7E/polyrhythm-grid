// Player progress: per-country mastery, personal bests, streaks, achievements and flashcards.
// Kept in localStorage and synced to the server so it follows the player across devices.
import { useSyncExternalStore } from 'react';
import { api } from './api';
import { dayKey, BY_CODE, isState, COUNTRIES } from '../../shared/core';
import type { Skill } from '../../shared/modes';

export interface Progress {
  v: 1;
  mastery: Partial<Record<Skill, Record<string, [number, number]>>>; // code -> [right, wrong]
  best: Record<string, number>; // mode|variant -> score
  games: number;
  correct: number;
  days: string[];
  ach: Record<string, string>; // id -> day earned
  flash: Record<string, Record<string, [number, string]>>; // deck -> code -> [box, due day]
  stats: Record<string, number>; // assorted counters used by achievements
}
const KEY = 'gq.progress';
const empty = (): Progress => ({ v: 1, mastery: {}, best: {}, games: 0, correct: 0, days: [], ach: {}, flash: {}, stats: {} });

let state: Progress = (() => {
  try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return empty(); }
})();
const listeners = new Set<() => void>();
let syncTimer: number | undefined;

function commit(next: Progress, sync = true) {
  state = next;
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((l) => l());
  if (sync) {
    clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => { void api('/api/progress', { method: 'PUT', body: { data: state } }).catch(() => {}); }, 1500);
  }
}
export const getProgress = () => state;
export function useProgress(): Progress {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}

function merge(a: Progress, b: Progress): Progress {
  const out = empty();
  for (const p of [a, b]) {
    for (const [skill, m] of Object.entries(p.mastery ?? {}) as [Skill, Record<string, [number, number]>][]) {
      const t = (out.mastery[skill] ??= {});
      for (const [code, [r, w]] of Object.entries(m)) {
        const cur = t[code] ?? [0, 0];
        t[code] = [Math.max(cur[0], r), Math.max(cur[1], w)];
      }
    }
    for (const [k, v] of Object.entries(p.best ?? {})) out.best[k] = Math.max(out.best[k] ?? 0, v);
    for (const [k, v] of Object.entries(p.stats ?? {})) out.stats[k] = k.startsWith('min') ? Math.min(out.stats[k] ?? Infinity, v) : Math.max(out.stats[k] ?? 0, v);
    Object.assign(out.ach, p.ach ?? {});
    for (const [deck, cards] of Object.entries(p.flash ?? {})) {
      const t = (out.flash[deck] ??= {});
      for (const [code, card] of Object.entries(cards)) if (!t[code] || card[1] > t[code][1]) t[code] = card;
    }
  }
  out.games = Math.max(a.games, b.games);
  out.correct = Math.max(a.correct, b.correct);
  out.days = [...new Set([...(a.days ?? []), ...(b.days ?? [])])].sort().slice(-400);
  return out;
}

/** Pull the server copy once at start-up and merge it in. */
export async function syncProgress() {
  try {
    const r = await api<{ data: Progress | null }>('/api/progress');
    if (r.data) commit(merge(state, r.data));
    else commit(state);
  } catch { /* offline: keep local */ }
}

export interface Outcome { skill: Skill; right: string[]; wrong: string[]; mode: string; variant: string; score: number; accuracy: number; extra?: Record<string, number> }

/** Record a finished game. Returns achievements newly earned. */
export function recordGame(o: Outcome): string[] {
  const p: Progress = structuredClone(state);
  const m = (p.mastery[o.skill] ??= {});
  for (const c of o.right) { const v = (m[c] ??= [0, 0]); v[0]++; }
  for (const c of o.wrong) { const v = (m[c] ??= [0, 0]); v[1]++; }
  const k = `${o.mode}|${o.variant}`;
  p.best[k] = Math.max(p.best[k] ?? 0, o.score);
  p.games++;
  p.correct += o.right.length;
  const today = dayKey();
  if (!p.days.includes(today)) p.days.push(today);
  const s = p.stats;
  const bump = (key: string, n: number) => (s[key] = (s[key] ?? 0) + n);
  bump(`right.${o.skill}`, o.right.length);
  bump(`mode.${o.mode}`, 1);
  bump('territoriesRight', o.right.filter((c) => BY_CODE[c] && !isState(BY_CODE[c])).length);
  if (o.right.length + o.wrong.length >= 10 && o.wrong.length === 0) bump('perfect', 1);
  for (const [key, v] of Object.entries(o.extra ?? {})) {
    if (key.startsWith('min')) s[key] = Math.min(s[key] ?? Infinity, v);
    else s[key] = Math.max(s[key] ?? 0, v);
  }
  const earned = ACHIEVEMENTS.filter((a) => !p.ach[a.id] && a.test(p)).map((a) => a.id);
  for (const id of earned) p.ach[id] = today;
  commit(p);
  return earned;
}

export function recordDaily(puzzle: string, solved: boolean, guesses: number) {
  const p: Progress = structuredClone(state);
  const today = dayKey();
  if (!p.days.includes(today)) p.days.push(today);
  const s = p.stats;
  s[`daily.${puzzle}`] = (s[`daily.${puzzle}`] ?? 0) + 1;
  if (solved && puzzle === 'shape' && guesses === 1) s.shapeFirst = (s.shapeFirst ?? 0) + 1;
  s.dailyStreak = Math.max(s.dailyStreak ?? 0, streak(p.days));
  const earned = ACHIEVEMENTS.filter((a) => !p.ach[a.id] && a.test(p)).map((a) => a.id);
  for (const id of earned) p.ach[id] = today;
  commit(p);
  return earned;
}

export function setFlash(deck: string, code: string, box: number, due: string) {
  const p: Progress = structuredClone(state);
  (p.flash[deck] ??= {})[code] = [box, due];
  if (box >= 5) p.stats[`flashMaster.${deck}`] = Object.values(p.flash[deck]).filter(([b]) => b >= 5).length;
  commit(p);
}

export function streak(days: string[]) {
  const set = new Set(days);
  let n = 0;
  const d = new Date();
  if (!set.has(dayKey(d))) d.setUTCDate(d.getUTCDate() - 1);
  while (set.has(dayKey(d))) { n++; d.setUTCDate(d.getUTCDate() - 1); }
  return n;
}

/** 0..1 mastery for one country, across skills or for one skill. */
export function masteryOf(p: Progress, code: string, skill?: Skill) {
  const skills = skill ? [skill] : (Object.keys(p.mastery) as Skill[]);
  let r = 0, w = 0;
  for (const s of skills) { const v = p.mastery[s]?.[code]; if (v) { r += v[0]; w += v[1]; } }
  if (r + w === 0) return null;
  return (r / (r + w)) * Math.min(1, (r + w) / 3);
}

export const level = (xp: number) => {
  let lvl = 1, need = 100, acc = 0;
  while (xp >= acc + need) { acc += need; lvl++; need = Math.round(need * 1.18); }
  return { level: lvl, into: xp - acc, need };
};
export const TITLES = ['Tourist', 'Backpacker', 'Wayfarer', 'Explorer', 'Navigator', 'Cartographer', 'Globetrotter', 'Geographer', 'Atlas Master', 'World Sage'];
export const titleFor = (lvl: number) => TITLES[Math.min(TITLES.length - 1, Math.floor((lvl - 1) / 3))];

const statesCount = COUNTRIES.filter(isState).length;
const known = (p: Progress, skill: Skill) => Object.values(p.mastery[skill] ?? {}).filter(([r]) => r > 0).length;
export interface Achievement { id: string; icon: string; name: string; desc: string; test: (p: Progress) => boolean }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', icon: '🎒', name: 'First Steps', desc: 'Finish your first game', test: (p) => p.games >= 1 },
  { id: 'ten', icon: '🧭', name: 'Getting Around', desc: 'Finish 10 games', test: (p) => p.games >= 10 },
  { id: 'fifty', icon: '✈️', name: 'Frequent Flyer', desc: 'Finish 50 games', test: (p) => p.games >= 50 },
  { id: 'perfect', icon: '💎', name: 'Flawless', desc: 'A perfect round of 10+ questions', test: (p) => (p.stats.perfect ?? 0) >= 1 },
  { id: 'flags100', icon: '🚩', name: 'Vexillologist', desc: 'Name 100 flags correctly', test: (p) => (p.stats['right.flag'] ?? 0) >= 100 },
  { id: 'flagsall', icon: '🏳️‍🌈', name: 'Every Banner', desc: 'Get every sovereign state’s flag right at least once', test: (p) => known(p, 'flag') >= statesCount },
  { id: 'caps100', icon: '🏛️', name: 'Capital Collector', desc: 'Answer 100 capital questions correctly', test: (p) => (p.stats['right.capital'] ?? 0) >= 100 },
  { id: 'loc100', icon: '📍', name: 'Map Reader', desc: 'Locate 100 countries on the map', test: (p) => (p.stats['right.location'] ?? 0) >= 100 },
  { id: 'globe', icon: '🌍', name: 'Globetrotter', desc: 'Answer correctly about 150 different places', test: (p) => new Set(Object.values(p.mastery).flatMap((m) => Object.entries(m ?? {}).filter(([, v]) => v[0] > 0).map(([c]) => c))).size >= 150 },
  { id: 'islands', icon: '🏝️', name: 'Island Hopper', desc: 'Get 50 territories right', test: (p) => (p.stats.territoriesRight ?? 0) >= 50 },
  { id: 'sniper', icon: '🎯', name: 'Sharpshooter', desc: 'Drop a pin within 25 km', test: (p) => (p.stats.minPinKm ?? Infinity) <= 25 },
  { id: 'pin20k', icon: '🗺️', name: 'Human GPS', desc: 'Score 20 000+ in Pin Drop', test: (p) => (p.stats.pinTotal ?? 0) >= 20000 },
  { id: 'speed', icon: '⚡', name: 'Speed Demon', desc: '30+ correct in a time attack', test: (p) => (p.stats.timedRight ?? 0) >= 30 },
  { id: 'survivor', icon: '🛡️', name: 'Survivor', desc: 'Reach 40 in survival', test: (p) => (p.stats.survivalRight ?? 0) >= 40 },
  { id: 'sweep', icon: '🧹', name: 'Clean Sweep', desc: 'Name every country of a region in World Sweep', test: (p) => (p.stats.sweepComplete ?? 0) >= 1 },
  { id: 'sweepworld', icon: '👑', name: 'The Whole World', desc: 'Name all 197 countries in World Sweep', test: (p) => (p.stats.sweepWorld ?? 0) >= 1 },
  { id: 'hot', icon: '🔥', name: 'Hot Shot', desc: 'Solve Hot & Cold in 5 guesses or fewer', test: (p) => (p.stats.minHotGuesses ?? Infinity) <= 5 },
  { id: 'shape1', icon: '✂️', name: 'Silhouette Savant', desc: 'Guess a silhouette first try', test: (p) => (p.stats.shapeFirst ?? 0) >= 1 },
  { id: 'hop', icon: '🦘', name: 'Border Patrol', desc: 'Solve Border Hop with the shortest route', test: (p) => (p.stats.hopPerfect ?? 0) >= 1 },
  { id: 'hl20', icon: '📈', name: 'Number Cruncher', desc: 'Streak of 20 in Higher or Lower', test: (p) => (p.stats.hlStreak ?? 0) >= 20 },
  { id: 'streak3', icon: '📅', name: 'Habit Forming', desc: 'Play 3 days in a row', test: (p) => streak(p.days) >= 3 },
  { id: 'streak7', icon: '🔥', name: 'On Fire', desc: 'Play 7 days in a row', test: (p) => streak(p.days) >= 7 },
  { id: 'streak30', icon: '🌋', name: 'Unstoppable', desc: 'Play 30 days in a row', test: (p) => streak(p.days) >= 30 },
  { id: 'daily5', icon: '☀️', name: 'Daily Five', desc: 'Finish all five daily puzzles in a day', test: (p) => ['shape', 'flag', 'hotcold', 'pins', 'hop'].every((k) => (p.stats[`daily.${k}`] ?? 0) > 0) },
  { id: 'cards', icon: '🃏', name: 'Memory Palace', desc: 'Master 50 flashcards in one deck', test: (p) => Object.keys(p.stats).some((k) => k.startsWith('flashMaster.') && p.stats[k] >= 50) },
  { id: 'allmodes', icon: '🎲', name: 'Jack of All Trades', desc: 'Play every game mode', test: (p) => Object.keys(p.stats).filter((k) => k.startsWith('mode.')).length >= 16 },
];
