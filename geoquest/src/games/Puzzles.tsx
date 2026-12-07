// Puzzle games. Each has a "board" (pure display + input) used both here and by the server-checked daily puzzles.
import { useMemo, useRef, useState } from 'react';
import type { Geometry } from 'geojson';
import { rng, shuffle, BY_CODE, compareGuess, COUNTRIES, isState, shortestPath } from '../../shared/core';
import { hopStatus, hopComplete, hopLimit, hopScore, randomHop } from '../../shared/daily';
import type { GameProps, GameResult } from './types';
import WorldMap from '../components/WorldMap';
import { CountryInput, EmptySlots, Flag, GuessRow, Shape, heat, CountryChip } from '../components/bits';
import { play } from '../lib/sound';
import { poolFor, fmt } from '../lib/pools';
import { useWorld } from '../lib/world';
import type { Region } from '../../shared/modes';

export interface WGuess { code: string; km: number; bearing: number; proximity: number; correct: boolean }
const ALL = COUNTRIES.filter((c) => c.kind !== 'continent');

// ---------- Silhouette & Flag Reveal boards ----------
export function ShapeBoard({ code, geometry, guesses, max = 6, done, answer, onGuess }: {
  code?: string; geometry?: Geometry; guesses: WGuess[]; max?: number; done: boolean; answer?: string | null; onGuess: (code: string) => void;
}) {
  const exclude = useMemo(() => new Set(guesses.map((g) => g.code)), [guesses]);
  return (
    <div className="puzzle">
      <div className="puzzle-art"><Shape code={done && answer ? answer : code} geometry={geometry} size={300} /></div>
      <div className="guesses">
        {guesses.map((g) => <GuessRow key={g.code} {...g} />)}
        {!done && <EmptySlots n={max - guesses.length} />}
      </div>
      {!done && <CountryInput pool={ALL} exclude={exclude} onPick={onGuess} placeholder={`Guess ${guesses.length + 1} of ${max}…`} />}
      {done && answer && <Reveal code={answer} solved={guesses.some((g) => g.correct)} />}
    </div>
  );
}

const TILE_ORDER_SEED = 7;
export function FlagRevealBoard({ src, guesses, max = 6, done, answer, onGuess, seed = TILE_ORDER_SEED }: {
  src: string; guesses: WGuess[]; max?: number; done: boolean; answer?: string | null; onGuess: (code: string) => void; seed?: number;
}) {
  const order = useMemo(() => shuffle([0, 1, 2, 3, 4, 5], rng(seed)), [seed]);
  const shown = done ? 6 : Math.min(6, guesses.length + 1);
  const open = new Set(order.slice(0, shown));
  const exclude = useMemo(() => new Set(guesses.map((g) => g.code)), [guesses]);
  return (
    <div className="puzzle">
      <div className="puzzle-art">
        <div className="flag-reveal">
          <img src={src} alt="Mystery flag" draggable={false} />
          <div className="tiles">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className={`tile ${open.has(i) ? 'open' : ''}`}><span>?</span></div>)}</div>
        </div>
      </div>
      <div className="guesses">
        {guesses.map((g) => <GuessRow key={g.code} {...g} />)}
        {!done && <EmptySlots n={max - guesses.length} />}
      </div>
      {!done && <CountryInput pool={ALL} exclude={exclude} onPick={onGuess} flags={false} placeholder={`Guess ${guesses.length + 1} of ${max}…`} />}
      {done && answer && <Reveal code={answer} solved={guesses.some((g) => g.correct)} />}
    </div>
  );
}

function Reveal({ code, solved }: { code: string; solved: boolean }) {
  const c = BY_CODE[code];
  return (
    <div className={`reveal-card ${solved ? 'win' : 'lose'}`}>
      <Flag code={code} size="md" />
      <div>
        <div className="muted small">{solved ? 'You got it!' : 'The answer was'}</div>
        <div className="reveal-name">{c.name}</div>
        <div className="muted small">{c.capital[0] ? `Capital: ${c.capital[0]} · ` : ''}{c.subregion}</div>
      </div>
      <CountryChip code={code} />
    </div>
  );
}

