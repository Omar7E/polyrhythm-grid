// Setup screen → game → results, for every mode. Also runs friend challenges (/play/:mode?c=CODE).
import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { MODE_BY_ID, DEFAULT_SETTINGS, REGIONS, POOLS, FORMATS, variantOf, type GameSettings, type ModeInfo } from '../../shared/modes';
import { BY_CODE } from '../../shared/core';
import type { GameProps, GameResult } from '../games/types';
import Quiz from '../games/Quiz';
import { Pinpoint, Sweep, PinDrop } from '../games/MapGames';
import { Silhouette, FlagReveal, HotCold, BorderHop } from '../games/Puzzles';
import { Neighbors, HigherLower } from '../games/FactGames';
import { api } from '../lib/api';
import { recordGame, ACHIEVEMENTS, useProgress } from '../lib/progress';
import { Flag, Stat } from '../components/bits';
import { fmt, fmtTime, poolFor } from '../lib/pools';
import { usePlayer } from '../lib/player';
import { quizPool } from '../games/questions';

const GAMES: Record<string, ComponentType<GameProps>> = {
  pinpoint: Pinpoint, sweep: Sweep, pindrop: PinDrop, shapes: Silhouette, flagreveal: FlagReveal, hotcold: HotCold, hop: BorderHop,
  neighbors: Neighbors, higherlower: HigherLower,
  flags: Quiz, flagpick: Quiz, capitals: Quiz, capitalsrev: Quiz, outlines: Quiz, spotlight: Quiz, trivia: Quiz,
};
const SETTINGS_KEY = (id: string) => `gq.settings.${id}`;
const loadSettings = (id: string): GameSettings => {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY(id)) ?? '{}') }; } catch { return DEFAULT_SETTINGS; }
};
const newSeed = () => Math.floor(Math.random() * 2 ** 31);

interface Challenge { code: string; mode: string; settings: GameSettings; seed: number; creator: string | null; results: { name: string; home: string | null; score: number; accuracy: number | null; duration_ms: number | null; me: boolean }[] }

export default function Play() {
  const { mode: modeId = '' } = useParams();
  const [search] = useSearchParams();
  const challengeCode = search.get('c');
  const mode = MODE_BY_ID[modeId];
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings(modeId));
  const [phase, setPhase] = useState<'setup' | 'play' | 'done'>(search.get('go') ? 'play' : 'setup');
  const [seed, setSeed] = useState(newSeed);
  const [result, setResult] = useState<GameResult | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    if (!challengeCode) { setChallenge(null); return; }
    api<Challenge>(`/api/challenges/${challengeCode}`, { auth: false }).then((c) => {
      setChallenge(c);
      setSettings({ ...DEFAULT_SETTINGS, ...c.settings });
      setSeed(c.seed);
    }).catch(() => setChallenge(null));
  }, [challengeCode]);

  if (!mode) return <div className="page"><h1>Unknown game</h1><Link to="/">Back home</Link></div>;
  const Game = GAMES[mode.id];

  const start = () => {
    localStorage.setItem(SETTINGS_KEY(mode.id), JSON.stringify(settings));
    if (!challenge) setSeed(newSeed());
    setResult(null);
    setRunId((r) => r + 1);
    setPhase('play');
    window.scrollTo(0, 0);
  };

  return (
    <div className="page play-page">
      <div className="play-title" style={{ ['--mode' as string]: mode.color }}>
        <span className="mode-icon">{mode.icon}</span>
        <div>
          <h1>{mode.name}{challenge && <span className="badge">Challenge {challenge.code}</span>}</h1>
          <p className="muted">{mode.tagline}</p>
        </div>
        {phase !== 'setup' && <button className="btn ghost sm" onClick={() => setPhase('setup')}>Settings</button>}
      </div>
      {phase === 'setup' && <Setup mode={mode} settings={settings} setSettings={setSettings} onStart={start} challenge={challenge} />}
      {phase === 'play' && <Game key={runId} mode={mode} settings={settings} seed={seed} onDone={(r) => { setResult(r); setPhase('done'); window.scrollTo(0, 0); }} />}
      {phase === 'done' && result && <Results mode={mode} settings={settings} seed={seed} result={result} challenge={challenge} onAgain={start} />}
    </div>
  );
}

