import { useCallback, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend as RLegend } from 'recharts';
import { Car, Factory, Info, Zap } from 'lucide-react';
import { MapView, type LayerState, type Selection } from '../components/MapView';
import { ContextPanel, Breadcrumbs } from '../components/MapPanels';
import { ChartTip, Segmented, SampleBadge, Skeleton } from '../components/Glass';
import { axis, grid } from '../components/Page';
import { DEFAULT_LAYERS, useMapNav } from './MapPage';
import { getPowerPlants, useData } from '../services';
import { haversine, type LngLat } from '../lib/geo';
import { cityReading } from '../data/sample';

type Tab = 'industrial' | 'traffic';
const ENNORE: LngLat = [80.28, 13.17];
const FUEL_COLORS: Record<string, string> = { Coal: '#f87171', Gas: '#fb923c', Oil: '#facc15', Nuclear: '#c084fc', Hydro: '#38bdf8', Solar: '#fde047', Wind: '#5eead4', Biomass: '#86efac' };

export default function Sources() {
  const [tab, setTab] = useState<Tab>('industrial');
  const { target, go } = useMapNav({ kind: 'point', at: ENNORE, range: 32_000 });
  const [sel, setSel] = useState<Selection | null>(null);
  const layers: LayerState = useMemo(() => ({
    ...DEFAULT_LAYERS, stateFill: false, heatmap: false, stations: true,
    industrial: tab === 'industrial', plants: tab === 'industrial', traffic: tab === 'traffic', windDir: true,
  }), [tab]);
  // camera moves to a plain point report 'neighborhood'; keep whatever facility is open in that case
  const onSelect = useCallback((s: Selection) => {
    if (s.level === 'facility' || s.level === 'building') setSel(s);
    else if (s.level !== 'neighborhood') setSel(null);
  }, []);
  const { data: plants } = useData(getPowerPlants);

  const byFuel = useMemo(() => {
    if (!plants) return [];
    const m = new Map<string, { fuel: string; count: number; gw: number }>();
    for (const p of plants.features) {
      const r = m.get(p.properties.fuel) ?? { fuel: p.properties.fuel, count: 0, gw: 0 };
      r.count++; r.gw += p.properties.capacity_mw / 1000; m.set(p.properties.fuel, r);
    }
    return [...m.values()].map((r) => ({ ...r, gw: Math.round(r.gw) })).sort((a, b) => b.gw - a.gw);
  }, [plants]);
  const nearChennai = useMemo(() => (plants?.features ?? []).map((p) => ({ ...p.properties, at: p.geometry.coordinates, km: haversine(ENNORE, p.geometry.coordinates) }))
    .filter((p) => p.km < 120).sort((a, b) => b.capacity_mw - a.capacity_mw).slice(0, 6), [plants]);
  const chennai = cityReading('chennai')!;
  const rush = Array.from({ length: 24 }, (_, h) => {
    const cong = Math.round(25 + 45 * Math.exp(-((h - 9) ** 2) / 4) + 50 * Math.exp(-((h - 19) ** 2) / 5));
    return { h: `${String(h).padStart(2, '0')}:00`, congestion: cong, aqi: Math.round(chennai.aqi * (0.75 + cong / 260)) };
  });

  return (
    <div className="fixed inset-0 overflow-hidden bg-night-950">
      <MapView layers={layers} target={target} onSelect={onSelect} onNavigate={go} />

      <div className="pointer-events-none absolute inset-x-3 top-[68px] z-20 flex flex-wrap items-center gap-2 md:top-[96px] lg:left-4 lg:right-[440px]">
        <div className="glass glass-strong pointer-events-auto rounded-full! p-1">
          <Segmented id="src-tab" value={tab} onChange={(t) => { setTab(t); setSel(null); }} options={[
            { value: 'industrial', label: <span className="flex items-center gap-1.5"><Factory size={14} /> Industrial &amp; emissions</span> },
            { value: 'traffic', label: <span className="flex items-center gap-1.5"><Car size={14} /> Traffic &amp; vehicles</span> },
          ]} />
        </div>
        {sel && <div className="pointer-events-auto"><Breadcrumbs sel={sel} onGo={go} /></div>}
      </div>

      <aside aria-label="Source intelligence" className="glass glass-strong absolute inset-x-2 bottom-2 z-20 max-h-[46dvh] overflow-y-auto rounded-[28px]! p-4 lg:inset-x-auto lg:bottom-4 lg:right-4 lg:top-[96px] lg:max-h-none lg:w-[410px] lg:p-5">
        {sel ? (
          <ContextPanel sel={sel} layers={layers} onGo={go} onClose={() => setSel(null)} />
        ) : tab === 'industrial' ? (
          <div className="space-y-4">
            <header>
              <div className="text-[11px] uppercase tracking-[0.16em] text-ice-300/80">Pollution-source discovery</div>
              <h2 className="text-xl font-semibold">Industrial &amp; emissions</h2>
              <p className="mt-1 text-sm text-white/55">Amber areas are OSM industrial land; dots are power plants from the WRI database. Click any of them.</p>
            </header>
            <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
              {[['Mapped location', 'verified dataset', '#34e0a1'], ['Reported emissions', 'not connected', '#facc15'], ['Model influence', 'not computed', '#ff8f9c']].map(([a, b, c]) => (
                <div key={a} className="rounded-2xl bg-white/[0.04] p-2"><i className="mx-auto mb-1 block h-1.5 w-8 rounded-full" style={{ background: c }} /><div className="text-white/85">{a}</div><div className="text-white/40">{b}</div></div>
              ))}
            </div>
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-[12px] uppercase tracking-[0.12em] text-white/55"><Zap size={13} /> Largest plants within 120 km</h3>
              {!plants ? <Skeleton className="h-40" /> : nearChennai.map((p) => (
                <button key={p.id} onClick={() => { go({ kind: 'point', at: p.at, range: 6_000 }); setSel({ level: 'facility', at: p.at, facility: { kind: 'plant', at: p.at, props: p } }); }}
                  className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-sm hover:bg-white/5">
                  <span className="flex min-w-0 items-center gap-2"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: FUEL_COLORS[p.fuel] ?? '#e5e7eb' }} /><span className="truncate">{p.name}</span></span>
                  <span className="shrink-0 pl-2 text-white/55">{Math.round(p.capacity_mw)} MW</span>
                </button>
              ))}
            </section>
            <section className="h-48">
              <h3 className="mb-2 text-[12px] uppercase tracking-[0.12em] text-white/55">India capacity by fuel (GW, WRI 2021)</h3>
              <ResponsiveContainer height="85%">
                <BarChart data={byFuel} margin={{ left: -24, right: 4 }}>
                  <CartesianGrid {...grid} /><XAxis dataKey="fuel" {...axis} tick={{ ...axis.tick, fontSize: 10 }} interval={0} /><YAxis {...axis} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,.05)' }} content={<ChartTip />} />
                  <Bar dataKey="gw" name="GW" radius={[6, 6, 2, 2]} fill="#fbbf24" />
                </BarChart>
              </ResponsiveContainer>
            </section>
            <p className="flex gap-2 rounded-2xl bg-white/[0.04] p-3 text-xs text-white/55"><Info size={14} className="mt-0.5 shrink-0" />A mapped facility is not evidence of pollution. Attribution needs reported emissions plus dispersion modelling, shown separately with its uncertainty.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <header>
              <div className="text-[11px] uppercase tracking-[0.16em] text-ice-300/80">Traffic intelligence</div>
              <h2 className="text-xl font-semibold">Traffic &amp; vehicles</h2>
              <p className="mt-1 text-sm text-white/55">Road geometry and names are real (OSM). Colours are a congestion <b>proxy by road class</b> — no live traffic feed is connected.</p>
              <div className="mt-2"><SampleBadge text="Congestion & AQI: demo series" /></div>
            </header>
            <section className="h-52">
              <h3 className="mb-2 text-[12px] uppercase tracking-[0.12em] text-white/55">Rush-hour profile vs AQI · Chennai</h3>
              <ResponsiveContainer height="88%">
                <LineChart data={rush} margin={{ left: -24, right: 4 }}>
                  <CartesianGrid {...grid} /><XAxis dataKey="h" {...axis} interval={5} /><YAxis {...axis} />
                  <Tooltip content={<ChartTip />} />
                  <Line dataKey="congestion" name="Congestion index" stroke="#fb923c" dot={false} strokeWidth={2} />
                  <Line dataKey="aqi" name="AQI" stroke="#9be7ff" dot={false} strokeWidth={2} />
                  <RLegend wrapperStyle={{ fontSize: 11 }} />
                </LineChart>
              </ResponsiveContainer>
            </section>
            <section className="rounded-2xl bg-white/[0.04] p-3 text-sm">
              <h3 className="mb-2 text-[12px] uppercase tracking-[0.12em] text-white/55">Vehicle counts</h3>
              <p className="text-white/50">Not connected. When only congestion data is available it is labelled as congestion, never as measured vehicle volume.</p>
            </section>
            <section className="rounded-2xl bg-white/[0.04] p-3 text-sm">
              <h3 className="mb-2 text-[12px] uppercase tracking-[0.12em] text-white/55">Hotspots near corridors</h3>
              <p className="text-white/50">Zoom into a junction and click a building to see named roads within 450 m and the local sample estimate.</p>
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}
