// Five daily puzzles, the same for everyone. Answers stay on the server; every guess is checked there.
import { useEffect, useMemo, useState } from 'react';
import type { Geometry } from 'geojson';
import { api } from '../lib/api';
import { recordDaily, ACHIEVEMENTS } from '../lib/progress';
import { ShapeBoard, FlagRevealBoard, HotColdBoard, HopBoard, type WGuess, type HGuess, type HopGuess } from '../games/Puzzles';
import { PinDropBoard } from '../games/MapGames';
import { arrowFor } from '../../shared/core';
import { fmt } from '../lib/pools';
import { play } from '../lib/sound';
import { Flag } from '../components/bits';
import { usePlayer } from '../lib/player';

type Puzzle = 'shape' | 'flag' | 'hotcold' | 'pins' | 'hop';
interface PState {
  puzzle: Puzzle; guesses: Record<string, unknown>[]; done: boolean; solved: boolean; score: number; max: number;
  answer?: string | string[] | null;
  clue?: { geometry?: Geometry; svg?: string; places?: { label: string; sub: string }[]; from?: string; to?: string; shortest?: number };
}
interface Daily { day: string; number: number; puzzles: Record<Puzzle, PState> }
interface Stats {
  puzzles: { puzzle: string; players: number; solved: number; avg_score: number }[];
  distribution: { puzzle: string; n: number; count: number }[];
  leaderboard: { name: string; home: string | null; total: number; puzzles: number; me: boolean }[];
}

const TABS: { id: Puzzle; icon: string; name: string; how: string }[] = [
  { id: 'shape', icon: '🗺️', name: 'Silhouette', how: 'Name the country from its outline. 6 guesses, with distance and direction after each.' },
  { id: 'flag', icon: '🧩', name: 'Flag Reveal', how: 'One tile of the flag shows. Each wrong guess uncovers another.' },
  { id: 'hotcold', icon: '🔥', name: 'Hot & Cold', how: 'Find the mystery country. Guesses glow hotter the closer their border is.' },
  { id: 'pins', icon: '🎯', name: 'Pin Drop', how: 'Five places, one pin each. Up to 5,000 points a pin.' },
  { id: 'hop', icon: '🦘', name: 'Border Hop', how: 'Connect the two countries using only land borders.' },
];

