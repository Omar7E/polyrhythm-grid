// GeoQuest API: players, progress sync, scores and leaderboards, daily puzzles, friend challenges, global stats.
import type { Config, Context } from '@netlify/functions';
import { randomBytes } from 'node:crypto';
import { sql, json, body, auth, newCredentials, cleanName, randomName, HttpError } from '../../server/http';
import { getDaily, guessDaily, dailyStats } from '../../server/daily';
import { MODE_BY_ID } from '../../shared/modes';
import { BY_CODE, hashString } from '../../shared/core';
import type { DailyPuzzle } from '../../shared/daily';

type Handler = (req: Request, params: Record<string, string>, url: URL) => Promise<Response>;
const routes: [string, RegExp, Handler][] = [];
const route = (method: string, path: string, h: Handler) =>
  routes.push([method, new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), h]);

const home = (v: unknown) => {
  const c = String(v ?? '').toUpperCase();
  return BY_CODE[c] ? c : null;
};

// ---------- players ----------
route('POST', '/api/players', async (req) => {
  const b = await body<{ name?: string; home?: string }>(req).catch(() => ({} as { name?: string; home?: string }));
  const name = b.name ? cleanName(b.name) : randomName();
  const { id, token, tokenHash } = newCredentials();
  await sql`INSERT INTO players (id, token_hash, name, home) VALUES (${id}, ${tokenHash}, ${name}, ${home(b.home)})`;
  return json({ id, token, name, home: home(b.home), xp: 0 }, 201);
});

route('GET', '/api/me', async (req) => {
  const p = (await auth(req))!;
  const [r] = await sql<{ rank: number; players: number }>`
    SELECT (SELECT COUNT(*) FROM players WHERE xp > ${p.xp})::int + 1 AS rank, (SELECT COUNT(*) FROM players)::int AS players`;
  const [g] = await sql<{ games: number }>`SELECT COUNT(*)::int AS games FROM scores WHERE player_id = ${p.id}`;
  return json({ ...p, rank: r.rank, players: r.players, games: g.games });
});

route('PATCH', '/api/me', async (req) => {
  const p = (await auth(req))!;
  const b = await body<{ name?: string; home?: string | null }>(req);
  const name = b.name !== undefined ? cleanName(b.name) : p.name;
  const h = b.home !== undefined ? home(b.home) : p.home;
  await sql`UPDATE players SET name = ${name}, home = ${h} WHERE id = ${p.id}`;
  return json({ ...p, name, home: h });
});

// ---------- progress sync ----------
route('GET', '/api/progress', async (req) => {
  const p = (await auth(req))!;
  const [row] = await sql<{ data: unknown; updated_at: string }>`SELECT data, updated_at FROM progress WHERE player_id = ${p.id}`;
  return json(row ?? { data: null });
});
route('PUT', '/api/progress', async (req) => {
  const p = (await auth(req))!;
  const b = await body<{ data: unknown }>(req);
  const s = JSON.stringify(b.data ?? null);
  if (s.length > 400_000) throw new HttpError(413, 'Progress too large');
  await sql`INSERT INTO progress (player_id, data, updated_at) VALUES (${p.id}, ${s}::jsonb, NOW())
    ON CONFLICT (player_id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`;
  return json({ ok: true });
});

