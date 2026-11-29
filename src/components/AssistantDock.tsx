import { lazy, Suspense } from 'react';
import { Link, useLocation } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { Bot, Expand, Sparkles, X } from 'lucide-react';
import { cx } from './Glass';
import { useApp } from '../state/app';

// the chat (and its charts) only download once someone opens the assistant
const Chat = lazy(() => import('./Assistant').then((m) => ({ default: m.Chat })));

export function AssistantDock() {
  const { assistantOpen, setAssistantOpen } = useApp();
  const { pathname } = useLocation();
  const onMap = pathname.startsWith('/map') || pathname.startsWith('/sources');
  return (
    <>
      <AnimatePresence>
        {assistantOpen && (
          <motion.div role="dialog" aria-label="AI assistant" initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="glass glass-strong fixed inset-2 z-[60] flex origin-bottom-right flex-col p-4 sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(640px,80vh)] sm:w-[420px]">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2"><div className="grid h-8 w-8 place-items-center rounded-full bg-ice-400/20 text-ice-200"><Bot size={17} /></div><div><div className="text-sm font-medium">Air Assistant</div><div className="text-[11px] text-white/45">Demo mode · no AI connected</div></div></div>
              <div className="flex gap-1">
                <Link to="/assistant" onClick={() => setAssistantOpen(false)} aria-label="Open full-page assistant" className="rounded-lg p-2 text-white/70 hover:bg-white/10"><Expand size={16} /></Link>
                <button onClick={() => setAssistantOpen(false)} aria-label="Close assistant" className="rounded-lg p-2 text-white/70 hover:bg-white/10"><X size={17} /></button>
              </div>
            </div>
            <Suspense fallback={<div className="skeleton m-2 h-24" />}><Chat onNavigate={() => setAssistantOpen(false)} /></Suspense>
          </motion.div>
        )}
      </AnimatePresence>
      {!assistantOpen && (
        <button onClick={() => setAssistantOpen(true)} aria-label="Open AI assistant"
          className={cx('droplet fixed z-40 grid h-14 w-14 place-items-center', onMap ? 'right-3 top-[168px] lg:bottom-[352px] lg:right-[436px] lg:top-auto' : 'bottom-6 right-6')}>
          <Sparkles size={22} />
        </button>
      )}
    </>
  );
}
