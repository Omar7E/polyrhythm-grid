// Talks to the GeoQuest API. The player's token lives in localStorage; a player is created on first visit.
const TOKEN_KEY = 'gq.token';
const PLAYER_KEY = 'gq.player';

export interface Me { id: string; name: string; home: string | null; xp: number; rank?: number; players?: number; games?: number }

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

let creating: Promise<void> | null = null;

async function ensureToken() {
  if (localStorage.getItem(TOKEN_KEY)) return;
  creating ??= (async () => {
    const res = await fetch('/api/players', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) throw new ApiError(res.status, 'Could not reach the GeoQuest server');
    const p = await res.json();
    localStorage.setItem(TOKEN_KEY, p.token);
    localStorage.setItem(PLAYER_KEY, JSON.stringify({ id: p.id, name: p.name, home: p.home, xp: p.xp }));
  })().finally(() => { creating = null; });
  await creating;
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  if (init.auth !== false) await ensureToken();
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(path, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (!(res.headers.get('content-type') ?? '').includes('json')) throw new ApiError(503, 'The GeoQuest server is offline. Progress is saved on this device.');
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) {
    // Token no longer valid (e.g. database reset): start fresh.
    localStorage.removeItem(TOKEN_KEY);
  }
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const cachedPlayer = (): Me | null => {
  try { return JSON.parse(localStorage.getItem(PLAYER_KEY) ?? 'null'); } catch { return null; }
};
export const savePlayer = (p: Me) => localStorage.setItem(PLAYER_KEY, JSON.stringify(p));
export const tokenForTransfer = () => localStorage.getItem(TOKEN_KEY);
export function adoptToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token.trim());
  localStorage.removeItem(PLAYER_KEY);
}