// ---------- scores ----------
route('POST', '/api/scores', async (req) => {
  const p = (await auth(req))!;
  const b = await body<{ mode: string; variant?: string; score: number; accuracy?: number; durationMs?: number; right?: string[]; wrong?: string[]; challenge?: string }>(req);
  const mode = MODE_BY_ID[b.mode];
  if (!mode) throw new HttpError(400, 'Unknown mode');
  const score = Math.round(Number(b.score));
  if (!Number.isFinite(score) || score < 0 || score > mode.maxScore) throw new HttpError(400, 'Score out of range');
  const variant = String(b.variant ?? '').slice(0, 80);
  const accuracy = b.accuracy == null ? null : Math.max(0, Math.min(1, Number(b.accuracy)));
  const duration = b.durationMs == null ? null : Math.max(0, Math.round(Number(b.durationMs)));
  const right = (b.right ?? []).filter((c) => BY_CODE[c]).slice(0, 300);
  const wrong = (b.wrong ?? []).filter((c) => BY_CODE[c]).slice(0, 300);

  const [prev] = await sql<{ best: number | null }>`SELECT MAX(score) AS best FROM scores WHERE player_id = ${p.id} AND mode = ${mode.id} AND variant = ${variant}`;
  await sql`INSERT INTO scores (player_id, mode, variant, score, accuracy, duration_ms) VALUES (${p.id}, ${mode.id}, ${variant}, ${score}, ${accuracy}, ${duration})`;
  for (const [codes, isRight] of [[right, true], [wrong, false]] as const) {
    for (const code of codes) {
      await sql`INSERT INTO country_stats (code, skill, right_count, wrong_count) VALUES (${code}, ${mode.skill}, ${isRight ? 1 : 0}, ${isRight ? 0 : 1})
        ON CONFLICT (code, skill) DO UPDATE SET right_count = country_stats.right_count + EXCLUDED.right_count, wrong_count = country_stats.wrong_count + EXCLUDED.wrong_count`;
    }
  }
  const xpGain = Math.min(400, 10 + right.length * 8 + Math.round((accuracy ?? 0) * 30));
  const [{ xp }] = await sql<{ xp: number }>`UPDATE players SET xp = xp + ${xpGain} WHERE id = ${p.id} RETURNING xp`;
  const [r] = await sql<{ rank: number; total: number }>`
    WITH best AS (SELECT player_id, MAX(score) AS s FROM scores WHERE mode = ${mode.id} AND variant = ${variant} GROUP BY player_id)
    SELECT (SELECT COUNT(*) FROM best WHERE s > ${Math.max(score, prev.best ?? 0)})::int + 1 AS rank, (SELECT COUNT(*) FROM best)::int AS total`;

  let challenge = null;
  if (b.challenge) {
    const [c] = await sql<{ code: string }>`SELECT code FROM challenges WHERE code = ${b.challenge} AND mode = ${mode.id}`;
    if (c) {
      await sql`INSERT INTO challenge_results (code, player_id, score, accuracy, duration_ms) VALUES (${c.code}, ${p.id}, ${score}, ${accuracy}, ${duration})
        ON CONFLICT (code, player_id) DO UPDATE SET score = GREATEST(challenge_results.score, EXCLUDED.score), accuracy = EXCLUDED.accuracy, duration_ms = EXCLUDED.duration_ms`;
      challenge = c.code;
    }
  }
  return json({ best: Math.max(score, prev.best ?? 0), newBest: score > (prev.best ?? -1), rank: r.rank, total: r.total, xpGain, xp, challenge });
});

route('GET', '/api/leaderboard', async (req, _p, url) => {
  const me = await auth(req, false);
  const mode = url.searchParams.get('mode') ?? '';
  const variant = url.searchParams.get('variant') ?? '';
  const period = url.searchParams.get('period') ?? 'all';
  const since = period === 'today' ? new Date(Date.now() - 864e5) : period === 'week' ? new Date(Date.now() - 7 * 864e5) : new Date(0);
  if (mode === 'xp') {
    const rows = await sql`SELECT name, home, xp AS score, COALESCE(id = ${me?.id ?? null}, false) AS me FROM players ORDER BY xp DESC LIMIT 50`;
    return json({ rows });
  }
  if (!MODE_BY_ID[mode]) throw new HttpError(400, 'Unknown mode');
  const rows = await sql`
    SELECT DISTINCT ON (s.player_id) s.player_id, p.name, p.home, s.score, s.accuracy, s.duration_ms, s.created_at,
      COALESCE(s.player_id = ${me?.id ?? null}, false) AS me
    FROM scores s JOIN players p ON p.id = s.player_id
    WHERE s.mode = ${mode} AND s.variant = ${variant} AND s.created_at >= ${since.toISOString()}
    ORDER BY s.player_id, s.score DESC, s.duration_ms ASC NULLS LAST`;
  const sorted = (rows as { score: number; duration_ms: number | null; player_id?: string }[])
    .sort((a, b) => b.score - a.score || (a.duration_ms ?? 1e12) - (b.duration_ms ?? 1e12))
    .slice(0, 50)
    .map(({ player_id: _, ...r }) => { void _; return r; });
  const variants = await sql`SELECT variant, COUNT(DISTINCT player_id)::int AS players FROM scores WHERE mode = ${mode} GROUP BY variant ORDER BY players DESC LIMIT 20`;
  return json({ rows: sorted, variants });
});

