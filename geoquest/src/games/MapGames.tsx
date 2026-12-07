// Map games: Pinpoint (click the named country), World Sweep (type them all), Pin Drop (place a pin).
import { useEffect, useMemo, useRef, useState } from 'react';
import { rng, shuffle, BY_CODE, isState, COUNTRIES, normalize, distanceKm, pinScore, namesOf } from '../../shared/core';
import { LANDMARKS } from '../../shared/landmarks';
import type { GameProps } from './types';
import WorldMap, { type Pin } from '../components/WorldMap';
import { Flag } from '../components/bits';
import { play } from '../lib/sound';
import { poolFor, fmt, fmtTime } from '../lib/pools';

const TRY_COLORS = ['#22c55e', '#facc15', '#fb923c', '#ef4444'];

export function Pinpoint({ settings, seed, onDone }: GameProps) {
  const pool = useMemo(() => poolFor(settings), [settings]);
  const order = useMemo(() => {
    const o = shuffle(pool, rng(seed));
    return settings.length ? o.slice(0, settings.length) : o;
  }, [pool, seed, settings.length]);
  const active = useMemo(() => new Set(pool.map((c) => c.code)), [pool]);
  const [idx, setIdx] = useState(0);
  const [tries, setTries] = useState(0);
  const [done, setDone] = useState<Record<string, number>>({}); // code -> tries used (0..3)
  const [flash, setFlash] = useState<{ code: string; ok: boolean } | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  const start = useRef(Date.now());
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);

  const target = order[idx];
  const finish = (d: Record<string, number>) => {
    const vals = Object.entries(d);
    const right = vals.filter(([, t]) => t < 3).map(([c]) => c), wrong = vals.filter(([, t]) => t >= 3).map(([c]) => c);
    const first = vals.filter(([, t]) => t === 0).length;
    const secs = (Date.now() - start.current) / 1000;
    const score = vals.reduce((s, [, t]) => s + [300, 150, 75, 0][t], 0) + Math.max(0, Math.round(order.length * 20 - secs)) * 5;
    play('win');
    onDone({
      score, accuracy: first / order.length, durationMs: Date.now() - start.current, right, wrong,
      review: order.map((c) => ({ code: c.code, ok: d[c.code] === 0, note: ['first try', 'second try', 'third try', 'missed'][d[c.code] ?? 3] })),
      lines: [{ label: 'First try', value: `${first} / ${order.length}` }, { label: 'Time', value: fmtTime(Date.now() - start.current) }],
    });
  };
  const advance = (d: Record<string, number>) => {
    setTries(0);
    setReveal(null);
    if (idx + 1 >= order.length) finish(d);
    else setIdx(idx + 1);
  };
  const click = (code: string) => {
    if (!target || reveal || done[code] !== undefined) return;
    if (code === target.code) {
      const d = { ...done, [code]: tries };
      setDone(d);
      setFlash({ code, ok: true });
      play('right');
      advance(d);
    } else {
      setFlash({ code, ok: false });
      play('wrong');
      if (tries + 1 >= 3) {
        const d = { ...done, [target.code]: 3 };
        setDone(d);
        setReveal(target.code);
        setTimeout(() => advance(d), 1800);
      } else setTries(tries + 1);
    }
  };
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 900); return () => clearTimeout(t); }, [flash]);

  const fills: Record<string, string> = {};
  for (const [c, t] of Object.entries(done)) fills[c] = TRY_COLORS[t];
  const classes: Record<string, string> = {};
  if (reveal) classes[reveal] = 'reveal';
  if (flash && !flash.ok) classes[flash.code] = 'wrong-flash';

  return (
    <div className="mapgame">
      <div className="hud">
        <div className="hud-item big-prompt">{target && <><Flag code={target.code} size="sm" /> Click <b>{target.name}</b></>}</div>
        <div className="hud-item">{idx + 1} / {order.length}</div>
        <div className="hud-item">Tries {'●'.repeat(3 - tries)}{'○'.repeat(tries)}</div>
        <div className="hud-item">⏱ {fmtTime(now - start.current)}</div>
        <button className="btn ghost sm" onClick={() => finish({ ...done, ...Object.fromEntries(order.slice(idx).map((c) => [c.code, 3])) })}>Give up</button>
      </div>
      <WorldMap region={settings.region} active={active} fills={fills} classes={classes} onCountry={click} />
      {flash && !flash.ok && <div className="toast bad">That’s {BY_CODE[flash.code]?.name}</div>}
      {reveal && <div className="toast bad">It was here: {BY_CODE[reveal].name}</div>}
      <p className="hint">Scroll or pinch to zoom, drag to pan. Small islands appear as dots. Three tries per place.</p>
    </div>
  );
}

