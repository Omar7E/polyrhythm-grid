import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MODES, type ModeInfo } from '../../shared/modes';
import { COUNTRIES, isState, dayKey } from '../../shared/core';
import { dayNumber } from '../../shared/daily';
import { usePlayer } from '../lib/player';
import { useProgress, level, streak, titleFor } from '../lib/progress';
import { api } from '../lib/api';
import { fmt } from '../lib/pools';
import { Flag } from '../components/bits';

const GROUPS: { id: ModeInfo['group']; title: string; blurb: string }[] = [
  { id: 'map', title: 'Map games', blurb: 'Find it, name it, pin it.' },
  { id: 'flags', title: 'Flags', blurb: 'All 250 flags, from France to Tokelau.' },
  { id: 'capitals', title: 'Capitals', blurb: 'Every capital city on Earth.' },
  { id: 'puzzles', title: 'Puzzles', blurb: 'Deduction games with distance and direction clues.' },
  { id: 'facts', title: 'Facts & borders', blurb: 'Neighbours, numbers and trivia.' },
];

export default function Home() {
  const { me } = usePlayer();
  const p = useProgress();
  const lv = level(me?.xp ?? 0);
  const st = streak(p.days);
  const [global, setGlobal] = useState<{ players: number; games: number; today: number } | null>(null);
  useEffect(() => { api<{ players: number; games: number; today: number }>('/api/stats', { auth: false }).then(setGlobal).catch(() => {}); }, []);
  const featured = COUNTRIES.filter(isState)[dayNumber(dayKey()) % COUNTRIES.filter(isState).length];

  return (
    <div className="page home">
      <section className="hero">
        <div className="hero-text">
          <h1>How well do you <em>really</em> know the world?</h1>
          <p>{COUNTRIES.length} countries and territories, 16 game modes, a daily challenge and global leaderboards. Learn every flag, capital, outline and border.</p>
          <div className="hero-cta">
            <Link to="/daily" className="btn big">☀️ Daily challenge #{dayNumber(dayKey())}</Link>
            <Link to="/play/pinpoint" className="btn big alt">📍 Quick play</Link>
          </div>
          {global && <p className="muted small">{fmt(global.players)} explorers · {fmt(global.games)} games played · {fmt(global.today)} today</p>}
        </div>
        <div className="hero-card panel">
          <div className="lvl-row">
            <div className="lvl-badge">{lv.level}</div>
            <div>
              <div className="muted small">Level {lv.level} · {titleFor(lv.level)}</div>
              <div className="hero-name">{me?.home && <Flag code={me.home} size="xs" />} {me?.name ?? 'Explorer'}</div>
            </div>
          </div>
          <div className="xp-bar"><i style={{ width: `${(lv.into / lv.need) * 100}%` }} /></div>
          <div className="muted small">{fmt(lv.into)} / {fmt(lv.need)} XP to level {lv.level + 1}</div>
          <div className="mini-stats">
            <div><b>{st}</b><span>day streak 🔥</span></div>
            <div><b>{fmt(p.games)}</b><span>games</span></div>
            <div><b>{Object.keys(p.ach).length}</b><span>badges</span></div>
          </div>
          <Link to={`/country/${featured.code}`} className="featured">
            <Flag code={featured.code} size="md" />
            <div><div className="muted small">Country of the day</div><b>{featured.name}</b></div>
          </Link>
        </div>
      </section>

      {GROUPS.map((g) => (
        <section key={g.id} className="mode-group">
          <div className="group-head"><h2>{g.title}</h2><span className="muted">{g.blurb}</span></div>
          <div className="mode-grid">
            {MODES.filter((m) => m.group === g.id).map((m) => (
              <Link key={m.id} to={`/play/${m.id}`} className="mode-card" style={{ ['--mode' as string]: m.color }}>
                <span className="mode-icon">{m.icon}</span>
                <div>
                  <h3>{m.name}</h3>
                  <p>{m.tagline}</p>
                  {m.inspired && <span className="inspired">à la {m.inspired}</span>}
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}

      <section className="mode-group">
        <div className="group-head"><h2>Study</h2><span className="muted">Build real knowledge, not just high scores.</span></div>
        <div className="mode-grid">
          <Link to="/learn" className="mode-card" style={{ ['--mode' as string]: '#0f766e' }}><span className="mode-icon">🃏</span><div><h3>Flashcards</h3><p>Spaced repetition decks for flags, capitals, shapes and locations.</p></div></Link>
          <Link to="/explore" className="mode-card" style={{ ['--mode' as string]: '#1d4ed8' }}><span className="mode-icon">🌐</span><div><h3>Atlas</h3><p>Browse every country and territory on an interactive map and globe.</p></div></Link>
          <Link to="/profile" className="mode-card" style={{ ['--mode' as string]: '#b45309' }}><span className="mode-icon">🏅</span><div><h3>Your progress</h3><p>Mastery map, achievements and personal bests.</p></div></Link>
        </div>
      </section>
    </div>
  );
}
