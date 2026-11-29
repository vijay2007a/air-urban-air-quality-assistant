import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, ChartNoAxesColumnIncreasing, ClipboardList, Database, House, Layers, Settings, Sparkles, TrendingUp, UserRound, BellRing } from 'lucide-react';
import { useApp } from '../state/app';
import { ALERTS } from '../data/sample';
import { cx } from './Glass';

const NAV = [
  { to: '/', label: 'Home', icon: House },
  { to: '/map', label: 'Map', icon: Layers },
  { to: '/analytics', label: 'Analytics', icon: ChartNoAxesColumnIncreasing },
  { to: '/forecast', label: 'Forecast', icon: TrendingUp },
  { to: '/sources', label: 'Sources', icon: Database },
];

const SEV_COLOR = { critical: '#ff4d6d', high: '#fb923c', moderate: '#facc15', info: '#7dd3fc' } as const;

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, close]);
  return ref;
}

const pop = { initial: { opacity: 0, y: -8, scale: 0.97 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: -6, scale: 0.98 }, transition: { duration: 0.25, ease: [0.22, 1, 0.36, 1] as const } };

export function Header() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const { unread, readIds, markRead, setAssistantOpen } = useApp();
  const [bell, setBell] = useState(false);
  const [menu, setMenu] = useState(false);
  const bellRef = useOutside(bell, () => setBell(false));
  const menuRef = useOutside(menu, () => setMenu(false));
  useEffect(() => { setBell(false); setMenu(false); }, [pathname]);

  const active = NAV.findLast((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)))?.to;

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-50 flex items-center justify-between gap-2 px-3 pt-3 md:justify-center md:px-6 md:pt-4">
      <nav aria-label="Primary" className="glass pointer-events-auto flex items-center gap-0.5 rounded-full! p-1 md:gap-1 md:p-1.5">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} aria-label={label}
            className={cx('relative flex items-center rounded-full px-3 py-2 text-[15px] font-medium transition-colors md:px-5 md:py-2.5 lg:px-[2.1vw] lg:py-3 lg:text-[clamp(16px,1.2vw,21px)]', active === to ? 'text-white' : 'text-white/80 hover:text-white')}>
            {active === to && <motion.span layoutId="nav-lens" className="glass-lens absolute inset-0" transition={{ type: 'spring', bounce: 0.2, duration: 0.6 }} />}
            <span className="relative flex items-center gap-2"><Icon size={20} strokeWidth={1.8} className="lg:h-[22px] lg:w-[22px]" /><span className="hidden md:inline">{label}</span></span>
          </NavLink>
        ))}
      </nav>

      <div className="pointer-events-auto flex items-center gap-2 md:absolute md:right-6 md:top-4 md:gap-3">
        <div ref={bellRef} className="relative">
          <button aria-label={`Notifications, ${unread} unread`} aria-expanded={bell} onClick={() => setBell((v) => !v)}
            className="glass glass-hover grid h-11 w-11 place-items-center rounded-full! md:h-[56px] md:w-[56px]">
            <Bell size={20} strokeWidth={1.8} />
            {unread > 0 && <span className="absolute right-[11px] top-[10px] h-2.5 w-2.5 rounded-full bg-[#ff3b4f] shadow-[0_0_8px_#ff3b4f] md:right-[15px] md:top-[14px]" />}
          </button>
          <AnimatePresence>
            {bell && (
              <motion.div {...pop} className="glass glass-strong absolute right-0 mt-3 w-[min(92vw,380px)] origin-top-right p-3">
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="flex items-center gap-2 text-sm font-medium"><BellRing size={16} /> Notifications</span>
                  <button className="text-xs text-ice-300 hover:underline" onClick={() => markRead(ALERTS.map((a) => a.id))}>Mark all read</button>
                </div>
                <ul className="max-h-[50vh] space-y-1 overflow-auto">
                  {ALERTS.slice(0, 5).map((a) => (
                    <li key={a.id}>
                      <button onClick={() => { markRead([a.id]); nav(`/alerts?id=${a.id}`); }} className="flex w-full gap-3 rounded-xl p-2 text-left hover:bg-white/5">
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: SEV_COLOR[a.severity], opacity: readIds.has(a.id) ? 0.35 : 1 }} />
                        <span className="min-w-0">
                          <span className={cx('block truncate text-sm', readIds.has(a.id) ? 'text-white/55' : 'text-white')}>{a.title}</span>
                          <span className="text-[11px] text-white/40">{a.kind} · sample · {a.minutesAgo < 60 ? `${a.minutesAgo}m` : `${Math.round(a.minutesAgo / 60)}h`} ago</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <Link to="/alerts" className="mt-2 block rounded-xl py-2 text-center text-sm text-ice-300 hover:bg-white/5">Open alert center</Link>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div ref={menuRef} className="relative">
          <button aria-label="Account menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}
            className="glass glass-hover grid h-11 w-11 place-items-center rounded-full! md:h-[56px] md:w-[56px]">
            <UserRound size={21} strokeWidth={1.8} />
          </button>
          <AnimatePresence>
            {menu && (
              <motion.div {...pop} className="glass glass-strong absolute right-0 mt-3 w-56 origin-top-right p-2 text-sm">
                <div className="px-3 py-2 text-white/50">Guest · prototype</div>
                <Link to="/plan" className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-white/5"><ClipboardList size={16} /> Family clean-air plan</Link>
                <Link to="/alerts" className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-white/5"><BellRing size={16} /> Alerts</Link>
                <button onClick={() => { setMenu(false); setAssistantOpen(true); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 hover:bg-white/5"><Sparkles size={16} /> AI assistant</button>
                <Link to="/settings" className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-white/5"><Settings size={16} /> Settings</Link>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}