export function Sweep({ settings, onDone }: GameProps) {
  const pool = useMemo(() => poolFor(settings), [settings]);
  const totalMs = Math.max(120, Math.min(900, pool.length * 4.5)) * 1000;
  const index = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of pool) for (const n of namesOf(c.code)) m.set(n, c.code);
    return m;
  }, [pool]);
  const [found, setFound] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [over, setOver] = useState(false);
  const [now, setNow] = useState(Date.now());
  const start = useRef(Date.now());
  const left = totalMs - (now - start.current);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);

  const end = (f = found) => {
    if (over) return;
    setOver(true);
    const missed = pool.filter((c) => !f.includes(c.code)).map((c) => c.code);
    const complete = missed.length === 0;
    const bonus = complete ? Math.round(Math.max(0, left) / 100) : 0;
    play('win');
    setTimeout(() => onDone({
      score: f.length * 100 + bonus, accuracy: f.length / pool.length, durationMs: Date.now() - start.current, right: f, wrong: missed,
      review: missed.map((c) => ({ code: c, ok: false, note: 'missed' })),
      lines: [{ label: 'Named', value: `${f.length} / ${pool.length}` }, { label: 'Time left', value: fmtTime(Math.max(0, left)) }],
      extra: { sweepComplete: complete ? 1 : 0, sweepWorld: complete && settings.region === 'World' && settings.pool === 'states' ? 1 : 0 },
    }), 1500);
  };
  useEffect(() => { if (left <= 0 && !over) end(); });

  const onType = (v: string) => {
    const code = index.get(normalize(v));
    if (code && !found.includes(code)) {
      const f = [...found, code];
      setFound(f);
      setText('');
      play('pop');
      if (f.length === pool.length) end(f);
    } else setText(v);
  };
  const fills = Object.fromEntries(found.map((c) => [c, '#22c55e']));
  if (over) for (const c of pool) if (!found.includes(c.code)) fills[c.code] = '#ef4444';
  const byRegion = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania', 'Antarctic'].map((r) => ({
    r, total: pool.filter((c) => c.region === r).length, got: found.filter((c) => BY_CODE[c].region === r).length,
  })).filter((x) => x.total);

  return (
    <div className="mapgame">
      <div className="hud">
        <input className="sweep-input" value={text} onChange={(e) => onType(e.target.value)} disabled={over} autoFocus placeholder="Type a country name…" autoComplete="off" spellCheck={false} />
        <div className="hud-item"><b>{found.length}</b> / {pool.length}</div>
        <div className={`hud-item ${left < 30000 ? 'warn' : ''}`}>⏱ <b>{fmtTime(left)}</b></div>
        <button className="btn ghost sm" onClick={() => end()} disabled={over}>Give up</button>
      </div>
      <div className="region-tally">
        {byRegion.map((x) => <span key={x.r} className="tally">{x.r} <b>{x.got}</b>/{x.total}</span>)}
      </div>
      <WorldMap region={settings.region} active={new Set(pool.map((c) => c.code))} fills={fills} tooltip={over} />
      <div className="found-list">{found.slice().reverse().map((c) => <span key={c} className="chip"><Flag code={c} size="xs" /> {BY_CODE[c].name}</span>)}</div>
    </div>
  );
}

interface Place { label: string; sub: string; lat: number; lng: number; code: string }
export function pinPlaces(source: string, seed: number): Place[] {
  const r = rng(seed);
  const lm = shuffle(LANDMARKS, r).map((l) => ({ label: l.name, sub: `Landmark · ${l.kind}`, lat: l.lat, lng: l.lng, code: l.code }));
  const caps = shuffle(COUNTRIES.filter((c) => isState(c) && c.capital[0]), r).map((c) => ({ label: c.capital[0], sub: `Capital of ${c.name}`, lat: c.capLatLng[0], lng: c.capLatLng[1], code: c.code }));
  if (source === 'landmarks') return lm.slice(0, 5);
  if (source === 'capitals') return caps.slice(0, 5);
  return shuffle([...lm.slice(0, 3), ...caps.slice(0, 2)], r);
}

