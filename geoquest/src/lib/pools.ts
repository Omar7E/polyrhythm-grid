import { COUNTRIES, isState, type Country } from '../../shared/core';
import type { GameSettings, Pool, Region } from '../../shared/modes';

export function inRegion(c: Country, region: Region) {
  if (region === 'World') return c.kind !== 'continent';
  if (region === 'Oceania') return c.region === 'Oceania';
  return c.region === region;
}
export function inPool(c: Country, pool: Pool) {
  if (pool === 'states') return isState(c);
  if (pool === 'territories') return !isState(c) && c.kind !== 'continent';
  return true;
}
export function poolFor(s: Pick<GameSettings, 'region' | 'pool'>, extra: (c: Country) => boolean = () => true): Country[] {
  let list = COUNTRIES.filter((c) => inRegion(c, s.region) && inPool(c, s.pool) && extra(c));
  if (list.length < 4) list = COUNTRIES.filter((c) => inRegion(c, s.region) && c.kind !== 'continent' && extra(c));
  return list;
}

export const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString('en-US');
export function fmtBig(n: number) {
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 2) + ' bn';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + ' m';
  if (n >= 1e4) return Math.round(n / 1e3) + 'k';
  return fmt(Math.round(n));
}
export const density = (c: Country) => (c.area > 0 ? c.population / c.area : 0);
export const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