/** Five rounds of a guess-with-hints puzzle (Silhouette or Flag Reveal). */
function RoundsGame({ settings, seed, onDone, kind }: GameProps & { kind: 'shape' | 'flag' }) {
  const pool = useMemo(() => poolFor(settings, (c) => (kind === 'shape' ? c.hasShape && c.area > 1500 : true)), [settings, kind]);
  const targets = useMemo(() => shuffle(pool, rng(seed)).slice(0, 5), [pool, seed]);
  const [round, setRound] = useState(0);
  const [guesses, setGuesses] = useState<WGuess[]>([]);
  const [log, setLog] = useState<{ code: string; n: number; solved: boolean }[]>([]);
  const start = useRef(Date.now());
  const target = targets[round];
  const solved = guesses.some((g) => g.correct);
  const done = solved || guesses.length >= 6;

  const guess = (code: string) => {
    const fb = compareGuess(BY_CODE[code], target);
    const g = [...guesses, { code, ...fb }];
    setGuesses(g);
    play(fb.correct ? 'right' : g.length >= 6 ? 'wrong' : 'tick');
    if (fb.correct || g.length >= 6) setLog((l) => [...l, { code: target.code, n: g.length, solved: fb.correct }]);
  };
  const next = () => {
    if (round + 1 >= targets.length) {
      const score = log.reduce((s, r) => s + (r.solved ? (7 - r.n) * 200 : 0), 0);
      play('win');
      onDone({
        score, accuracy: log.filter((r) => r.solved).length / log.length, durationMs: Date.now() - start.current,
        right: log.filter((r) => r.solved).map((r) => r.code), wrong: log.filter((r) => !r.solved).map((r) => r.code),
        review: log.map((r) => ({ code: r.code, ok: r.solved, note: r.solved ? `${r.n} guess${r.n > 1 ? 'es' : ''}` : 'not found' })),
        lines: [{ label: 'Solved', value: `${log.filter((r) => r.solved).length} / ${log.length}` }, { label: 'Avg guesses', value: (log.reduce((s, r) => s + r.n, 0) / log.length).toFixed(1) }],
      });
      return;
    }
    setRound(round + 1);
    setGuesses([]);
  };
  if (!target) return <div className="panel">Not enough places for these settings.</div>;
  return (
    <div className="rounds">
      <div className="hud">
        <div className="hud-item">Round <b>{round + 1}</b> / {targets.length}</div>
        <div className="hud-item">Score <b>{log.reduce((s, r) => s + (r.solved ? (7 - r.n) * 200 : 0), 0)}</b></div>
        {done && <button className="btn" onClick={next}>{round + 1 >= targets.length ? 'See results' : 'Next round →'}</button>}
      </div>
      {kind === 'shape'
        ? <ShapeBoard key={round} code={target.code} guesses={guesses} done={done} answer={target.code} onGuess={guess} />
        : <FlagRevealBoard key={round} src={`/flags/${target.code}.svg`} seed={seed + round} guesses={guesses} done={done} answer={target.code} onGuess={guess} />}
      {done && <div className="mini-map"><WorldMap classes={{ [target.code]: 'target' }} focus={target.code} focusZoom={2} dots={false} /></div>}
    </div>
  );
}
export const Silhouette = (p: GameProps) => <RoundsGame {...p} kind="shape" />;
export const FlagReveal = (p: GameProps) => <RoundsGame {...p} kind="flag" />;