export function PinDropBoard({ places, onGuess, results, onNext, finished }: {
  places: { label: string; sub: string }[];
  onGuess: (lat: number, lng: number) => void;
  results: { lat: number; lng: number; km: number; points: number; actual: [number, number] }[];
  onNext?: () => void;
  finished: boolean;
}) {
  const round = results.length;
  const [pin, setPin] = useState<[number, number] | null>(null);
  const [showing, setShowing] = useState(false);
  useEffect(() => { setPin(null); }, [round]);
  const current = places[Math.min(round, places.length - 1)];
  const last = results[results.length - 1];
  const reviewing = showing && last;
  const pins: Pin[] = [];
  const lines: { from: [number, number]; to: [number, number] }[] = [];
  if (finished) {
    results.forEach((r, i) => {
      pins.push({ lat: r.lat, lng: r.lng, type: 'guess' }, { lat: r.actual[0], lng: r.actual[1], type: 'actual', label: places[i].label });
      lines.push({ from: [r.lat, r.lng], to: r.actual });
    });
  } else if (reviewing) {
    pins.push({ lat: last.lat, lng: last.lng, type: 'guess' }, { lat: last.actual[0], lng: last.actual[1], type: 'actual', label: places[round - 1].label });
    lines.push({ from: [last.lat, last.lng], to: last.actual });
  } else if (pin) pins.push({ lat: pin[0], lng: pin[1], type: 'guess' });

  const total = results.reduce((s, r) => s + r.points, 0);
  return (
    <div className="mapgame pindrop">
      <div className="hud">
        {!finished && !reviewing && <div className="hud-item big-prompt">📍 Where is <b>{current.label}</b>? <span className="muted small">{current.sub}</span></div>}
        {!finished && reviewing && <div className="hud-item big-prompt"><b>{places[round - 1].label}</b>: {fmt(last.km)} km away · <b className="pts">+{fmt(last.points)}</b></div>}
        {finished && <div className="hud-item big-prompt">Final score <b className="pts">{fmt(total)}</b> / 25,000</div>}
        <div className="hud-item">Round {Math.min(round + (reviewing ? 0 : 1), places.length)} / {places.length}</div>
        <div className="hud-item">Score <b>{fmt(total)}</b></div>
        {!finished && !reviewing && <button className="btn" disabled={!pin} onClick={() => { if (pin) { onGuess(pin[0], pin[1]); setShowing(true); } }}>Guess</button>}
        {!finished && reviewing && <button className="btn" onClick={() => { setShowing(false); onNext?.(); }}>{round >= places.length ? 'See results' : 'Next'}</button>}
      </div>
      {reviewing && <div className="score-meter"><i style={{ width: `${(last.points / 5000) * 100}%` }} /></div>}
      <WorldMap onPoint={finished || reviewing ? undefined : (lat, lng) => { setPin([lat, lng]); play('tick'); }} pins={pins} lines={lines} dots={false} />
      {finished && (
        <div className="pin-table">
          {results.map((r, i) => <div key={i}><b>{places[i].label}</b><span>{fmt(r.km)} km</span><span className="pts">+{fmt(r.points)}</span></div>)}
        </div>
      )}
      {!finished && <p className="hint">Click the map to drop your pin, zoom in for precision, then press Guess. 5,000 points for a perfect hit.</p>}
    </div>
  );
}

export function PinDrop({ settings, seed, onDone }: GameProps) {
  const places = useMemo(() => pinPlaces(settings.source, seed), [settings.source, seed]);
  const [results, setResults] = useState<{ lat: number; lng: number; km: number; points: number; actual: [number, number] }[]>([]);
  const start = useRef(Date.now());
  const guess = (lat: number, lng: number) => {
    const p = places[results.length];
    const km = Math.round(distanceKm([lat, lng], [p.lat, p.lng]));
    const points = pinScore(km);
    play(points > 4000 ? 'right' : points > 1500 ? 'pop' : 'wrong');
    setResults((r) => [...r, { lat, lng, km, points, actual: [p.lat, p.lng] }]);
  };
  const next = () => {
    if (results.length < places.length) return;
    const total = results.reduce((s, r) => s + r.points, 0);
    onDone({
      score: total, accuracy: total / 25000, durationMs: Date.now() - start.current,
      right: places.filter((_, i) => results[i].points >= 2500).map((p) => p.code),
      wrong: places.filter((_, i) => results[i].points < 2500).map((p) => p.code),
      review: results.map((r, i) => ({ code: places[i].code, ok: r.points >= 2500, note: `${places[i].label}: ${fmt(r.km)} km, ${fmt(r.points)} pts` })),
      lines: [{ label: 'Average distance', value: `${fmt(Math.round(results.reduce((s, r) => s + r.km, 0) / results.length))} km` }, { label: 'Best pin', value: `${fmt(Math.min(...results.map((r) => r.km)))} km` }],
      extra: { minPinKm: Math.min(...results.map((r) => r.km)), pinTotal: total },
    });
  };
  return <PinDropBoard places={places} onGuess={guess} results={results} onNext={next} finished={false} />;
}