export default function DailyPage() {
  const [data, setData] = useState<Daily | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Puzzle>('shape');
  const [stats, setStats] = useState<Stats | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const { refresh } = usePlayer();

  const loadStats = () => api<Stats>('/api/daily-stats').then(setStats).catch(() => {});
  useEffect(() => {
    api<Daily>('/api/daily').then((d) => {
      setData(d);
      const firstOpen = TABS.find((t) => !d.puzzles[t.id].done);
      if (firstOpen) setTab(firstOpen.id);
    }).catch((e) => setErr(e.message));
    loadStats();
  }, []);

  const guess = async (puzzle: Puzzle, body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      const s = await api<PState>(`/api/daily/${puzzle}`, { body });
      setData((d) => d && { ...d, puzzles: { ...d.puzzles, [puzzle]: { ...d.puzzles[puzzle], ...s } } });
      const last = s.guesses[s.guesses.length - 1];
      if (s.done) {
        play(s.solved ? 'win' : 'wrong');
        const earned = recordDaily(puzzle, s.solved, s.guesses.length);
        if (earned.length) setToast(`🏅 ${earned.map((id) => ACHIEVEMENTS.find((a) => a.id === id)?.name).join(', ')}`);
        loadStats(); refresh();
      } else play(last && (last.correct || last.status === 'best' || (last.points as number) > 3000) ? 'right' : 'tick');
    } catch (e) {
      setToast((e as Error).message);
    } finally { setBusy(false); }
  };
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2500); return () => clearTimeout(t); }, [toast]);

  if (err) return <div className="page"><div className="panel"><h2>Daily challenge unavailable</h2><p className="muted">{err}. The daily puzzles need the GeoQuest server.</p></div></div>;
  if (!data) return <div className="page"><div className="panel">Loading today’s puzzles…</div></div>;
  const p = data.puzzles[tab];
  const total = TABS.reduce((s, t) => s + (data.puzzles[t.id].done ? data.puzzles[t.id].score : 0), 0);
  const allDone = TABS.every((t) => data.puzzles[t.id].done);

  return (
    <div className="page daily">
      <div className="daily-head">
        <div><h1>Daily Challenge #{data.number}</h1><p className="muted">{new Date(data.day + 'T12:00:00Z').toDateString()} · same puzzles for everyone · new ones at midnight UTC</p></div>
        <div className="daily-total"><span className="muted small">Today’s score</span><b>{fmt(total)}</b></div>
      </div>
      <div className="tabs">
        {TABS.map((t) => {
          const s = data.puzzles[t.id];
          return <button key={t.id} className={`tab ${tab === t.id ? 'on' : ''} ${s.done ? (s.solved ? 'won' : 'lost') : ''}`} onClick={() => setTab(t.id)}>
            <span>{t.icon}</span> {t.name} {s.done && <i>{s.solved ? '✓' : '✗'}</i>}
          </button>;
        })}
      </div>
      <p className="muted how">{TABS.find((t) => t.id === tab)!.how}</p>

      <div className="daily-body">
        {tab === 'shape' && <ShapeBoard geometry={p.clue?.geometry} guesses={p.guesses as unknown as WGuess[]} done={p.done} answer={p.answer as string} onGuess={(code) => guess('shape', { code })} />}
        {tab === 'flag' && p.clue?.svg && <FlagRevealBoard src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(p.clue.svg)}`} seed={data.number} guesses={p.guesses as unknown as WGuess[]} done={p.done} answer={p.answer as string} onGuess={(code) => guess('flag', { code })} />}
        {tab === 'hotcold' && <HotColdBoard guesses={p.guesses as unknown as HGuess[]} done={p.done} answer={p.answer as string} onGuess={(code) => guess('hotcold', { code })} />}
        {tab === 'pins' && p.clue?.places && <PinDropBoard places={p.clue.places} finished={p.done}
          results={p.guesses as unknown as { lat: number; lng: number; km: number; points: number; actual: [number, number] }[]}
          onGuess={(lat, lng) => guess('pins', { lat, lng })} />}
        {tab === 'hop' && p.clue?.from && <HopBoard from={p.clue.from} to={p.clue.to!} shortest={p.clue.shortest!} guesses={p.guesses as unknown as HopGuess[]}
          done={p.done} solved={p.solved} answer={p.answer as string[] | null} onGuess={(code) => guess('hop', { code })} />}
      </div>

      {p.done && <ShareBox daily={data} />}
      {allDone && <div className="panel all-done">🎉 All five done! Come back tomorrow for #{data.number + 1}.</div>}
      {stats && <DailyStats stats={stats} tab={tab} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function ShareBox({ daily }: { daily: Daily }) {
  const [copied, setCopied] = useState(false);
  const text = useMemo(() => {
    const lines = [`GeoQuest Daily #${daily.number} 🌍`];
    for (const t of TABS) {
      const s = daily.puzzles[t.id];
      if (!s.done) continue;
      const g = s.guesses;
      if (t.id === 'shape' || t.id === 'flag') lines.push(`${t.icon} ${s.solved ? g.length : 'X'}/6 ${g.map((x) => (x.correct ? '🟩' : arrowFor(x.bearing as number))).join('')}`);
      if (t.id === 'hotcold') lines.push(`${t.icon} ${g.length} guesses`);
      if (t.id === 'pins') lines.push(`${t.icon} ${fmt(s.score)} ${g.map((x) => ((x.points as number) > 4500 ? '🟢' : (x.points as number) > 2500 ? '🟡' : '🔴')).join('')}`);
      if (t.id === 'hop') lines.push(`${t.icon} ${g.map((x) => ({ best: '🟩', close: '🟧', off: '🟥' })[x.status as 'best']).join('')}${s.solved ? ' ✅' : ' ❌'}`);
    }
    lines.push(location.origin + '/daily');
    return lines.join('\n');
  }, [daily]);
  return (
    <div className="panel share">
      <pre>{text}</pre>
      <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { /* blocked */ } }}>{copied ? 'Copied!' : 'Copy results'}</button>
    </div>
  );
}

function DailyStats({ stats, tab }: { stats: Stats; tab: Puzzle }) {
  const s = stats.puzzles.find((x) => x.puzzle === tab);
  const dist = stats.distribution.filter((d) => d.puzzle === tab);
  const maxC = Math.max(1, ...dist.map((d) => d.count));
  return (
    <div className="daily-stats">
      <div className="panel">
        <h3>Everyone today</h3>
        {s ? <p>{fmt(s.players)} played · {Math.round((s.solved / Math.max(1, s.players)) * 100)}% solved · average {fmt(Math.round(s.avg_score))} pts</p> : <p className="muted">Be the first to finish this one today.</p>}
        {dist.length > 0 && <div className="dist">{dist.map((d) => <div key={d.n} className="dist-row"><span>{d.n}</span><i style={{ width: `${(d.count / maxC) * 100}%` }}>{d.count}</i></div>)}</div>}
      </div>
      <div className="panel">
        <h3>Today’s leaderboard</h3>
        {stats.leaderboard.length === 0 ? <p className="muted">No finished puzzles yet.</p> : (
          <table className="board"><tbody>{stats.leaderboard.map((r, i) => (
            <tr key={i} className={r.me ? 'me' : ''}><td>{i + 1}</td><td>{r.home && <Flag code={r.home} size="xs" />} {r.name}</td><td className="muted">{r.puzzles}/5</td><td className="num">{fmt(r.total)}</td></tr>
          ))}</tbody></table>
        )}
      </div>
    </div>
  );
}
