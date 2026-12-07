// Leaderboards and the player profile.
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MODES, MODE_BY_ID } from '../../shared/modes';
import { COUNTRIES, isState, BY_CODE } from '../../shared/core';
import { api, tokenForTransfer, adoptToken } from '../lib/api';
import { usePlayer } from '../lib/player';
import { useProgress, level, streak, titleFor, ACHIEVEMENTS, masteryOf } from '../lib/progress';
import { fmt, fmtTime } from '../lib/pools';
import { Flag, Stat, CountryInput } from '../components/bits';
import WorldMap from '../components/WorldMap';

interface Row { name: string; home: string | null; score: number; accuracy?: number | null; duration_ms?: number | null; me: boolean }

export function Leaderboards() {
  const [params, setParams] = useSearchParams();
  const mode = params.get('mode') ?? 'xp';
  const period = params.get('period') ?? 'all';
  const [variant, setVariant] = useState(params.get('variant') ?? '');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [variants, setVariants] = useState<{ variant: string; players: number }[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setRows(null); setErr(null);
    const q = new URLSearchParams({ mode, period, variant });
    api<{ rows: Row[]; variants?: { variant: string; players: number }[] }>(`/api/leaderboard?${q}`).then((r) => {
      setRows(r.rows);
      setVariants(r.variants ?? []);
      if (mode !== 'xp' && !variant && r.variants?.length) setVariant(r.variants[0].variant);
    }).catch((e) => setErr(e.message));
  }, [mode, period, variant]);
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); n.set(k, v); if (k === 'mode') { n.delete('variant'); setVariant(''); } setParams(n); };

  return (
    <div className="page boards">
      <h1>Leaderboards</h1>
      <div className="board-modes">
        <button className={`seg-btn ${mode === 'xp' ? 'on' : ''}`} onClick={() => set('mode', 'xp')}>⭐ Overall XP</button>
        {MODES.map((m) => <button key={m.id} className={`seg-btn ${mode === m.id ? 'on' : ''}`} onClick={() => set('mode', m.id)}>{m.icon} {m.name}</button>)}
      </div>
      {mode !== 'xp' && (
        <div className="atlas-filters">
          <div className="seg">{['all', 'week', 'today'].map((p) => <button key={p} className={`seg-btn ${period === p ? 'on' : ''}`} onClick={() => set('period', p)}>{p === 'all' ? 'All time' : p === 'week' ? 'This week' : 'Today'}</button>)}</div>
          <label className="muted small">Settings <select value={variant} onChange={(e) => setVariant(e.target.value)}>
            {variant && !variants.some((v) => v.variant === variant) && <option value={variant}>{variant || 'default'}</option>}
            {variants.map((v) => <option key={v.variant} value={v.variant}>{v.variant || 'default'} ({v.players})</option>)}
          </select></label>
        </div>
      )}
      <div className="panel">
        {err && <p className="muted">{err}</p>}
        {!rows && !err && <p className="muted">Loading…</p>}
        {rows && rows.length === 0 && <p className="muted">No scores yet. <Link to={`/play/${mode === 'xp' ? 'pinpoint' : mode}`}>Be the first!</Link></p>}
        {rows && rows.length > 0 && (
          <table className="board">
            <thead><tr><th>#</th><th>Player</th><th className="num">{mode === 'xp' ? 'XP' : 'Score'}</th>{mode !== 'xp' && <><th className="num">Accuracy</th><th className="num">Time</th></>}</tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i} className={r.me ? 'me' : ''}>
                <td>{i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td>
                <td>{r.home && <Flag code={r.home} size="xs" />} {r.name}{mode === 'xp' && <span className="muted small"> · Lv {level(r.score).level}</span>}</td>
                <td className="num"><b>{fmt(r.score)}</b></td>
                {mode !== 'xp' && <><td className="num muted">{r.accuracy != null ? `${Math.round(r.accuracy * 100)}%` : ''}</td><td className="num muted">{r.duration_ms ? fmtTime(r.duration_ms) : ''}</td></>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {mode !== 'xp' && <Link className="btn" to={`/play/${mode}`}>Play {MODE_BY_ID[mode]?.name} →</Link>}
    </div>
  );
}

export function Profile() {
  const { me, update, online } = usePlayer();
  const p = useProgress();
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [transfer, setTransfer] = useState('');
  const [showToken, setShowToken] = useState(false);
  const lv = level(me?.xp ?? 0);
  const states = useMemo(() => COUNTRIES.filter(isState), []);
  const fills = useMemo(() => {
    const f: Record<string, string> = {};
    for (const c of COUNTRIES) {
      const m = masteryOf(p, c.code);
      if (m != null) f[c.code] = `hsl(${Math.round(m * 130)} 70% ${55 - m * 12}%)`;
    }
    return f;
  }, [p]);
  const mastered = Object.values(fills).length;
  const bests = Object.entries(p.best).sort((a, b) => b[1] - a[1]).slice(0, 12);

  const save = async (patch: { name?: string; home?: string | null }) => {
    try { await update(patch); setMsg('Saved!'); } catch (e) { setMsg((e as Error).message); }
    setTimeout(() => setMsg(null), 2000);
  };

  return (
    <div className="page profile">
      <div className="profile-head panel">
        <div className="lvl-badge big">{lv.level}</div>
        <div className="grow">
          <div className="muted small">Level {lv.level} · {titleFor(lv.level)}{me?.rank ? ` · #${me.rank} of ${fmt(me.players ?? 0)} explorers` : ''}</div>
          <h1>{me?.home && <Flag code={me.home} size="sm" />} {me?.name ?? 'Explorer'}</h1>
          <div className="xp-bar"><i style={{ width: `${(lv.into / lv.need) * 100}%` }} /></div>
          <div className="muted small">{fmt(me?.xp ?? 0)} XP total · {fmt(lv.need - lv.into)} to next level</div>
        </div>
      </div>

      <div className="stat-row">
        <Stat label="Day streak" value={`${streak(p.days)} 🔥`} />
        <Stat label="Games played" value={fmt(p.games)} />
        <Stat label="Correct answers" value={fmt(p.correct)} />
        <Stat label="Places practised" value={`${mastered} / ${COUNTRIES.length}`} />
      </div>

      <div className="panel">
        <h3>Your knowledge map</h3>
        <p className="muted small">Green = you know it well, red = keeps tripping you up, grey = not practised yet.</p>
        <WorldMap fills={fills} tooltip dots />
      </div>

      <div className="panel">
        <h3>Achievements <span className="muted small">{Object.keys(p.ach).length} / {ACHIEVEMENTS.length}</span></h3>
        <div className="ach-grid">
          {ACHIEVEMENTS.map((a) => (
            <div key={a.id} className={`ach ${p.ach[a.id] ? 'on' : ''}`} title={p.ach[a.id] ? `Earned ${p.ach[a.id]}` : 'Locked'}>
              <span>{a.icon}</span><div><b>{a.name}</b><div className="muted small">{a.desc}</div></div>
            </div>
          ))}
        </div>
      </div>

      {bests.length > 0 && (
        <div className="panel">
          <h3>Personal bests</h3>
          <table className="board"><tbody>{bests.map(([k, v]) => {
            const [m, variant] = k.split('|');
            return <tr key={k}><td>{MODE_BY_ID[m]?.icon} {MODE_BY_ID[m]?.name}</td><td className="muted small">{variant}</td><td className="num"><b>{fmt(v)}</b></td></tr>;
          })}</tbody></table>
        </div>
      )}

      <div className="panel settings">
        <h3>Profile</h3>
        {!online && <p className="muted small">Offline: changes need the server.</p>}
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save({ name }); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={me?.name ?? 'Your name'} maxLength={24} />
          <button className="btn">Rename</button>
        </form>
        <div className="row">
          <span className="muted">Home flag:</span> {me?.home ? <><Flag code={me.home} size="sm" /> {BY_CODE[me.home]?.name}</> : 'none'}
          <div className="grow"><CountryInput pool={states} onPick={(c) => void save({ home: c })} placeholder="Pick your country…" autoFocus={false} /></div>
        </div>
        {msg && <p className="muted small">{msg}</p>}
        <h3>Play on another device</h3>
        <p className="muted small">Your account is this secret key. Copy it to another device to carry over your XP, ranks and progress. Keep it private.</p>
        <div className="row">
          {showToken ? <input readOnly value={tokenForTransfer() ?? ''} onFocus={(e) => e.target.select()} /> : <button className="btn ghost" onClick={() => setShowToken(true)}>Show my key</button>}
        </div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (transfer.trim()) { adoptToken(transfer); location.reload(); } }}>
          <input value={transfer} onChange={(e) => setTransfer(e.target.value)} placeholder="Paste a key from another device" />
          <button className="btn ghost">Use key</button>
        </form>
      </div>
    </div>
  );
}
