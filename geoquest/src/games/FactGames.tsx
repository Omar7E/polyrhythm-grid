// Neighbours (name all bordering countries) and Higher or Lower.
import { useMemo, useRef, useState } from 'react';
import { rng, shuffle, BY_CODE, normalize, namesOf, type Country } from '../../shared/core';
import type { GameProps } from './types';
import WorldMap from '../components/WorldMap';
import { Flag } from '../components/bits';
import { play } from '../lib/sound';
import { poolFor, fmtBig, density, fmt } from '../lib/pools';

export function Neighbors({ settings, seed, onDone }: GameProps) {
  const rounds = useMemo(() => shuffle(poolFor({ region: settings.region, pool: 'states' }, (c) => c.borders.length >= 2), rng(seed)).slice(0, 8), [settings.region, seed]);
  const [round, setRound] = useState(0);
  const [found, setFound] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [log, setLog] = useState<{ code: string; got: number; of: number }[]>([]);
  const [right, setRight] = useState<string[]>([]);
  const [wrong, setWrong] = useState<string[]>([]);
  const start = useRef(Date.now());
  const c = rounds[round];
  const index = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of c?.borders ?? []) for (const n of namesOf(b)) m.set(n, b);
    return m;
  }, [c]);
  if (!c) return <div className="panel">No countries with neighbours here.</div>;

  const onType = (v: string) => {
    const code = index.get(normalize(v));
    if (code && !found.includes(code)) {
      const f = [...found, code];
      setFound(f); setText(''); play('pop');
      if (f.length === c.borders.length) endRound(f);
    } else setText(v);
  };
  const endRound = (f = found) => {
    setRevealed(true);
    setLog((l) => [...l, { code: c.code, got: f.length, of: c.borders.length }]);
    setRight((r) => [...r, ...f]);
    setWrong((w) => [...w, ...c.borders.filter((b) => !f.includes(b))]);
    play(f.length === c.borders.length ? 'right' : 'wrong');
  };
  const next = () => {
    if (round + 1 >= rounds.length) {
      const got = log.reduce((s, r) => s + r.got, 0), of = log.reduce((s, r) => s + r.of, 0);
      play('win');
      onDone({
        score: got * 100 + log.filter((r) => r.got === r.of).length * 200, accuracy: of ? got / of : 0, durationMs: Date.now() - start.current, right, wrong,
        review: log.map((r) => ({ code: r.code, ok: r.got === r.of, note: `${r.got} of ${r.of} neighbours` })),
        lines: [{ label: 'Neighbours named', value: `${got} / ${of}` }, { label: 'Complete rounds', value: String(log.filter((r) => r.got === r.of).length) }],
      });
      return;
    }
    setRound(round + 1); setFound([]); setRevealed(false); setText('');
  };
  const fills: Record<string, string> = { [c.code]: '#2563eb' };
  for (const b of c.borders) if (found.includes(b)) fills[b] = '#22c55e'; else if (revealed) fills[b] = '#ef4444';
  return (
    <div className="mapgame">
      <div className="hud">
        <div className="hud-item big-prompt"><Flag code={c.code} size="sm" /> Neighbours of <b>{c.name}</b></div>
        <div className="hud-item"><b>{found.length}</b> / {c.borders.length}</div>
        <div className="hud-item">Round {round + 1} / {rounds.length}</div>
      </div>
      <div className="hud">
        <input className="sweep-input" value={text} onChange={(e) => onType(e.target.value)} disabled={revealed} autoFocus placeholder="Type a neighbouring country…" autoComplete="off" />
        {!revealed ? <button className="btn ghost" onClick={() => endRound()}>Reveal the rest</button> : <button className="btn" onClick={next}>{round + 1 >= rounds.length ? 'See results' : 'Next →'}</button>}
      </div>
      <WorldMap fills={fills} focus={c.code} focusZoom={1.6} tooltip={revealed} dots={false} />
      <div className="found-list">
        {c.borders.map((b) => found.includes(b) || revealed
          ? <span key={b} className={`chip ${found.includes(b) ? 'ok' : 'bad'}`}><Flag code={b} size="xs" /> {BY_CODE[b].name}</span>
          : <span key={b} className="chip blank">?</span>)}
      </div>
    </div>
  );
}

const METRICS = {
  population: { label: 'population', get: (c: Country) => c.population, show: (v: number) => fmtBig(v) + ' people' },
  area: { label: 'area', get: (c: Country) => c.area, show: (v: number) => fmtBig(v) + ' km²' },
  density: { label: 'population density', get: density, show: (v: number) => fmt(Math.round(v)) + ' per km²' },
};

export function HigherLower({ settings, seed, onDone }: GameProps) {
  const m = METRICS[settings.metric];
  const deck = useMemo(() => shuffle(poolFor({ region: 'World', pool: settings.pool }, (c) => m.get(c) > 0), rng(seed)), [settings.pool, seed, m]);
  const [i, setI] = useState(0);
  const [streak, setStreak] = useState(0);
  const [shown, setShown] = useState<null | 'right' | 'wrong'>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const start = useRef(Date.now());
  const a = deck[i % deck.length], b = deck[(i + 1) % deck.length];
  const pickSide = (higher: boolean) => {
    if (shown) return;
    const ok = higher ? m.get(b) >= m.get(a) : m.get(b) <= m.get(a);
    setShown(ok ? 'right' : 'wrong');
    play(ok ? 'right' : 'wrong');
    if (ok) {
      setStreak(streak + 1);
      setSeen((s) => [...s, b.code]);
      setTimeout(() => { setShown(null); setI(i + 1); }, 1300);
    } else {
      setTimeout(() => onDone({
        score: Math.min(1000, streak), accuracy: streak / (streak + 1), durationMs: Date.now() - start.current, right: seen, wrong: [b.code],
        lines: [{ label: 'Streak', value: String(streak) }, { label: 'Ended on', value: `${b.name}: ${m.show(m.get(b))}` }],
        extra: { hlStreak: streak },
      }), 1800);
    }
  };
  const Card = ({ c, reveal }: { c: Country; reveal: boolean }) => (
    <div className="hl-card">
      <Flag code={c.code} size="xl" />
      <div className="hl-name">{c.name}</div>
      <div className="hl-val">{reveal ? m.show(m.get(c)) : '?'}</div>
    </div>
  );
  return (
    <div>
      <div className="hud"><div className="hud-item">Streak <b>{streak}</b></div><div className="hud-item muted">Comparing {m.label}</div></div>
      <div className={`hl ${shown ?? ''}`}>
        <Card c={a} reveal />
        <div className="hl-mid">
          <div className="vs">VS</div>
          <p>Does <b>{b.name}</b> have a higher or lower {m.label}?</p>
          <button className="btn big up" onClick={() => pickSide(true)} disabled={!!shown}>▲ Higher</button>
          <button className="btn big down" onClick={() => pickSide(false)} disabled={!!shown}>▼ Lower</button>
        </div>
        <Card c={b} reveal={!!shown} />
      </div>
    </div>
  );
}
