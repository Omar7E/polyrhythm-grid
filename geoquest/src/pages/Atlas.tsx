// The atlas: browse every country and territory on a map or globe, search, filter and sort; and a page per country.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { COUNTRIES, BY_CODE, normalize, isState, type Country } from '../../shared/core';
import { REGIONS, type Region } from '../../shared/modes';
import WorldMap from '../components/WorldMap';
import Globe from '../components/Globe';
import { Flag, Shape, CountryChip, Stat } from '../components/bits';
import { fmt, fmtBig, density, inRegion } from '../lib/pools';
import { useProgress, masteryOf } from '../lib/progress';
import { api } from '../lib/api';

type SortKey = 'name' | 'population' | 'area' | 'density' | 'borders';
const KINDS = { all: 'All', states: 'Sovereign states', territories: 'Territories' } as const;

export function Atlas() {
  const [q, setQ] = useState('');
  const [region, setRegion] = useState<Region>('World');
  const [kind, setKind] = useState<keyof typeof KINDS>('all');
  const [sort, setSort] = useState<SortKey>('name');
  const [view, setView] = useState<'map' | 'globe'>('map');
  const [sel, setSel] = useState<string | null>(null);
  const nav = useNavigate();

  const list = useMemo(() => {
    const nq = normalize(q);
    const out = COUNTRIES.filter((c) => (region === 'World' || inRegion(c, region))
      && (kind === 'all' || (kind === 'states' ? isState(c) : !isState(c)))
      && (!nq || [c.name, ...c.alt, ...c.capital].some((n) => normalize(n).includes(nq))));
    const val: Record<SortKey, (c: Country) => number | string> = {
      name: (c) => c.name, population: (c) => -c.population, area: (c) => -c.area, density: (c) => -density(c), borders: (c) => -c.borders.length,
    };
    return out.sort((a, b) => { const x = val[sort](a), y = val[sort](b); return x < y ? -1 : x > y ? 1 : 0; });
  }, [q, region, kind, sort]);
  const active = useMemo(() => new Set(list.map((c) => c.code)), [list]);
  const c = sel ? BY_CODE[sel] : null;

  return (
    <div className="page atlas">
      <div className="atlas-head">
        <div><h1>Atlas</h1><p className="muted">{COUNTRIES.length} countries, territories and Antarctica. Click anything to learn about it.</p></div>
        <div className="seg">
          <button className={`seg-btn ${view === 'map' ? 'on' : ''}`} onClick={() => setView('map')}>🗺️ Map</button>
          <button className={`seg-btn ${view === 'globe' ? 'on' : ''}`} onClick={() => setView('globe')}>🌐 Globe</button>
        </div>
      </div>
      <div className="atlas-filters">
        <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a country, territory or capital…" />
        <div className="seg">{REGIONS.map((r) => <button key={r} className={`seg-btn ${region === r ? 'on' : ''}`} onClick={() => setRegion(r)}>{r}</button>)}</div>
        <div className="seg">{(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => <button key={k} className={`seg-btn ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{KINDS[k]}</button>)}</div>
      </div>
      <div className="atlas-main">
        <div className="atlas-map">
          {view === 'map'
            ? <WorldMap region={region} active={active} onCountry={setSel} classes={sel ? { [sel]: 'target' } : {}} tooltip />
            : <Globe selected={sel} onCountry={setSel} />}
        </div>
        <aside className="atlas-side panel">
          {c ? (
            <>
              <Flag code={c.code} size="lg" />
              <h2>{c.name}</h2>
              <p className="muted small">{c.official}</p>
              <div className="facts-mini">
                <div><span>Capital</span><b>{c.capital.join(', ') || '—'}</b></div>
                <div><span>Population</span><b>{fmtBig(c.population)}</b></div>
                <div><span>Area</span><b>{fmtBig(c.area)} km²</b></div>
                <div><span>Region</span><b>{c.subregion}</b></div>
                <div><span>Status</span><b>{c.status}</b></div>
              </div>
              <button className="btn" onClick={() => nav(`/country/${c.code}`)}>Full profile →</button>
            </>
          ) : <p className="muted">Pick a country on the map or in the list.</p>}
        </aside>
      </div>
      <div className="list-head">
        <b>{list.length} results</b>
        <label className="muted small">Sort by <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="name">Name</option><option value="population">Population</option><option value="area">Area</option><option value="density">Density</option><option value="borders">Neighbours</option>
        </select></label>
      </div>
      <div className="country-grid">
        {list.map((x) => (
          <Link key={x.code} to={`/country/${x.code}`} className="country-card" onMouseEnter={() => view === 'map' && setSel(x.code)}>
            <Flag code={x.code} size="md" />
            <div><b>{x.name}</b><div className="muted small">{x.capital[0] ?? '—'} · {sort === 'area' ? `${fmtBig(x.area)} km²` : sort === 'density' ? `${fmt(Math.round(density(x)))}/km²` : sort === 'borders' ? `${x.borders.length} neighbours` : fmtBig(x.population)}</div></div>
            {!isState(x) && <span className="tag">territory</span>}
          </Link>
        ))}
      </div>
    </div>
  );
}

const SKILL_NAMES = { flag: 'Flag', capital: 'Capital', location: 'Location', shape: 'Outline', borders: 'Borders', facts: 'Facts', recall: 'Recall' } as const;

export function CountryPage() {
  const { code = '' } = useParams();
  const c = BY_CODE[code.toUpperCase()];
  const p = useProgress();
  const [global, setGlobal] = useState<{ skill: string; right_count: number; wrong_count: number }[] | null>(null);
  useEffect(() => {
    setGlobal(null);
    if (c) api<{ rows: { skill: string; right_count: number; wrong_count: number }[] }>(`/api/country-stats/${c.code}`, { auth: false }).then((r) => setGlobal(r.rows)).catch(() => {});
  }, [c]);
  if (!c) return <div className="page"><h1>Not found</h1><Link to="/explore">Back to the atlas</Link></div>;
  const territories = COUNTRIES.filter((x) => x.sovereign === c.code);
  const rankOf = (f: (x: Country) => number) => COUNTRIES.filter(isState).sort((a, b) => f(b) - f(a)).findIndex((x) => x.code === c.code) + 1;
  const popRank = isState(c) ? rankOf((x) => x.population) : 0, areaRank = isState(c) ? rankOf((x) => x.area) : 0;
  const m = masteryOf(p, c.code);

  return (
    <div className="page country-page">
      <div className="country-hero">
        <Flag code={c.code} size="xl" className="hero-flag" />
        <div>
          <div className="muted small">{c.subregion} · {c.status}</div>
          <h1>{c.name} <span className="emoji">{c.emoji}</span></h1>
          <p className="muted">{c.official}{c.native && c.native !== c.name ? ` · ${c.native}` : ''}</p>
          {c.sovereign && <p>Part of / associated with <CountryChip code={c.sovereign} /></p>}
        </div>
        {c.hasShape && <Shape code={c.code} size={170} className="hero-shape" />}
      </div>

      <div className="stat-row">
        <Stat label="Population" value={fmtBig(c.population)} sub={popRank ? `#${popRank} in the world` : undefined} />
        <Stat label="Area" value={`${fmt(Math.round(c.area))} km²`} sub={areaRank ? `#${areaRank} largest` : undefined} />
        <Stat label="Density" value={`${fmt(Math.round(density(c)))} /km²`} />
        <Stat label="Neighbours" value={String(c.borders.length)} sub={c.landlocked ? 'landlocked' : 'has a coastline'} />
      </div>

      <div className="country-cols">
        <div className="panel">
          <h3>Fact file</h3>
          <dl className="facts">
            <dt>Capital</dt><dd>{c.capital.join(', ') || '—'}</dd>
            <dt>Continent</dt><dd>{c.continents.join(', ')}</dd>
            <dt>Languages</dt><dd>{c.languages.join(', ') || '—'}</dd>
            <dt>Currency</dt><dd>{c.currencies.map((x) => `${x.name} (${x.code}${x.symbol ? ` ${x.symbol}` : ''})`).join(', ') || '—'}</dd>
            <dt>People</dt><dd>{c.demonym ?? '—'}</dd>
            <dt>Drives on the</dt><dd>{c.drive} {c.drive === 'left' ? '⬅️' : '➡️'}</dd>
            <dt>Dialling code</dt><dd>{c.calling ?? '—'}</dd>
            <dt>Internet domain</dt><dd>{c.tld ?? '—'}</dd>
            <dt>Time zones</dt><dd>{c.timezones.length > 3 ? `${c.timezones.length} zones, ${c.timezones[0]} to ${c.timezones[c.timezones.length - 1]}` : c.timezones.join(', ')}</dd>
            <dt>Week starts</dt><dd>{c.weekStart}</dd>
            {c.gini && <><dt>Gini index</dt><dd>{c.gini} <span className="muted small">(inequality, 0 = equal)</span></dd></>}
            <dt>Coordinates</dt><dd>{c.latlng[0].toFixed(1)}°, {c.latlng[1].toFixed(1)}°</dd>
            <dt>ISO codes</dt><dd>{c.code} · {c.cca3}</dd>
          </dl>
        </div>
        <div>
          <div className="panel">
            <h3>Where it is</h3>
            <WorldMap classes={{ [c.code]: 'target' }} focus={c.code} focusZoom={2} dots={false} tooltip onCountry={() => {}} />
          </div>
          {c.borders.length > 0 && <div className="panel"><h3>Neighbours</h3><div className="chips">{c.borders.map((b) => <CountryChip key={b} code={b} />)}</div></div>}
          {territories.length > 0 && <div className="panel"><h3>Territories and dependencies</h3><div className="chips">{territories.map((t) => <CountryChip key={t.code} code={t.code} />)}</div></div>}
          <div className="panel">
            <h3>Your knowledge</h3>
            {m == null ? <p className="muted">You haven’t been quizzed on {c.name} yet.</p> : (
              <div className="skill-bars">{Object.entries(p.mastery).map(([skill, rec]) => {
                const v = rec?.[c.code];
                if (!v) return null;
                return <div key={skill} className="skill-bar"><span>{SKILL_NAMES[skill as keyof typeof SKILL_NAMES]}</span><i><b style={{ width: `${(v[0] / (v[0] + v[1])) * 100}%` }} /></i><span className="muted small">{v[0]}/{v[0] + v[1]}</span></div>;
              })}</div>
            )}
            {global && global.length > 0 && (
              <p className="muted small">Everyone: {global.map((g) => `${SKILL_NAMES[g.skill as keyof typeof SKILL_NAMES] ?? g.skill} ${Math.round((g.right_count / (g.right_count + g.wrong_count)) * 100)}% right`).join(' · ')}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
