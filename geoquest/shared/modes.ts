// Game modes, shared so the API can validate scores and label leaderboards.
export type Skill = 'location' | 'flag' | 'capital' | 'shape' | 'facts' | 'borders' | 'recall';

export interface ModeInfo {
  id: string; name: string; tagline: string; icon: string; color: string;
  group: 'map' | 'flags' | 'capitals' | 'puzzles' | 'facts';
  skill: Skill;
  inspired?: string;
  /** Options the setup screen offers. */
  options: ('region' | 'pool' | 'answer' | 'format' | 'length' | 'source' | 'metric')[];
  maxScore: number;
}

export const MODES: ModeInfo[] = [
  { id: 'pinpoint', name: 'Pinpoint', tagline: 'We name it, you click it on the map.', icon: '📍', color: '#0e9f8e', group: 'map', skill: 'location', inspired: 'Seterra', options: ['region', 'pool', 'length', 'format'], maxScore: 200000 },
  { id: 'spotlight', name: 'Spotlight', tagline: 'A country lights up. Name it.', icon: '🔦', color: '#3b82f6', group: 'map', skill: 'location', options: ['region', 'pool', 'answer', 'length', 'format'], maxScore: 200000 },
  { id: 'sweep', name: 'World Sweep', tagline: 'Type every country you can before time runs out.', icon: '⏱️', color: '#f59e0b', group: 'map', skill: 'recall', inspired: 'Sporcle', options: ['region', 'pool'], maxScore: 300000 },
  { id: 'pindrop', name: 'Pin Drop', tagline: 'Drop a pin on famous places and capitals. Closer = more points.', icon: '🎯', color: '#ef4444', group: 'map', skill: 'location', inspired: 'GeoGuessr / OpenGuessr', options: ['source'], maxScore: 25000 },
  { id: 'flags', name: 'Flag Frenzy', tagline: 'See a flag, name the country.', icon: '🚩', color: '#e11d48', group: 'flags', skill: 'flag', options: ['region', 'pool', 'answer', 'length', 'format'], maxScore: 200000 },
  { id: 'flagpick', name: 'Spot the Flag', tagline: 'Pick the right flag out of the line-up.', icon: '🎌', color: '#db2777', group: 'flags', skill: 'flag', options: ['region', 'pool', 'length', 'format'], maxScore: 200000 },
  { id: 'flagreveal', name: 'Flag Reveal', tagline: 'Each wrong guess uncovers more of the flag.', icon: '🧩', color: '#9333ea', group: 'flags', skill: 'flag', inspired: 'Flagle', options: ['region', 'pool'], maxScore: 6000 },
  { id: 'capitals', name: 'Capital Quiz', tagline: 'Country → capital city.', icon: '🏛️', color: '#7c3aed', group: 'capitals', skill: 'capital', options: ['region', 'pool', 'answer', 'length', 'format'], maxScore: 200000 },
  { id: 'capitalsrev', name: 'Whose Capital?', tagline: 'Capital city → country.', icon: '🗝️', color: '#6366f1', group: 'capitals', skill: 'capital', options: ['region', 'pool', 'answer', 'length', 'format'], maxScore: 200000 },
  { id: 'shapes', name: 'Silhouette', tagline: 'Guess the country from its outline, with distance and direction hints.', icon: '🗺️', color: '#16a34a', group: 'puzzles', skill: 'shape', inspired: 'Worldle', options: ['region', 'pool'], maxScore: 6000 },
  { id: 'outlines', name: 'Outline Quiz', tagline: 'Rapid-fire shapes, multiple choice.', icon: '✏️', color: '#65a30d', group: 'puzzles', skill: 'shape', options: ['region', 'pool', 'answer', 'length', 'format'], maxScore: 200000 },
  { id: 'hotcold', name: 'Hot & Cold', tagline: 'Find the mystery country. The map glows warmer as you get closer.', icon: '🔥', color: '#ea580c', group: 'puzzles', skill: 'location', inspired: 'Globle', options: ['pool'], maxScore: 1000 },
  { id: 'hop', name: 'Border Hop', tagline: 'Travel from one country to another, only crossing land borders.', icon: '🦘', color: '#0891b2', group: 'puzzles', skill: 'borders', inspired: 'Travle', options: [], maxScore: 1000 },
  { id: 'neighbors', name: 'Neighbours', tagline: 'Name every country that shares a border.', icon: '🤝', color: '#0284c7', group: 'facts', skill: 'borders', options: ['region'], maxScore: 200000 },
  { id: 'higherlower', name: 'Higher or Lower', tagline: 'Bigger population? Larger area? Keep the streak alive.', icon: '📈', color: '#ca8a04', group: 'facts', skill: 'facts', options: ['metric', 'pool'], maxScore: 1000 },
  { id: 'trivia', name: 'Fact Frenzy', tagline: 'Currencies, languages, driving sides, dialing codes and more.', icon: '🧠', color: '#c026d3', group: 'facts', skill: 'facts', options: ['region', 'pool', 'length', 'format'], maxScore: 200000 },
];
export const MODE_BY_ID: Record<string, ModeInfo> = Object.fromEntries(MODES.map((m) => [m.id, m]));

export const REGIONS = ['World', 'Africa', 'Americas', 'Asia', 'Europe', 'Oceania'] as const;
export type Region = (typeof REGIONS)[number];
export const POOLS = { states: 'Countries (197)', all: 'Everything (250)', territories: 'Territories only' } as const;
export type Pool = keyof typeof POOLS;
export const FORMATS = { classic: 'Classic', timed: 'Time attack (90 s)', survival: 'Survival (3 lives)' } as const;
export type Format = keyof typeof FORMATS;

export interface GameSettings {
  region: Region; pool: Pool; answer: 'choice' | 'type'; format: Format; length: number;
  source: 'mixed' | 'landmarks' | 'capitals'; metric: 'population' | 'area' | 'density';
}
export const DEFAULT_SETTINGS: GameSettings = {
  region: 'World', pool: 'states', answer: 'choice', format: 'classic', length: 15, source: 'mixed', metric: 'population',
};
/** Leaderboard bucket: settings that change difficulty. */
export function variantOf(mode: ModeInfo, s: GameSettings): string {
  const parts: string[] = [];
  if (mode.options.includes('region')) parts.push(s.region);
  if (mode.options.includes('pool')) parts.push(s.pool);
  if (mode.options.includes('answer')) parts.push(s.answer);
  if (mode.options.includes('format')) parts.push(s.format);
  if (mode.options.includes('length') && s.format === 'classic') parts.push(String(s.length));
  if (mode.options.includes('source')) parts.push(s.source);
  if (mode.options.includes('metric')) parts.push(s.metric);
  return parts.join('·');
}
