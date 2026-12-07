// The current player (created automatically on first visit) and their server-side profile.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, cachedPlayer, savePlayer, type Me } from './api';
import { syncProgress } from './progress';

interface Ctx { me: Me | null; online: boolean; refresh: () => void; update: (p: { name?: string; home?: string | null }) => Promise<void> }
const PlayerCtx = createContext<Ctx>({ me: null, online: false, refresh: () => {}, update: async () => {} });

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(cachedPlayer());
  const [online, setOnline] = useState(false);
  const refresh = useCallback(() => {
    api<Me>('/api/me').then((p) => { setMe(p); savePlayer(p); setOnline(true); }).catch(() => setOnline(false));
  }, []);
  useEffect(() => {
    refresh();
    void syncProgress();
  }, [refresh]);
  const update = async (patch: { name?: string; home?: string | null }) => {
    const p = await api<Me>('/api/me', { method: 'PATCH', body: patch });
    setMe((m) => ({ ...m, ...p }));
    savePlayer(p);
  };
  return <PlayerCtx.Provider value={{ me, online, refresh, update }}>{children}</PlayerCtx.Provider>;
}
// eslint-disable-next-line react-refresh/only-export-components
export const usePlayer = () => useContext(PlayerCtx);