// ---------- daily ----------
route('GET', '/api/daily', async (req, _p, url) => json(await getDaily((await auth(req))!, url.origin)));
route('POST', '/api/daily/:puzzle', async (req, params, url) => {
  const p = (await auth(req))!;
  return json(await guessDaily(p, params.puzzle as DailyPuzzle, await body(req), url.origin));
});
route('GET', '/api/daily-stats', async (req) => json(await dailyStats(await auth(req, false))));

// ---------- friend challenges ----------
route('POST', '/api/challenges', async (req) => {
  const p = (await auth(req))!;
  const b = await body<{ mode: string; settings: Record<string, unknown>; seed?: number; score?: number; accuracy?: number; durationMs?: number }>(req);
  const mode = MODE_BY_ID[b.mode];
  if (!mode) throw new HttpError(400, 'Unknown mode');
  const settings = JSON.stringify(b.settings ?? {});
  if (settings.length > 2000) throw new HttpError(400, 'Settings too large');
  const code = randomBytes(6).toString('base64url').replace(/[-_]/g, '').slice(0, 6).toUpperCase().padEnd(6, 'Q');
  const seed = Number.isInteger(b.seed) && b.seed! > 0 && b.seed! < 2 ** 31 ? b.seed! : hashString(code + Date.now()) % 2147483647;
  await sql`INSERT INTO challenges (code, creator_id, mode, settings, seed) VALUES (${code}, ${p.id}, ${mode.id}, ${settings}::jsonb, ${seed})`;
  const score = Math.round(Number(b.score));
  if (b.score != null && Number.isFinite(score) && score >= 0 && score <= mode.maxScore) {
    await sql`INSERT INTO challenge_results (code, player_id, score, accuracy, duration_ms)
      VALUES (${code}, ${p.id}, ${score}, ${b.accuracy ?? null}, ${b.durationMs == null ? null : Math.round(b.durationMs)})`;
  }
  return json({ code, seed }, 201);
});
route('GET', '/api/challenges/:code', async (req, params) => {
  const me = await auth(req, false);
  const [c] = await sql`SELECT c.code, c.mode, c.settings, c.seed, c.created_at, p.name AS creator FROM challenges c LEFT JOIN players p ON p.id = c.creator_id WHERE c.code = ${params.code.toUpperCase()}`;
  if (!c) throw new HttpError(404, 'Challenge not found');
  const results = await sql`
    SELECT p.name, p.home, r.score, r.accuracy, r.duration_ms, COALESCE(r.player_id = ${me?.id ?? null}, false) AS me
    FROM challenge_results r JOIN players p ON p.id = r.player_id WHERE r.code = ${c.code}
    ORDER BY r.score DESC, r.duration_ms ASC NULLS LAST LIMIT 100`;
  return json({ ...c, results });
});

// ---------- global stats ----------
route('GET', '/api/stats', async () => {
  const [t] = await sql<{ players: number; games: number; today: number }>`
    SELECT (SELECT COUNT(*) FROM players)::int AS players, (SELECT COUNT(*) FROM scores)::int AS games,
      (SELECT COUNT(*) FROM scores WHERE created_at > NOW() - INTERVAL '1 day')::int AS today`;
  const hardest = await sql`
    SELECT code, skill, right_count, wrong_count, (wrong_count::float / (right_count + wrong_count)) AS miss_rate
    FROM country_stats WHERE right_count + wrong_count >= 5 ORDER BY miss_rate DESC LIMIT 60`;
  return json({ ...t, hardest });
});
route('GET', '/api/country-stats/:code', async (_req, params) => {
  const rows = await sql`SELECT skill, right_count, wrong_count FROM country_stats WHERE code = ${params.code.toUpperCase()}`;
  return json({ rows });
});

export default async (req: Request, _context: Context) => {
  const url = new URL(req.url);
  try {
    for (const [method, re, h] of routes) {
      const m = re.exec(url.pathname);
      if (m && method === req.method) return await h(req, m.groups ?? {}, url);
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Server error' }, 500);
  }
};

export const config: Config = {
  path: '/api/*',
  rateLimit: { windowLimit: 240, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
