// One engine for the question-and-answer modes: flags, capitals, outlines, spotlight and Fact Frenzy.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { rng, shuffle, textMatches, BY_CODE } from '../../shared/core';
import { makeQuestion, quizPool, type Question } from './questions';
import type { GameProps } from './types';
import WorldMap from '../components/WorldMap';
import { Flag, Shape } from '../components/bits';
import { play } from '../lib/sound';
import { fmtTime } from '../lib/pools';

const TIMED_MS = 90_000;

export default function Quiz({ mode, settings, seed, onDone }: GameProps) {
  const rand = useMemo(() => rng(seed), [seed]);
  const pool = useMemo(() => quizPool(mode.id, settings), [mode.id, settings]);
  const order = useMemo(() => shuffle(pool, rand), [pool, rand]);
  const total = settings.format === 'classic' ? (settings.length ? Math.min(settings.length, order.length) : order.length) : Infinity;

  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [lives, setLives] = useState(3);
  const [right, setRight] = useState<string[]>([]);
  const [wrong, setWrong] = useState<string[]>([]);
  const [review, setReview] = useState<{ code: string; ok: boolean; note?: string }[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [status, setStatus] = useState<'ask' | 'right' | 'wrong'>('ask');
  const [now, setNow] = useState(Date.now());
  const startRef = useRef(Date.now());
  const qStart = useRef(Date.now());
  const finished = useRef(false);

  const qRand = useMemo(() => rng(seed ^ (idx * 2654435761)), [seed, idx]);
  const q: Question | null = useMemo(() => {
    const c = order[idx % order.length];
    return c ? makeQuestion(mode.id, c, pool, settings, qRand) : null;
  }, [order, idx, mode.id, pool, settings, qRand]);

  const finish = useCallback((r = right, w = wrong, sc = score, rv = review) => {
    if (finished.current) return;
    finished.current = true;
    const n = r.length + w.length;
    play('win');
    onDone({
      score: Math.round(sc), accuracy: n ? r.length / n : 0, durationMs: Date.now() - startRef.current, right: r, wrong: w, review: rv,
      lines: [
        { label: 'Correct', value: `${r.length} / ${n}` },
        { label: 'Best streak', value: String(Math.max(bestStreak, streak)) },
      ],
      extra: settings.format === 'timed' ? { timedRight: r.length } : settings.format === 'survival' ? { survivalRight: r.length } : {},
    });
  }, [right, wrong, score, review, onDone, bestStreak, streak, settings.format]);

  // Clock for time attack.
  useEffect(() => {
    if (settings.format !== 'timed') return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [settings.format]);
  const left = TIMED_MS - (now - startRef.current);
  useEffect(() => { if (settings.format === 'timed' && left <= 0) finish(); }, [left, settings.format, finish]);

  const next = useCallback(() => {
    const done = settings.format === 'classic' ? idx + 1 >= total
      : settings.format === 'survival' ? lives <= 0 || idx + 1 >= order.length
      : left <= 0;
    if (done) { finish(); return; }
    setIdx((i) => i + 1);
    setPicked(null); setTyped(''); setStatus('ask');
    qStart.current = Date.now();
  }, [idx, total, lives, left, order.length, settings.format, finish]);

  const answer = (key: string | null, text?: string) => {
    if (!q || status !== 'ask') return;
    const ok = text !== undefined ? textMatches(text, q.accept) : key === q.answer;
    const secs = (Date.now() - qStart.current) / 1000;
    setPicked(key);
    if (ok) {
      const combo = 1 + Math.min(streak, 10) * 0.1;
      const pts = (100 + Math.max(0, 50 - secs * 5)) * combo * (text !== undefined ? 1.5 : 1);
      setScore((s) => s + pts);
      setStreak((s) => { setBestStreak((b) => Math.max(b, s + 1)); return s + 1; });
      setRight((r) => [...r, q.code]);
      setReview((r) => [...r, { code: q.code, ok: true, note: q.answerLabel }]);
      setStatus('right');
      play('right');
    } else {
      setStreak(0);
      setWrong((w) => [...w, q.code]);
      setReview((r) => [...r, { code: q.code, ok: false, note: q.answerLabel }]);
      setStatus('wrong');
      if (settings.format === 'survival') setLives((l) => l - 1);
      play('wrong');
    }
  };

  // Advance automatically after feedback.
  useEffect(() => {
    if (status === 'ask') return;
    const t = setTimeout(next, status === 'right' ? 900 : 2200);
    return () => clearTimeout(t);
  }, [status, next]);

  // Number keys pick choices; Enter skips the wait.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (status !== 'ask' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); next(); }
      const n = Number(e.key);
      if (status === 'ask' && q?.choices && n >= 1 && n <= q.choices.length) answer(q.choices[n - 1].key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!q) return <div className="panel">No questions for these settings.</div>;
  const c = BY_CODE[q.code];

  return (
    <div className="quiz">
      <div className="hud">
        {settings.format === 'classic' && <div className="hud-item">Question <b>{idx + 1}</b> / {total}</div>}
        {settings.format === 'timed' && <div className={`hud-item ${left < 10000 ? 'warn' : ''}`}>⏱ <b>{fmtTime(left)}</b></div>}
        {settings.format === 'survival' && <div className="hud-item lives">{'❤️'.repeat(Math.max(0, lives))}{'🤍'.repeat(3 - Math.max(0, lives))}</div>}
        <div className="hud-item">Score <b>{Math.round(score)}</b></div>
        <div className={`hud-item streak ${streak >= 3 ? 'hot' : ''}`}>🔥 {streak}</div>
        <button className="btn ghost sm" onClick={() => finish()}>End</button>
      </div>
      {settings.format === 'classic' && <div className="progress-bar"><i style={{ width: `${(idx / total) * 100}%` }} /></div>}
      {settings.format === 'timed' && <div className="progress-bar timer"><i style={{ width: `${Math.max(0, left / TIMED_MS) * 100}%` }} /></div>}

      <div className={`q-card ${status}`} key={idx}>
        <div className="q-text">{q.prompt.text}</div>
        {q.prompt.sub && <div className="q-sub">{q.prompt.sub}</div>}
        {q.prompt.kind === 'flag' && <Flag code={q.prompt.code!} size="xl" className="q-flag" />}
        {q.prompt.kind === 'shape' && <Shape code={q.prompt.code!} size={280} className="q-shape" />}
        {q.prompt.kind === 'map' && (
          <WorldMap region={settings.region} classes={{ [q.code]: 'target' }} focus={c.dot || c.area < 60000 ? q.code : null} focusZoom={c.dot ? 6 : 3} dots={false}
            className="q-map" />
        )}
        {q.prompt.kind === 'text' && q.prompt.code && mode.id === 'capitals' && <Flag code={q.prompt.code} size="md" className="q-mini-flag" />}

        {q.choices ? (
          <div className={`choices ${q.flagChoices ? 'flag-grid' : ''} ${q.choices.length === 2 ? 'two' : ''}`}>
            {q.choices.map((ch, i) => {
              const state = status === 'ask' ? '' : ch.key === q.answer ? 'correct' : ch.key === picked ? 'incorrect' : 'dim';
              return (
                <button key={ch.key} className={`choice ${state}`} onClick={() => answer(ch.key)} disabled={status !== 'ask'}>
                  <span className="kbd">{i + 1}</span>
                  {q.flagChoices ? <Flag code={ch.key} size="lg" /> : <>{ch.flag && q.prompt.kind !== 'flag' && <Flag code={ch.flag} size="xs" />}<span>{ch.label}</span></>}
                </button>
              );
            })}
          </div>
        ) : (
          <form className="typed" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) answer(null, typed); }}>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} disabled={status !== 'ask'} autoFocus placeholder="Type your answer and press Enter" autoComplete="off" spellCheck={false} />
            <button className="btn" disabled={status !== 'ask'}>Answer</button>
            <button type="button" className="btn ghost" disabled={status !== 'ask'} onClick={() => answer('__skip__')}>Skip</button>
          </form>
        )}

        {status !== 'ask' && (
          <div className={`feedback ${status}`} onClick={next}>
            <div>
              <b>{status === 'right' ? pickPraise(streak) : 'Not quite.'}</b>{' '}
              {status === 'wrong' && <>Answer: <b>{q.answerLabel}</b>. </>}
              {q.explain && <span className="muted">{q.explain}</span>}
            </div>
            <span className="muted small">Enter ↵</span>
          </div>
        )}
      </div>
    </div>
  );
}

const PRAISE = ['Correct!', 'Nice!', 'Spot on!', 'Brilliant!', 'Nailed it!', 'You’re on fire!', 'Unstoppable!'];
const pickPraise = (s: number) => PRAISE[Math.min(PRAISE.length - 1, Math.floor(s / 2))];
