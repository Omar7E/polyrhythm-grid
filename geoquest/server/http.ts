// Small helpers for the API: database handle, auth, JSON responses.
import { getDatabase } from '@netlify/database';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export const db = getDatabase();
export const sql = db.sql;

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try { return (await req.json()) as T; } catch { throw new HttpError(400, 'Expected a JSON body'); }
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export function newCredentials() {
  const id = randomUUID();
  const secret = randomBytes(24).toString('hex');
  return { id, token: `${id}.${secret}`, tokenHash: hash(secret) };
}

export interface Player { id: string; name: string; home: string | null; xp: number; created_at: string }

/** The player making the request, from `Authorization: Bearer <id>.<secret>`. */
export async function auth(req: Request, required = true): Promise<Player | null> {
  const h = req.headers.get('authorization') ?? '';
  const m = /^Bearer ([0-9a-f-]{36})\.([0-9a-f]{48})$/i.exec(h);
  if (m) {
    const rows = await sql<Player & { token_hash: string }>`
      UPDATE players SET seen_at = NOW() WHERE id = ${m[1]} RETURNING id, name, home, xp, created_at, token_hash`;
    const p = rows[0];
    if (p && p.token_hash === hash(m[2])) {
      const { token_hash: _, ...player } = p;
      void _;
      return player;
    }
  }
  if (required) throw new HttpError(401, 'Sign-in token missing or invalid');
  return null;
}

export function cleanName(v: unknown): string {
  const s = String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
  if (s.length < 2) throw new HttpError(400, 'Name must be 2–24 characters');
  return s;
}

const ADJ = ['Swift', 'Curious', 'Brave', 'Sunny', 'Wandering', 'Clever', 'Bold', 'Lucky', 'Nimble', 'Daring', 'Polar', 'Tropical', 'Misty', 'Golden', 'Cosmic'];
const NOUN = ['Albatross', 'Navigator', 'Nomad', 'Explorer', 'Compass', 'Voyager', 'Pathfinder', 'Cartographer', 'Puffin', 'Condor', 'Atlas', 'Meridian', 'Sherpa', 'Mariner', 'Globetrotter'];
export const randomName = () =>
  `${ADJ[Math.floor(Math.random() * ADJ.length)]} ${NOUN[Math.floor(Math.random() * NOUN.length)]} ${Math.floor(Math.random() * 90 + 10)}`;
