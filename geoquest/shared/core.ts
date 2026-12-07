// Code shared by the web app and the API functions.
import raw from './countries.json';

export type Kind = 'un' | 'partial' | 'territory' | 'disputed' | 'continent';
export interface Country {
  code: string; cca3: string; name: string; official: string; native: string | null; alt: string[];
  capital: string[]; capLatLng: [number, number]; latlng: [number, number];
  region: string; subregion: string; continents: string[]; languages: string[];
  currencies: { code: string; name: string; symbol: string }[];
  borders: string[]; area: number; population: number; landlocked: boolean;
  kind: Kind; sovereign: string | null; status: string; tld: string | null; calling: string | null;
  drive: 'left' | 'right'; timezones: string[]; weekStart: string; demonym: string | null;
  gini: number | null; emoji: string; dot: boolean; hasShape: boolean;
}

export const COUNTRIES = raw as Country[];
export const BY_CODE: Record<string, Country> = Object.fromEntries(COUNTRIES.map((c) => [c.code, c]));
export const isState = (c: Country) => c.kind === 'un' || c.kind === 'partial';

// ---------- seeded randomness ----------
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle<T>(arr: T[], rand: () => number = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const pick = <T,>(arr: T[], rand: () => number = Math.random) => arr[Math.floor(rand() * arr.length)];
export const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);

// ---------- geometry ----------
const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
export function distanceKm(a: [number, number], b: [number, number]) {
  const [lat1, lon1] = a, [lat2, lon2] = b;
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function bearing(a: [number, number], b: [number, number]) {
  const [lat1, lon1] = a.map(rad), [lat2, lon2] = b.map(rad);
  const y = Math.sin(lon2 - lon1) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
export const ARROWS = ['⬆️', '↗️', '➡️', '↘️', '⬇️', '↙️', '⬅️', '↖️'];
export const arrowFor = (deg: number) => ARROWS[Math.round(deg / 45) % 8];
export const proximity = (km: number) => Math.max(0, Math.round(100 - (km / 20015) * 100));

/** Worldle-style feedback for a guess against a target, using country centres. */
export function compareGuess(guess: Country, target: Country) {
  const km = guess.code === target.code ? 0 : distanceKm(guess.latlng, target.latlng);
  return { km: Math.round(km), bearing: Math.round(bearing(guess.latlng, target.latlng)), proximity: proximity(km), correct: km === 0 };
}

/** GeoGuessr-style score: 5000 at the spot, about half at 1 400 km. */
export const pinScore = (km: number, scale = 2000) => Math.round(5000 * Math.exp(-km / scale));

// ---------- text matching ----------
export function normalize(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/\bsaint\b/g, 'st').replace(/\bst\./g, 'st')
    .replace(/\bthe\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}
export function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const NAME_INDEX: [string, string][] = COUNTRIES.flatMap((c) => [c.name, ...c.alt].map((n) => [normalize(n), c.code] as [string, string]));
export const namesOf = (code: string) => NAME_INDEX.filter(([, c]) => c === code).map(([n]) => n);

/** Does free text name this answer? Allows small typos on longer names. */
export function textMatches(input: string, accepted: string[]) {
  const q = normalize(input);
  if (!q) return false;
  return accepted.some((a) => {
    const n = normalize(a);
    if (n === q) return true;
    const tol = n.length >= 10 ? 2 : n.length >= 5 ? 1 : 0;
    return tol > 0 && levenshtein(n, q) <= tol;
  });
}
/** Resolve free text to a country code (exact name first, then close spellings). */
export function findCountry(input: string, pool?: Set<string>): string | null {
  const q = normalize(input);
  if (!q) return null;
  const cands = pool ? NAME_INDEX.filter(([, c]) => pool.has(c)) : NAME_INDEX;
  const exact = cands.find(([n]) => n === q);
  if (exact) return exact[1];
  let best: string | null = null, bd = Infinity;
  for (const [n, c] of cands) {
    const tol = n.length >= 10 ? 2 : n.length >= 5 ? 1 : 0;
    if (!tol) continue;
    const d = levenshtein(n, q);
    if (d <= tol && d < bd) { bd = d; best = c; }
  }
  return best;
}
/** Autocomplete suggestions: prefix matches first, then word and substring matches. */
export function suggest(input: string, pool: Country[], limit = 7): Country[] {
  const q = normalize(input);
  if (!q) return [];
  const scored: [number, Country][] = [];
  for (const c of pool) {
    let s = Infinity;
    for (const n of [c.name, ...c.alt].map(normalize)) {
      if (n.startsWith(q)) s = Math.min(s, n === c.name.toLowerCase() ? 0 : 1);
      else if (n.split(' ').some((w) => w.startsWith(q))) s = Math.min(s, 2);
      else if (n.includes(q)) s = Math.min(s, 3);
    }
    if (s < Infinity) scored.push([s, c]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, limit).map((x) => x[1]);
}

// ---------- border graph ----------
export function shortestPath(from: string, to: string, allowed?: Set<string>): string[] | null {
  const prev = new Map<string, string | null>([[from, null]]);
  const q = [from];
  while (q.length) {
    const cur = q.shift()!;
    if (cur === to) {
      const path = [];
      for (let c: string | null = to; c; c = prev.get(c)!) path.unshift(c);
      return path;
    }
    for (const nb of BY_CODE[cur]?.borders ?? []) {
      if (prev.has(nb) || (allowed && !allowed.has(nb) && nb !== to)) continue;
      prev.set(nb, cur);
      q.push(nb);
    }
  }
  return null;
}