// ---------- Hot & Cold ----------
export interface HGuess { code: string; km: number; correct: boolean; adjacent?: boolean }
export function HotColdBoard({ guesses, done, answer, onGuess }: { guesses: HGuess[]; done: boolean; answer?: string | null; onGuess: (code: string) => void }) {
  const exclude = useMemo(() => new Set(guesses.map((g) => g.code)), [guesses]);
  const fills = Object.fromEntries(guesses.map((g) => [g.code, g.correct ? '#16a34a' : heat(g.km)]));
  const sorted = guesses.slice().sort((a, b) => a.km - b.km);
  const last = guesses[guesses.length - 1];
  const states = useMemo(() => COUNTRIES.filter(isState), []);
  return (
    <div className="hotcold">
      {!done && <CountryInput pool={states} exclude={exclude} onPick={onGuess} placeholder="Guess any country…" />}
      {last && !done && <div className="last-guess" style={{ borderColor: heat(last.km) }}><Flag code={last.code} size="xs" /> {BY_CODE[last.code].name}: <b>{last.adjacent ? 'touching! 🔥🔥' : `${fmt(last.km)} km`}</b></div>}
      <WorldMap fills={fills} focus={done ? answer ?? null : null} focusZoom={1.5} dots={false} tooltip={done || exclude} />
      <div className="heat-legend"><span>far</span><i /><span>touching</span></div>
      <div className="hot-list">
        {sorted.map((g) => (
          <div key={g.code} className="hot-row"><span className="swatch" style={{ background: g.correct ? '#16a34a' : heat(g.km) }} />
            <Flag code={g.code} size="xs" /> {BY_CODE[g.code].name}<span className="muted">{g.correct ? '🎯' : g.adjacent ? 'neighbour' : `${fmt(g.km)} km`}</span></div>
        ))}
      </div>
      {done && answer && <Reveal code={answer} solved />}
    </div>
  );
}

export function HotCold({ settings, seed, onDone }: GameProps) {
  const world = useWorld();
  const target = useMemo(() => {
    const pool = poolFor({ region: 'World', pool: settings.pool });
    return pool[Math.floor(rng(seed)() * pool.length)];
  }, [seed, settings.pool]);
  const [guesses, setGuesses] = useState<HGuess[]>([]);
  const start = useRef(Date.now());
  const done = guesses.some((g) => g.correct);
  const guess = (code: string) => {
    if (!world) return;
    const correct = code === target.code;
    const km = correct ? 0 : world.borderDistance(code, target.code);
    const g = [...guesses, { code, km, correct, adjacent: !correct && km === 0 }];
    setGuesses(g);
    play(correct ? 'win' : 'tick');
  };
  const finish = (gaveUp = false) => onDone({
    score: gaveUp ? 0 : Math.max(100, 1050 - guesses.length * 50), accuracy: gaveUp ? 0 : 1, durationMs: Date.now() - start.current,
    right: gaveUp ? [] : [target.code], wrong: gaveUp ? [target.code] : [],
    review: [{ code: target.code, ok: !gaveUp, note: gaveUp ? 'gave up' : `${guesses.length} guesses` }],
    lines: [{ label: 'Guesses', value: String(guesses.length) }],
    extra: gaveUp ? {} : { minHotGuesses: guesses.length },
  });
  return (
    <div>
      <div className="hud">
        <div className="hud-item">Guesses <b>{guesses.length}</b></div>
        {done ? <button className="btn" onClick={() => finish()}>See results</button>
          : <button className="btn ghost sm" onClick={() => { setGuesses((g) => [...g, { code: target.code, km: 0, correct: true }]); setTimeout(() => finish(true), 1500); }}>Reveal</button>}
      </div>
      <HotColdBoard guesses={guesses} done={done} answer={target.code} onGuess={guess} />
    </div>
  );
}

