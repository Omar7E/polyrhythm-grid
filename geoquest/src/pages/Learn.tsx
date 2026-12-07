// Flashcards with spaced repetition (Leitner boxes). Cards you know come back less often.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { dayKey, shuffle, type Country } from '../../shared/core';
import { REGIONS, type Region, type Pool, POOLS } from '../../shared/modes';
import { useProgress, setFlash } from '../lib/progress';
import { poolFor, fmtBig } from '../lib/pools';
import { Flag, Shape } from '../components/bits';
import WorldMap from '../components/WorldMap';
import { play } from '../lib/sound';

const DECKS = {
  flags: { name: 'Flags', icon: '🚩', front: 'flag', back: 'name' },
  capitals: { name: 'Capitals', icon: '🏛️', front: 'name', back: 'capital' },
  shapes: { name: 'Outlines', icon: '🗺️', front: 'shape', back: 'name' },
  locations: { name: 'Locations', icon: '📍', front: 'map', back: 'name' },
} as const;
type Deck = keyof typeof DECKS;
const INTERVALS = [0, 1, 2, 4, 8, 16, 32]; // days until the card returns, by box
const addDays = (n: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return dayKey(d); };

export default function Learn() {
  const p = useProgress();
  const [deck, setDeck] = useState<Deck>('flags');
  const [region, setRegion] = useState<Region>('World');
  const [pool, setPool] = useState<Pool>('states');
  const [session, setSession] = useState<Country[] | null>(null);
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [tally, setTally] = useState({ knew: 0, again: 0 });

  const cards = useMemo(() => poolFor({ region, pool }, (c) => (deck === 'capitals' ? !!c.capital[0] : deck === 'shapes' ? c.hasShape && c.area > 300 : true)), [region, pool, deck]);
  const today = dayKey();
  const state = p.flash[deck] ?? {};
  const boxes = [0, 0, 0, 0, 0, 0, 0];
  let due = 0, fresh = 0;
  for (const c of cards) {
    const s = state[c.code];
    if (!s) { fresh++; boxes[0]++; continue; }
    boxes[Math.min(6, s[0])]++;
    if (s[1] <= today) due++;
  }

  const start = () => {
    const dueCards = shuffle(cards.filter((c) => state[c.code] && state[c.code][1] <= today));
    const newCards = shuffle(cards.filter((c) => !state[c.code])).slice(0, Math.max(5, 20 - dueCards.length));
    setSession([...dueCards, ...newCards].slice(0, 25));
    setI(0); setFlipped(false); setTally({ knew: 0, again: 0 });
  };
  const grade = (knew: boolean) => {
    if (!session) return;
    const c = session[i];
    const box = knew ? Math.min(6, (state[c.code]?.[0] ?? 0) + 1) : 0;
    setFlash(deck, c.code, box, addDays(INTERVALS[box]));
    setTally((t) => ({ knew: t.knew + (knew ? 1 : 0), again: t.again + (knew ? 0 : 1) }));
    play(knew ? 'right' : 'pop');
    if (!knew) setSession([...session, c]); // see it again this session
    setFlipped(false);
    setI(i + 1);
  };

  if (session && i < session.length) {
    const c = session[i];
    const d = DECKS[deck];
    return (
      <div className="page learn">
        <div className="hud"><div className="hud-item">{d.icon} {d.name}</div><div className="hud-item">Card <b>{i + 1}</b> / {session.length}</div>
          <div className="hud-item">✅ {tally.knew} · 🔁 {tally.again}</div><button className="btn ghost sm" onClick={() => setSession(null)}>Stop</button></div>
        <div className={`flashcard ${flipped ? 'flipped' : ''}`} onClick={() => setFlipped(true)}>
          <div className="fc-face">
            {d.front === 'flag' && <Flag code={c.code} size="xl" />}
            {d.front === 'shape' && <Shape code={c.code} size={260} />}
            {d.front === 'map' && <WorldMap classes={{ [c.code]: 'target' }} focus={c.code} focusZoom={c.dot ? 5 : 1.5} dots={false} />}
            {d.front === 'name' && <div className="fc-big"><Flag code={c.code} size="md" /> {c.name}</div>}
            {!flipped && <p className="muted">Think of the answer, then tap to flip.</p>}
          </div>
          {flipped && (
            <div className="fc-back">
              <div className="fc-big">{d.back === 'capital' ? c.capital.join(' / ') : c.name}</div>
              <p className="muted">{c.subregion} · capital {c.capital[0] ?? '—'} · {fmtBig(c.population)} people</p>
              <div className="fc-grade">
                <button className="btn big down" onClick={(e) => { e.stopPropagation(); grade(false); }}>🔁 Again</button>
                <button className="btn big up" onClick={(e) => { e.stopPropagation(); grade(true); }}>✅ Knew it</button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="page learn">
      <h1>Flashcards</h1>
      <p className="muted">Spaced repetition: cards you know come back after 1, 2, 4, 8, 16, then 32 days. Cards you miss come straight back.</p>
      {session && <div className="panel all-done">Session done: {tally.knew} known, {tally.again} to review. <button className="btn" onClick={start}>Another round</button></div>}
      <div className="deck-grid">
        {(Object.keys(DECKS) as Deck[]).map((k) => (
          <button key={k} className={`deck ${deck === k ? 'on' : ''}`} onClick={() => setDeck(k)}>
            <span className="mode-icon">{DECKS[k].icon}</span><b>{DECKS[k].name}</b>
            <span className="muted small">{Object.values(p.flash[k] ?? {}).filter(([b]) => b >= 5).length} mastered</span>
          </button>
        ))}
      </div>
      <div className="panel setup">
        <div className="opt"><div className="opt-label">Region</div><div className="seg">{REGIONS.map((r) => <button key={r} className={`seg-btn ${region === r ? 'on' : ''}`} onClick={() => setRegion(r)}>{r}</button>)}</div></div>
        <div className="opt"><div className="opt-label">Include</div><div className="seg">{(Object.keys(POOLS) as Pool[]).map((k) => <button key={k} className={`seg-btn ${pool === k ? 'on' : ''}`} onClick={() => setPool(k)}>{POOLS[k]}</button>)}</div></div>
        <div className="leitner">
          {boxes.map((n, b) => <div key={b} className="box"><i style={{ height: `${(n / Math.max(1, cards.length)) * 100}%` }} /><span>{n}</span><small>{b === 0 ? 'new' : `box ${b}`}</small></div>)}
        </div>
        <div className="setup-foot">
          <span className="muted">{cards.length} cards · {due} due today · {fresh} new</span>
          <button className="btn big" onClick={start}>Study now ▶</button>
        </div>
      </div>
      <p className="muted small">Prefer testing yourself? Try <Link to="/play/flags">Flag Frenzy</Link> or <Link to="/play/capitals">Capital Quiz</Link>.</p>
    </div>
  );
}
