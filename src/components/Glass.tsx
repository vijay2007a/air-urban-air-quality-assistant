import { motion } from 'motion/react';
import type { ComponentProps, ReactNode } from 'react';
import { aqiBand } from '../lib/aqi';
import { SAMPLE_LABEL } from '../data/sample';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

export function Glass({ className, hover, strong, ...p }: ComponentProps<'div'> & { hover?: boolean; strong?: boolean }) {
  return <div className={cx('glass', strong && 'glass-strong', hover && 'glass-hover', className)} {...p} />;
}

export function SampleBadge({ text = SAMPLE_LABEL, className }: { text?: string; className?: string }) {
  return (
    <span className={cx('chip', className)} title="Values are illustrative and not current measurements">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-300/90" aria-hidden /> {text}
    </span>
  );
}

export function AqiPill({ v, className }: { v: number; className?: string }) {
  const b = aqiBand(v);
  return (
    <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium text-white', className)}
      style={{ background: `${b.color}cc`, boxShadow: `inset 0 1px 0 rgba(255,255,255,.35), 0 0 14px -2px ${b.color}` }}>
      {b.label}
    </span>
  );
}

export function Toggle({ on, onChange, label, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}
      className="group flex w-full items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-left text-sm transition hover:bg-white/5 disabled:opacity-40">
      <span className="min-w-0">
        <span className="block truncate text-white/90">{label}</span>
        {hint && <span className="block truncate text-[11px] text-white/45">{hint}</span>}
      </span>
      <span className={cx('relative h-5 w-9 shrink-0 rounded-full transition-colors', on ? 'bg-ice-400/70' : 'bg-white/12')}
        style={{ boxShadow: 'inset 0 1px 2px rgba(0,0,0,.4), inset 0 0 0 1px rgba(255,255,255,.12)' }}>
        <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all duration-300', on ? 'left-[18px]' : 'left-0.5')}
          style={{ boxShadow: '0 1px 3px rgba(0,0,0,.5), inset 0 -1px 2px rgba(0,0,0,.15)' }} />
      </span>
    </button>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, id, size = 'md' }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; id: string; size?: 'sm' | 'md';
}) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-1 rounded-full bg-white/[0.04] p-1" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.08)' }}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={cx('relative rounded-full font-medium transition-colors', size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm', o.value === value ? 'text-white' : 'text-white/60 hover:text-white/90')}>
          {o.value === value && <motion.span layoutId={`seg-${id}`} className="glass-lens absolute inset-0" transition={{ type: 'spring', bounce: 0.18, duration: 0.55 }} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} aria-hidden />;
}

export function PanelTitle({ icon, children, right }: { icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-[15px] font-medium text-white/90">{icon}{children}</h2>
      {right}
    </div>
  );
}

export function Stat({ label, value, unit, sub }: { label: ReactNode; value: ReactNode; unit?: string; sub?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] px-3 py-2.5" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.07)' }}>
      <div className="text-[11px] uppercase tracking-wider text-white/45">{label}</div>
      <div className="mt-0.5 text-lg font-semibold text-white">{value}{unit && <span className="ml-1 text-xs font-normal text-white/50">{unit}</span>}</div>
      {sub && <div className="text-[11px] text-white/45">{sub}</div>}
    </div>
  );
}

/** Glass tooltip body for Recharts. */
export function ChartTip({ active, payload, label, fmt }: { active?: boolean; payload?: { name?: string; value?: unknown; color?: string }[]; label?: unknown; fmt?: (l: unknown) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass glass-strong rounded-xl! px-3 py-2 text-xs">
      <div className="mb-1 text-white/60">{fmt ? fmt(label) : String(label)}</div>
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-2 text-white">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          {p.name}: <b>{Array.isArray(p.value) ? p.value.join('–') : String(p.value)}</b>
        </div>
      ))}
    </div>
  );
}