// ---------- Border Hop ----------
export interface HopGuess { code: string; status: 'best' | 'close' | 'off' }
const HOP_COLORS = { best: '#22c55e', close: '#f59e0b', off: '#ef4444' };
export function HopBoard({ from, to, shortest, guesses, done, solved, answer, onGuess }: {
  from: string; to: string; shortest: number; guesses: HopGuess[]; done: boolean; solved: boolean; answer?: string[] | null; onGuess: (code: string) => void;
}) {
  const exclude = useMemo(() => new Set([from, to, ...guesses.map((g) => g.code)]), [from, to, guesses]);
  const fills: Record<string, string> = { [from]: '#2563eb', [to]: '#7c3aed' };
  for (const g of guesses) fills[g.code] = HOP_COLORS[g.status];
  if (done && answer) for (const c of answer) if (!fills[c]) fills[c] = '#86efac';
  const rf = BY_CODE[from].region, rt = BY_CODE[to].region;
  const region = (rf === rt && rf !== 'Antarctic' ? rf : 'World') as Region;
  const states = useMemo(() => COUNTRIES.filter((c) => c.borders.length > 0), []);
  const limit = hopLimit(shortest);
  return (
    <div className="hop">
      <div className="hop-head">
        <CountryChip code={from} /> <span className="hop-arrow">→ {shortest} stop{shortest > 1 ? 's' : ''} at best →</span> <CountryChip code={to} />
      </div>
      {!done && <CountryInput pool={states} exclude={exclude} onPick={onGuess} placeholder={`Add a country to your route (${limit - guesses.length} left)…`} />}
      {done && <div className={`reveal-card ${solved ? 'win' : 'lose'}`}>{solved ? `Route complete with ${guesses.length} stop${guesses.length > 1 ? 's' : ''}!` : 'Out of guesses.'} {answer && <span className="muted">Shortest: {answer.map((c) => BY_CODE[c].name).join(' → ')}</span>}</div>}
      <WorldMap region={region} fills={fills} dots={false} tooltip={done || exclude} />
      <div className="hop-list">{guesses.map((g) => <span key={g.code} className={`chip hop-${g.status}`}><Flag code={g.code} size="xs" /> {BY_CODE[g.code].name}</span>)}</div>
      <p className="hint">🟩 on a shortest route · 🟧 a small detour · 🟥 off track. Only land borders count.</p>
    </div>
  );
}

export function BorderHop({ seed, onDone }: GameProps) {
  const puzzle = useMemo(() => randomHop(rng(seed)), [seed]);
  const [guesses, setGuesses] = useState<HopGuess[]>([]);
  const start = useRef(Date.now());
  const solved = hopComplete(puzzle.from, puzzle.to, guesses.map((g) => g.code));
  const done = solved || guesses.length >= hopLimit(puzzle.shortest);
  const guess = (code: string) => {
    const status = hopStatus(puzzle.from, puzzle.to, puzzle.shortest, code);
    const g = [...guesses, { code, status }];
    setGuesses(g);
    const win = hopComplete(puzzle.from, puzzle.to, g.map((x) => x.code));
    play(win ? 'win' : status === 'best' ? 'right' : status === 'close' ? 'pop' : 'wrong');
  };
  const answer = useMemo(() => shortestPath(puzzle.from, puzzle.to), [puzzle]);
  const finish = () => {
    const r: GameResult = {
      score: solved ? hopScore(guesses.length, puzzle.shortest) : 0, accuracy: solved ? puzzle.shortest / guesses.length : 0, durationMs: Date.now() - start.current,
      right: guesses.filter((g) => g.status === 'best').map((g) => g.code), wrong: guesses.filter((g) => g.status === 'off').map((g) => g.code),
      lines: [{ label: 'Stops used', value: `${guesses.length} (best ${puzzle.shortest})` }],
      extra: solved && guesses.length === puzzle.shortest ? { hopPerfect: 1 } : {},
    };
    onDone(r);
  };
  return (
    <div>
      <div className="hud">
        <div className="hud-item">Stops <b>{guesses.length}</b> / {hopLimit(puzzle.shortest)}</div>
        {done && <button className="btn" onClick={finish}>See results</button>}
      </div>
      <HopBoard {...puzzle} guesses={guesses} done={done} solved={solved} answer={done ? answer : null} onGuess={guess} />
    </div>
  );
}