function Setup({ mode, settings, setSettings, onStart, challenge }: {
  mode: ModeInfo; settings: GameSettings; setSettings: (s: GameSettings) => void; onStart: () => void; challenge: Challenge | null;
}) {
  const set = <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => setSettings({ ...settings, [k]: v });
  const o = mode.options;
  const locked = !!challenge;
  const count = useMemo(() => (['flags', 'flagpick', 'capitals', 'capitalsrev', 'outlines', 'spotlight', 'trivia'].includes(mode.id) ? quizPool(mode.id, settings) : poolFor(settings)).length, [mode.id, settings]);
  const best = useProgress().best[`${mode.id}|${variantOf(mode, settings)}`];
  return (
    <div className="setup panel">
      {challenge && (
        <div className="challenge-box">
          <b>{challenge.creator ?? 'A friend'}</b> challenged you. Same questions, same settings: can you beat them?
          <ChallengeTable rows={challenge.results} />
        </div>
      )}
      {o.includes('region') && <Opt label="Region">{REGIONS.map((r) => <Seg key={r} on={settings.region === r} disabled={locked} onClick={() => set('region', r)}>{r}</Seg>)}</Opt>}
      {o.includes('pool') && <Opt label="Include">{(Object.keys(POOLS) as (keyof typeof POOLS)[]).map((p) => <Seg key={p} on={settings.pool === p} disabled={locked} onClick={() => set('pool', p)}>{POOLS[p]}</Seg>)}</Opt>}
      {o.includes('answer') && <Opt label="Answer by">
        <Seg on={settings.answer === 'choice'} disabled={locked} onClick={() => set('answer', 'choice')}>Multiple choice</Seg>
        <Seg on={settings.answer === 'type'} disabled={locked} onClick={() => set('answer', 'type')}>Typing (×1.5 points)</Seg>
      </Opt>}
      {o.includes('format') && <Opt label="Format">{(Object.keys(FORMATS) as (keyof typeof FORMATS)[]).map((f) => <Seg key={f} on={settings.format === f} disabled={locked} onClick={() => set('format', f)}>{FORMATS[f]}</Seg>)}</Opt>}
      {o.includes('length') && settings.format === 'classic' && <Opt label="Length">{[10, 15, 25, 50, 0].map((n) => <Seg key={n} on={settings.length === n} disabled={locked} onClick={() => set('length', n)}>{n || `All (${count})`}</Seg>)}</Opt>}
      {o.includes('source') && <Opt label="Places">
        <Seg on={settings.source === 'mixed'} disabled={locked} onClick={() => set('source', 'mixed')}>Mixed</Seg>
        <Seg on={settings.source === 'landmarks'} disabled={locked} onClick={() => set('source', 'landmarks')}>Landmarks</Seg>
        <Seg on={settings.source === 'capitals'} disabled={locked} onClick={() => set('source', 'capitals')}>Capitals</Seg>
      </Opt>}
      {o.includes('metric') && <Opt label="Compare">
        <Seg on={settings.metric === 'population'} disabled={locked} onClick={() => set('metric', 'population')}>Population</Seg>
        <Seg on={settings.metric === 'area'} disabled={locked} onClick={() => set('metric', 'area')}>Area</Seg>
        <Seg on={settings.metric === 'density'} disabled={locked} onClick={() => set('metric', 'density')}>Density</Seg>
      </Opt>}
      <div className="setup-foot">
        <span className="muted">{o.includes('region') || o.includes('pool') ? `${count} places in play` : ''}{best ? ` · Your best: ${fmt(best)}` : ''}</span>
        <button className="btn big" onClick={onStart} autoFocus>Start ▶</button>
      </div>
      {mode.inspired && <p className="muted small">Inspired by {mode.inspired}.</p>}
    </div>
  );
}
const Opt = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="opt"><div className="opt-label">{label}</div><div className="seg">{children}</div></div>;
const Seg = ({ on, onClick, children, disabled }: { on: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) =>
  <button type="button" className={`seg-btn ${on ? 'on' : ''}`} onClick={onClick} disabled={disabled && !on}>{children}</button>;

function ChallengeTable({ rows }: { rows: Challenge['results'] }) {
  if (!rows.length) return <p className="muted small">Nobody has finished it yet.</p>;
  return (
    <table className="board small-board">
      <tbody>{rows.map((r, i) => (
        <tr key={i} className={r.me ? 'me' : ''}><td>{i + 1}</td><td>{r.home && <Flag code={r.home} size="xs" />} {r.name}</td><td className="num">{fmt(r.score)}</td>
          <td className="num muted">{r.accuracy != null ? Math.round(r.accuracy * 100) + '%' : ''}</td><td className="num muted">{r.duration_ms ? fmtTime(r.duration_ms) : ''}</td></tr>
      ))}</tbody>
    </table>
  );
}

interface ScoreReply { best: number; newBest: boolean; rank: number; total: number; xpGain: number; xp: number }
function Results({ mode, settings, seed, result, challenge, onAgain }: { mode: ModeInfo; settings: GameSettings; seed: number; result: GameResult; challenge: Challenge | null; onAgain: () => void }) {
  const [reply, setReply] = useState<ScoreReply | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [earned, setEarned] = useState<string[]>([]);
  const [share, setShare] = useState<string | null>(null);
  const [standings, setStandings] = useState<Challenge['results'] | null>(null);
  const { refresh } = usePlayer();
  const nav = useNavigate();
  const variant = variantOf(mode, settings);

  const posted = useRef(false);
  useEffect(() => {
    if (posted.current) return;
    posted.current = true;
    setEarned(recordGame({ skill: mode.skill, right: result.right, wrong: result.wrong, mode: mode.id, variant, score: result.score, accuracy: result.accuracy, extra: result.extra }));
    api<ScoreReply>('/api/scores', {
      body: { mode: mode.id, variant, score: result.score, accuracy: result.accuracy, durationMs: result.durationMs, right: result.right, wrong: result.wrong, challenge: challenge?.code },
    }).then((r) => {
      setReply(r); refresh();
      if (challenge) api<Challenge>(`/api/challenges/${challenge.code}`).then((c) => setStandings(c.results));
    }).catch((e) => setErr(e.message));
  }, []);

  const makeChallenge = async () => {
    try {
      const r = await api<{ code: string }>('/api/challenges', { body: { mode: mode.id, settings, seed, score: result.score, accuracy: result.accuracy, durationMs: result.durationMs } });
      const url = `${location.origin}/play/${mode.id}?c=${r.code}`;
      setShare(url);
      try { await navigator.clipboard.writeText(`Beat my ${fmt(result.score)} in GeoQuest ${mode.name}! ${url}`); } catch { /* clipboard blocked */ }
    } catch (e) { setErr((e as Error).message); }
  };

  const pct = Math.round(result.accuracy * 100);
  return (
    <div className="results">
      <div className="results-hero panel">
        <div className="score-ring" style={{ ['--p' as string]: pct }}><div><b>{fmt(result.score)}</b><span>points</span></div></div>
        <div className="results-stats">
          <Stat label="Accuracy" value={`${pct}%`} />
          {result.lines.map((l) => <Stat key={l.label} label={l.label} value={l.value} />)}
          <Stat label="Time" value={fmtTime(result.durationMs)} />
          {reply && <Stat label="Global rank" value={`#${reply.rank}`} sub={`of ${fmt(reply.total)} players`} />}
          {reply && <Stat label="XP earned" value={`+${reply.xpGain}`} />}
        </div>
        {reply?.newBest && <div className="new-best">🏆 New personal best!</div>}
        {err && <p className="muted small">Score saved on this device only ({err}).</p>}
      </div>
      {earned.length > 0 && (
        <div className="panel ach-earned">
          <h3>Achievement unlocked!</h3>
          {earned.map((id) => { const a = ACHIEVEMENTS.find((x) => x.id === id)!; return <div key={id} className="ach on"><span>{a.icon}</span><div><b>{a.name}</b><div className="muted small">{a.desc}</div></div></div>; })}
        </div>
      )}
      <div className="actions">
        <button className="btn big" onClick={onAgain} autoFocus>Play again</button>
        {!challenge && <button className="btn big alt" onClick={makeChallenge}>⚔️ Challenge a friend</button>}
        <button className="btn ghost" onClick={() => nav(`/leaderboards?mode=${mode.id}&variant=${encodeURIComponent(variant)}`)}>Leaderboard</button>
        <Link className="btn ghost" to="/">All games</Link>
      </div>
      {share && <div className="panel share-box">Link copied! Send it to a friend: <input readOnly value={share} onFocus={(e) => e.target.select()} /></div>}
      {challenge && standings && <div className="panel"><h3>Challenge standings</h3><ChallengeTable rows={standings} /></div>}
      {result.review && result.review.length > 0 && (
        <div className="panel">
          <h3>Review</h3>
          <div className="review">
            {result.review.map((r, i) => BY_CODE[r.code] && (
              <Link to={`/country/${r.code}`} key={i} className={`review-item ${r.ok ? 'ok' : 'bad'}`}>
                <Flag code={r.code} size="sm" /><div><b>{BY_CODE[r.code].name}</b><div className="small muted">{r.note}</div></div><span>{r.ok ? '✓' : '✗'}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
