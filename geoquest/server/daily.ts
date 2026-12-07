// Daily puzzles: the answer stays on the server; guesses are checked here.
import type { Topology } from 'topojson-specification';
import worldTopo from '../shared/world.json';
import { BY_CODE, compareGuess, distanceKm, pinScore, shortestPath, dayKey } from '../shared/core';
import { dailyAnswer, dayNumber, DAILY_PUZZLES, MAX_GUESSES, hopStatus, hopComplete, hopLimit, hopScore, type DailyPuzzle } from '../shared/daily';
import { featuresFrom, makeBorderDistance } from '../shared/world';
import { sql, HttpError, type Player } from './http';

const features = featuresFrom(worldTopo as unknown as Topology);
const borderDistance = makeBorderDistance(features);

type Guess = Record<string, unknown>;
interface Row { guesses: Guess[]; done: boolean; solved: boolean; score: number }

const today = () => dayKey();

async function loadRow(playerId: string, day: string, puzzle: DailyPuzzle): Promise<Row> {
  const rows = await sql<Row>`SELECT guesses, done, solved, score FROM daily_results WHERE player_id = ${playerId} AND day = ${day} AND puzzle = ${puzzle}`;
  return rows[0] ?? { guesses: [], done: false, solved: false, score: 0 };
}

/** What a player may see before finishing: clues only. After finishing, the answer too. */
async function publicState(puzzle: DailyPuzzle, day: string, row: Row, origin: string) {
  const ans = dailyAnswer(day, puzzle) as Record<string, unknown>;
  const base = { puzzle, guesses: row.guesses, done: row.done, solved: row.solved, score: row.score, max: MAX_GUESSES[puzzle] };
  const reveal = row.done ? { answer: ans.target ?? null } : {};
  switch (puzzle) {
    case 'shape': {
      const f = features.get(ans.target as string)!;
      return { ...base, ...reveal, clue: { geometry: f.geometry } };
    }
    case 'flag': {
      const res = await fetch(new URL(`/flags/${ans.target}.svg`, origin));
      const svg = res.ok ? await res.text() : '';
      return { ...base, ...reveal, clue: { svg } };
    }
    case 'hotcold':
      return { ...base, ...reveal };
    case 'pins': {
      const places = ans.places as { label: string; sub: string; lat: number; lng: number }[];
      return { ...base, clue: { places: places.map((p) => ({ label: p.label, sub: p.sub })) } };
    }
    case 'hop':
      return { ...base, clue: { from: ans.from, to: ans.to, shortest: ans.shortest }, ...(row.done ? { answer: shortestPath(ans.from as string, ans.to as string) } : {}) };
  }
}

export async function getDaily(player: Player, origin: string) {
  const day = today();
  const out: Record<string, unknown> = {};
  for (const p of DAILY_PUZZLES) out[p] = await publicState(p, day, await loadRow(player.id, day, p), origin);
  return { day, number: dayNumber(day), puzzles: out };
}

function needCountry(v: unknown) {
  const code = String(v ?? '').toUpperCase();
  if (!BY_CODE[code]) throw new HttpError(400, 'Unknown country');
  return code;
}

