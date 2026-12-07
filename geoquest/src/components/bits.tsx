// Small shared pieces: flags, silhouettes, the country autocomplete, guess rows.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { geoAzimuthalEqualArea, geoCentroid, geoPath } from 'd3-geo';
import type { Geometry } from 'geojson';
import { BY_CODE, suggest, arrowFor, type Country } from '../../shared/core';
import { useWorld } from '../lib/world';
import { fmt } from '../lib/pools';

export function Flag({ code, size = 'md', className = '', title }: { code: string; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; className?: string; title?: string }) {
  return <img className={`flag flag-${size} ${className}`} src={`/flags/${code}.svg`} alt={title ?? `Flag`} title={title} loading="lazy" draggable={false} />;
}

/** A country's outline, drawn on its own equal-area projection so it is not distorted. */
export function Shape({ code, geometry, size = 260, className = '', color }: { code?: string; geometry?: Geometry; size?: number; className?: string; color?: string }) {
  const world = useWorld();
  const geo = geometry ?? (code ? world?.features.get(code)?.geometry : undefined);
  const d = useMemo(() => {
    if (!geo) return '';
    const f = { type: 'Feature' as const, properties: {}, geometry: geo };
    const [lon, lat] = geoCentroid(f);
    const proj = geoAzimuthalEqualArea().rotate([-lon, -lat]).fitExtent([[10, 10], [size - 10, size - 10]], f);
    return geoPath(proj)(f) ?? '';
  }, [geo, size]);
  return (
    <svg className={`shape ${className}`} viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
      {d ? <path d={d} style={color ? { fill: color } : undefined} /> : <text x="50%" y="50%" textAnchor="middle">…</text>}
    </svg>
  );
}

export function CountryChip({ code, link = true }: { code: string; link?: boolean }) {
  const c = BY_CODE[code];
  if (!c) return null;
  const inner = <><Flag code={code} size="xs" /> {c.name}</>;
  return link ? <Link to={`/country/${code}`} className="chip">{inner}</Link> : <span className="chip">{inner}</span>;
}

/** Text box with country suggestions, like Worldle. */
export function CountryInput({ pool, onPick, exclude, placeholder = 'Type a country…', disabled, autoFocus = true, flags = true }: {
  pool: Country[]; onPick: (code: string) => void; exclude?: Set<string>; placeholder?: string; disabled?: boolean; autoFocus?: boolean; flags?: boolean;
}) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus && !disabled) ref.current?.focus({ preventScroll: true }); }, [autoFocus, disabled]);
  const list = useMemo(() => suggest(q, pool.filter((c) => !exclude?.has(c.code)), 7), [q, pool, exclude]);
  const choose = (c: Country | undefined) => {
    if (!c) return;
    onPick(c.code);
    setQ(''); setI(0);
    ref.current?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
    if (e.key === 'Enter') { e.preventDefault(); choose(list[i] ?? list[0]); }
    if (e.key === 'Escape') setQ('');
  };
  return (
    <div className="ac">
      <input ref={ref} value={q} disabled={disabled} placeholder={placeholder} onKeyDown={onKey}
        onChange={(e) => { setQ(e.target.value); setI(0); }} autoComplete="off" spellCheck={false} />
      {list.length > 0 && (
        <ul className="ac-list">
          {list.map((c, k) => (
            <li key={c.code} className={k === i ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); choose(c); }} onMouseEnter={() => setI(k)}>
              {flags && <Flag code={c.code} size="xs" />} {c.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Worldle-style guess row: name, distance, direction, proximity. */
export function GuessRow({ code, km, bearing, proximity, correct }: { code: string; km: number; bearing: number; proximity: number; correct: boolean }) {
  return (
    <div className={`guess-row ${correct ? 'win' : ''}`}>
      <span className="g-name"><Flag code={code} size="xs" /> {BY_CODE[code]?.name}</span>
      <span className="g-km">{correct ? '🎉' : `${fmt(km)} km`}</span>
      <span className="g-dir">{correct ? '✅' : arrowFor(bearing)}</span>
      <span className="g-prox"><i style={{ width: `${proximity}%` }} />{proximity}%</span>
    </div>
  );
}

export function EmptySlots({ n }: { n: number }) {
  return <>{Array.from({ length: Math.max(0, n) }, (_, k) => <div key={k} className="guess-row empty" />)}</>;
}

/** Colour for hot-and-cold distances: deep red when touching, pale yellow when far. */
export function heat(km: number) {
  const t = Math.min(1, Math.sqrt(km / 9000));
  const h = 0 + t * 50, l = 38 + t * 45, s = 85 - t * 20;
  return `hsl(${h} ${s}% ${l}%)`;
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return <div className="stat"><div className="stat-v">{value}</div><div className="stat-l">{label}</div>{sub && <div className="stat-s">{sub}</div>}</div>;
}
