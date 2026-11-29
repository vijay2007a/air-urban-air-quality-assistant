import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { BellRing, CheckCheck, Circle, MapPin, ShieldAlert, TriangleAlert } from 'lucide-react';
import { Page, Select } from '../components/Page';
import { Glass, Segmented, SampleBadge, Toggle, cx } from '../components/Glass';
import { useApp } from '../state/app';
import { ALERTS, type AlertItem, type Severity } from '../data/sample';
import { cityById } from '../data/places';
import { METRICS, type Metric } from '../lib/aqi';

const SEV: Record<Severity, { label: string; color: string }> = {
  critical: { label: 'Critical', color: '#ff4d6d' }, high: { label: 'High', color: '#fb923c' },
  moderate: { label: 'Moderate', color: '#facc15' }, info: { label: 'Info', color: '#7dd3fc' },
};
const ago = (m: number) => (m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`);

export default function Alerts() {
  const [params] = useSearchParams();
  const { readIds, markRead, markUnread, settings, setSettings } = useApp();
  const [sev, setSev] = useState<'all' | Severity>('all');
  const [pol, setPol] = useState<'all' | Metric>('all');
  const [openId, setOpenId] = useState<string>(() => params.get('id') ?? ALERTS[0].id);

  const list = useMemo(() => ALERTS.filter((a) => (sev === 'all' || a.severity === sev) && (pol === 'all' || a.pollutant === pol)), [sev, pol]);
  const open = ALERTS.find((a) => a.id === openId);
  const n = settings.notify;
  const setN = (p: Partial<typeof n>) => setSettings({ ...settings, notify: { ...n, ...p } });

  return (
    <Page kicker="Notification center" title="Smart Alerts" actions={<>
      <SampleBadge text="Sample alerts · delivery not connected" />
      <button onClick={() => markRead(ALERTS.map((a) => a.id))} className="glass glass-hover flex items-center gap-2 rounded-2xl! px-4 py-2 text-sm"><CheckCheck size={15} /> Mark all read</button>
    </>}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented id="sev" value={sev} onChange={setSev} options={[{ value: 'all', label: 'All' }, ...(Object.keys(SEV) as Severity[]).map((s) => ({ value: s, label: SEV[s].label }))]} />
        <Select label="Pollutant" value={pol} onChange={setPol} options={[{ value: 'all', label: 'Any' }, ...METRICS.map((m) => ({ value: m.id, label: m.label }))]} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr_.9fr]">
        {/* timeline */}
        <Glass strong className="p-3">
          <h2 className="mb-2 px-2 pt-1 text-[15px] font-medium">Timeline</h2>
          {list.length === 0 && <p className="px-2 py-10 text-center text-sm text-white/45">No alerts match these filters.</p>}
          <ol className="relative">
            {list.map((a, i) => (
              <li key={a.id} className="relative pl-7">
                {i < list.length - 1 && <span className="absolute left-[13px] top-6 h-full w-px bg-white/10" aria-hidden />}
                <span className="absolute left-2 top-4 h-3 w-3 rounded-full" style={{ background: SEV[a.severity].color, boxShadow: `0 0 10px ${SEV[a.severity].color}`, opacity: readIds.has(a.id) ? 0.4 : 1 }} />
                <button onClick={() => { setOpenId(a.id); markRead([a.id]); }} aria-current={openId === a.id}
                  className={cx('mb-1 w-full rounded-2xl px-3 py-2.5 text-left transition', openId === a.id ? 'bg-white/10' : 'hover:bg-white/5')}>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-white/45"><span>{a.kind}</span><span>{ago(a.minutesAgo)}</span></div>
                  <div className={cx('mt-0.5 text-sm', readIds.has(a.id) ? 'text-white/60' : 'font-medium text-white')}>{a.title}</div>
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-white/45"><MapPin size={11} />{cityById(a.city)?.name}{a.verification && <span className="chip ml-1 text-[10px]! text-amber-200">Unverified</span>}</div>
                </button>
              </li>
            ))}
          </ol>
        </Glass>

        {/* detail */}
        <AnimatePresence mode="wait">
          {open && <AlertDetail key={open.id} a={open} read={readIds.has(open.id)} onUnread={() => markUnread(open.id)} />}
        </AnimatePresence>

        {/* preferences */}
        <Glass strong className="h-fit p-4">
          <h2 className="mb-1 flex items-center gap-2 text-[15px] font-medium"><BellRing size={16} /> Notification preferences</h2>
          <p className="mb-3 text-xs text-white/45">Saved on this device. Delivery (push/email/SMS) is not connected.</p>
          <div className="mb-3">
            <div className="mb-1.5 text-xs text-white/55">Minimum severity</div>
            <Segmented id="minsev" size="sm" value={n.minSeverity} onChange={(v) => setN({ minSeverity: v })} options={(['info', 'moderate', 'high', 'critical'] as Severity[]).map((s) => ({ value: s, label: SEV[s].label }))} />
          </div>
          <label className="mb-3 block">
            <div className="mb-1 flex justify-between text-xs text-white/55"><span>AQI threshold</span><b className="text-white">{n.aqiThreshold}</b></div>
            <input type="range" min={50} max={400} step={10} value={n.aqiThreshold} onChange={(e) => setN({ aqiThreshold: Number(e.target.value) })} className="w-full accent-ice-400" aria-label="AQI threshold" />
          </label>
          <Toggle on={n.predicted} onChange={(v) => setN({ predicted: v })} label="Predicted increases" />
          <Toggle on={n.anomalies} onChange={(v) => setN({ anomalies: v })} label="Anomalies & spikes" />
          <Toggle on={n.stations} onChange={(v) => setN({ stations: v })} label="Station outages" />
          <Toggle on={n.industrial} onChange={(v) => setN({ industrial: v })} label="Potential industrial events" hint="Always shown as requiring verification" />
        </Glass>
      </div>
    </Page>
  );
}

function AlertDetail({ a, read, onUnread }: { a: AlertItem; read: boolean; onUnread: () => void }) {
  const c = cityById(a.city)!;
  const s = SEV[a.severity];
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3 }}>
      <Glass strong className="p-5">
        <div className="flex items-center gap-2">
          <span className="rounded-full px-2.5 py-0.5 text-xs font-medium text-night-950" style={{ background: s.color }}>{s.label}</span>
          <span className="text-xs text-white/50">{a.kind} · {ago(a.minutesAgo)}</span>
        </div>
        <h2 className="mt-3 text-xl font-semibold leading-snug">{a.title}</h2>
        {a.verification && (
          <div className="mt-3 flex gap-2 rounded-2xl border border-amber-300/30 bg-amber-300/10 p-3 text-sm text-amber-100">
            <ShieldAlert size={16} className="mt-0.5 shrink-0" />Requires verification. This is not a confirmed violation and no facility is identified.
          </div>
        )}
        <p className="mt-3 text-sm leading-relaxed text-white/70">{a.detail}</p>
        <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-2xl bg-white/[0.04] p-3"><dt className="text-[11px] uppercase tracking-wider text-white/45">Location</dt><dd className="mt-0.5">{c.name}, {c.state}</dd></div>
          <div className="rounded-2xl bg-white/[0.04] p-3"><dt className="text-[11px] uppercase tracking-wider text-white/45">Pollutant</dt><dd className="mt-0.5">{a.pollutant ? METRICS.find((m) => m.id === a.pollutant)!.label : 'Multiple'}</dd></div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to={`/map?city=${c.id}`} className="glass glass-hover flex items-center gap-2 rounded-2xl! px-4 py-2 text-sm"><MapPin size={15} /> View on map</Link>
          <Link to={`/forecast?city=${c.id}`} className="glass glass-hover flex items-center gap-2 rounded-2xl! px-4 py-2 text-sm"><TriangleAlert size={15} /> Forecast</Link>
          {read && <button onClick={onUnread} className="flex items-center gap-2 rounded-2xl px-4 py-2 text-sm text-white/60 hover:bg-white/5"><Circle size={13} /> Mark unread</button>}
        </div>
        <p className="mt-4 text-[11px] text-white/35">Sample alert for interface demonstration.</p>
      </Glass>
    </motion.div>
  );
}