export async function guessDaily(player: Player, puzzle: DailyPuzzle, guess: Record<string, unknown>, origin: string) {
  if (!DAILY_PUZZLES.includes(puzzle)) throw new HttpError(400, 'Unknown puzzle');
  const day = today();
  const row = await loadRow(player.id, day, puzzle);
  if (row.done) throw new HttpError(409, 'Already finished today');
  const ans = dailyAnswer(day, puzzle) as Record<string, unknown>;
  const n = row.guesses.length + 1;

  if (puzzle === 'shape' || puzzle === 'flag') {
    const code = needCountry(guess.code);
    if (row.guesses.some((g) => g.code === code)) throw new HttpError(409, 'Already guessed');
    const fb = compareGuess(BY_CODE[code], BY_CODE[ans.target as string]);
    row.guesses.push({ code, ...fb });
    row.solved = fb.correct;
    row.done = fb.correct || n >= MAX_GUESSES[puzzle];
    row.score = row.solved ? (7 - n) * 100 : 0;
  } else if (puzzle === 'hotcold') {
    const code = needCountry(guess.code);
    if (row.guesses.some((g) => g.code === code)) throw new HttpError(409, 'Already guessed');
    const km = code === ans.target ? 0 : borderDistance(code, ans.target as string);
    const correct = code === ans.target;
    row.guesses.push({ code, km, correct, adjacent: !correct && km === 0 });
    row.solved = correct;
    row.done = correct;
    row.score = correct ? Math.max(100, 1050 - n * 50) : 0;
  } else if (puzzle === 'pins') {
    const places = ans.places as { lat: number; lng: number; label: string; code: string }[];
    const lat = Number(guess.lat), lng = Number(guess.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 540) throw new HttpError(400, 'Bad coordinates');
    const p = places[row.guesses.length];
    const km = Math.round(distanceKm([lat, lng], [p.lat, p.lng]));
    const pts = pinScore(km);
    row.guesses.push({ lat, lng, km, points: pts, actual: [p.lat, p.lng], label: p.label, code: p.code });
    row.score += pts;
    row.done = row.guesses.length >= places.length;
    row.solved = row.done;
  } else if (puzzle === 'hop') {
    const code = needCountry(guess.code);
    const from = ans.from as string, to = ans.to as string, shortest = ans.shortest as number;
    if (code === from || code === to || row.guesses.some((g) => g.code === code)) throw new HttpError(409, 'Already on your route');
    const status = hopStatus(from, to, shortest, code);
    row.guesses.push({ code, status });
    const done = hopComplete(from, to, row.guesses.map((g) => g.code as string));
    row.solved = done;
    row.done = done || row.guesses.length >= hopLimit(shortest);
    row.score = done ? hopScore(row.guesses.length, shortest) : 0;
  }

  await sql`
    INSERT INTO daily_results (player_id, day, puzzle, guesses, done, solved, score, updated_at)
    VALUES (${player.id}, ${day}, ${puzzle}, ${JSON.stringify(row.guesses)}::jsonb, ${row.done}, ${row.solved}, ${row.score}, NOW())
    ON CONFLICT (player_id, day, puzzle) DO UPDATE SET guesses = EXCLUDED.guesses, done = EXCLUDED.done,
      solved = EXCLUDED.solved, score = EXCLUDED.score, updated_at = NOW()`;
  if (row.done) await sql`UPDATE players SET xp = xp + ${Math.round(row.score / 10) + 10} WHERE id = ${player.id}`;
  return publicState(puzzle, day, row, origin);
}

export async function dailyStats(player: Player | null) {
  const day = today();
  const rows = await sql<{ puzzle: string; players: number; solved: number; avg_score: number }>`
    SELECT puzzle, COUNT(*)::int AS players, COUNT(*) FILTER (WHERE solved)::int AS solved, COALESCE(AVG(score), 0)::float AS avg_score
    FROM daily_results WHERE day = ${day} AND done GROUP BY puzzle`;
  const dist = await sql<{ puzzle: string; n: number; count: number }>`
    SELECT puzzle, jsonb_array_length(guesses) AS n, COUNT(*)::int AS count
    FROM daily_results WHERE day = ${day} AND done AND solved AND puzzle IN ('shape', 'flag', 'hotcold', 'hop')
    GROUP BY puzzle, n ORDER BY n`;
  const board = await sql<{ name: string; home: string | null; total: number; puzzles: number; me: boolean }>`
    SELECT p.name, p.home, SUM(d.score)::int AS total, COUNT(*)::int AS puzzles, (p.id = ${player?.id ?? null}) AS me
    FROM daily_results d JOIN players p ON p.id = d.player_id
    WHERE d.day = ${day} AND d.done GROUP BY p.id ORDER BY total DESC LIMIT 25`;
  return { day, puzzles: rows, distribution: dist, leaderboard: board };
}
