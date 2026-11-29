import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Maximize2, X } from 'lucide-react';
import { Backdrop, LiquidWaves } from './Ambient';
import { Glass, cx } from './Glass';

export function Page({ kicker, title, actions, children }: { kicker: string; title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="relative min-h-dvh">
      <Backdrop />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 -z-10 h-[30vh] opacity-60"><LiquidWaves className="h-full" /></div>
      <div className="mx-auto max-w-[1440px] px-4 pb-24 pt-24 md:px-8 md:pt-32">
        <header className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="text-xs uppercase tracking-[0.2em] text-ice-300/80">{kicker}</div>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-white md:text-4xl">{title}</h1>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
        {children}
      </div>
    </div>
  );
}

/** Glass card for charts with an accessible expand-to-dialog detail view. */
export function ChartCard({ title, sub, children, className, big, right }: {
  title: string; sub?: ReactNode; children: (expanded: boolean) => ReactNode; className?: string; big?: boolean; right?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);
  return (
    <>
      <Glass strong className={cx('flex flex-col p-4 md:p-5', className)}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div><h2 className="text-[15px] font-medium text-white/90">{title}</h2>{sub && <div className="mt-0.5 text-xs text-white/45">{sub}</div>}</div>
          <div className="flex items-center gap-2">{right}
            <button onClick={() => setOpen(true)} aria-label={`Expand ${title}`} className="rounded-lg p-1.5 text-white/55 hover:bg-white/10 hover:text-white"><Maximize2 size={15} /></button>
          </div>
        </div>
        <div className={cx('min-h-0 grow', big ? 'h-72' : 'h-56')}>{children(false)}</div>
      </Glass>
      <AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-[70] grid place-items-center bg-night-950/70 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)}>
            <motion.div role="dialog" aria-modal="true" aria-label={title} initial={{ scale: 0.96, y: 10 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.97, y: 6 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()} className="glass glass-strong flex h-[80vh] w-full max-w-5xl flex-col p-6">
              <div className="mb-4 flex items-center justify-between">
                <div><h2 className="text-lg font-medium">{title}</h2>{sub && <div className="text-sm text-white/50">{sub}</div>}</div>
                <button autoFocus onClick={() => setOpen(false)} aria-label="Close" className="rounded-lg p-2 hover:bg-white/10"><X size={18} /></button>
              </div>
              <div className="min-h-0 flex-1">{children(true)}</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export const axis = { tick: { fill: 'rgba(233,245,255,.45)', fontSize: 11 }, axisLine: false, tickLine: false } as const;
export const grid = { stroke: 'rgba(255,255,255,.06)', vertical: false } as const;

export function Select<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <label className="glass glass-strong flex items-center gap-2 rounded-2xl! px-3 py-2 text-sm">
      <span className="text-white/50">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)} className="cursor-pointer bg-transparent text-white outline-none [&>option]:bg-night-900">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
