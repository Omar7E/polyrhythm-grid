import { useEffect, useState } from 'react';
import { BrowserRouter, NavLink, Route, Routes, Link, useLocation } from 'react-router-dom';
import { PlayerProvider, usePlayer } from './lib/player';
import { level } from './lib/progress';
import { soundOn, setSound } from './lib/sound';
import Home from './pages/Home';
import Play from './pages/Play';
import DailyPage from './pages/Daily';
import { Atlas, CountryPage } from './pages/Atlas';
import Learn from './pages/Learn';
import { Leaderboards, Profile } from './pages/Social';
import { Flag } from './components/bits';
import { loadWorld } from './lib/world';
import { useCanInstall, promptInstall } from './lib/pwa';

function Nav() {
  const { me } = usePlayer();
  const [sound, setS] = useState(soundOn());
  const [theme, setTheme] = useState(() => localStorage.getItem('gq.theme') ?? 'light');
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('gq.theme', theme); }, [theme]);
  useEffect(() => setOpen(false), [loc.pathname]);
  const lv = level(me?.xp ?? 0);
  const canInstall = useCanInstall();
  return (
    <header className="nav">
      <Link to="/" className="brand"><span className="brand-globe">🌍</span> Geo<b>Quest</b></Link>
      <nav className={open ? 'open' : ''}>
        <NavLink to="/" end>Play</NavLink>
        <NavLink to="/daily">Daily</NavLink>
        <NavLink to="/explore">Atlas</NavLink>
        <NavLink to="/learn">Learn</NavLink>
        <NavLink to="/leaderboards">Leaderboards</NavLink>
      </nav>
      <div className="nav-right">
        {canInstall && <button className="btn sm install-btn" onClick={() => void promptInstall()}>⬇ Install<span className="install-more"> app</span></button>}
        <button className="icon-btn" title="Sound" onClick={() => { setSound(!sound); setS(!sound); }}>{sound ? '🔊' : '🔇'}</button>
        <button className="icon-btn" title="Theme" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? '🌙' : '☀️'}</button>
        <Link to="/profile" className="me-pill">
          <span className="lvl-dot">{lv.level}</span>
          {me?.home && <Flag code={me.home} size="xs" />}
          <span className="me-name">{me?.name ?? 'Explorer'}</span>
        </Link>
        <button className="icon-btn menu" onClick={() => setOpen(!open)} aria-label="Menu">☰</button>
      </div>
    </header>
  );
}

export default function App() {
  useEffect(() => { void loadWorld(); }, []);
  return (
    <BrowserRouter>
      <PlayerProvider>
        <Nav />
        <main>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/play/:mode" element={<Play />} />
            <Route path="/daily" element={<DailyPage />} />
            <Route path="/explore" element={<Atlas />} />
            <Route path="/country/:code" element={<CountryPage />} />
            <Route path="/learn" element={<Learn />} />
            <Route path="/leaderboards" element={<Leaderboards />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="*" element={<div className="page"><h1>Lost at sea 🌊</h1><Link to="/">Back to dry land</Link></div>} />
          </Routes>
        </main>
        <footer className="foot muted small">
          Data: Natural Earth (maps), REST Countries (facts), flag-icons (flags). Borders shown are for gameplay and are not a political statement.
        </footer>
      </PlayerProvider>
    </BrowserRouter>
  );
}
