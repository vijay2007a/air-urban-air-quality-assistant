import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import { Building2, ChevronRight, CircleHelp, Factory, Globe, Layers, MapPin, Search, Sparkles, Wind, X, Zap, Route, TriangleAlert, Thermometer, Droplets } from 'lucide-react';
import { AqiPill, ChartTip, Glass, Segmented, Stat, Toggle, SampleBadge, cx } from './Glass';
import { METRICS, RAMP, aqiBand, metricInfo } from '../lib/aqi';
import { bearing, compass, haversine, type LngLat } from '../lib/geo';
import { CITY_READINGS, cityReading, hourlySeries, metricValue, NATIONAL, forecastSeries, type CityReading } from '../data/sample';
import { CITIES, NEIGHBORHOODS, cityById } from '../data/places';
import type { LayerState, MapTarget, Selection } from './MapView';
import { useApp } from '../state/app';

/* ───────────────────────── Layer control ───────────────────────── */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-white/8 pt-3 first:border-0 first:pt-0">
      <h3 className="mb-1.5 px-2 text-[11px] font-medium uppercase tracking-[0.14em] text-white/45">{title}</h3>
      {children}
    </section>
  );
}

export function LayerPanel({ layers, set, onClose }: { layers: LayerState; set: (p: Partial<LayerState>) => void; onClose?: () => void }) {
  const t = (k: keyof LayerState, label: string, hint?: string) => (
    <Toggle on={Boolean(layers[k])} onChange={(v) => set({ [k]: v } as Partial<LayerState>)} label={label} hint={hint} />
  );
  return (
    <Glass strong className="flex max-h-full flex-col p-3 lg:max-h-[calc(100dvh-180px)]">
      <div className="mb-2 flex items-center justify-between px-2 pt-1">
        <h2 className="flex items-center gap-2 text-[15px] font-medium"><Layers size={17} /> Map layers</h2>
        {onClose && <button onClick={onClose} aria-label="Close layers" className="rounded-lg p-1 hover:bg-white/10"><X size={18} /></button>}
      </div>
      <div className="space-y-3 overflow-y-auto pr-1">
        <Group title="Air quality">
          <div className="flex flex-wrap gap-1.5 px-2 pb-2" role="radiogroup" aria-label="Pollutant">
            {METRICS.map((m) => (
              <button key={m.id} role="radio" aria-checked={layers.metric === m.id} onClick={() => set({ metric: m.id })}
                className={cx('rounded-full px-2.5 py-1 text-xs transition', layers.metric === m.id ? 'glass-lens text-white' : 'bg-white/5 text-white/70 hover:bg-white/10')}>
                {m.label}
              </button>
            ))}
          </div>
          <div className="px-2 pb-2">
            <Segmented id="view" size="sm" value={layers.view} onChange={(v) => set({ view: v })}
              options={[{ value: 'now', label: 'Now' }, { value: 'forecast', label: 'Predicted +24h' }, { value: 'lastyear', label: 'Last year' }]} />
          </div>
          {t('stateFill', 'Regional AQI fill')}
          {t('heatmap', 'Pollution heatmap')}
          {t('stations', 'Monitoring points', 'City sample points · stations not connected')}
        </Group>
        <Group title="Environment">
          {t('temperature', 'Temperature')}{t('humidity', 'Humidity')}{t('windDir', 'Wind direction')}{t('windSpeed', 'Wind speed')}
        </Group>
        <Group title="Pollution sources">
          {t('industrial', 'Industrial areas', 'OpenStreetMap land use · zoom 9+')}
          {t('plants', 'Power plants', 'WRI Global Power Plant Database')}
          {t('traffic', 'Traffic congestion', 'Demo proxy by road class · zoom 8+')}
          {t('factories', 'Factories', 'Facility registry not connected')}
          {t('construction', 'Construction sites', 'Data source not connected')}
          {t('fires', 'Satellite fire detections', 'Needs NASA FIRMS key')}
        </Group>
        <Group title="Overlay">
          <label className="block px-2 pb-1">
            <span className="mb-1 flex justify-between text-sm text-white/90">Overlay opacity<b className="font-medium text-white/60">{Math.round(layers.overlayOpacity * 100)}%</b></span>
            <input type="range" min={0.1} max={1} step={0.05} value={layers.overlayOpacity} onChange={(e) => set({ overlayOpacity: Number(e.target.value) })} className="w-full accent-ice-400" aria-label="Overlay opacity" />
          </label>
        </Group>
        <Group title="Intelligence">
          {t('hotspots', 'Hotspot indicators')}{t('alertZones', 'Alert zones')}
        </Group>
      </div>
    </Glass>
  );
}

/** Honest notices for layers whose data isn't connected in this prototype. */
export function LayerNotices({ layers }: { layers: LayerState }) {
  const items = [
    layers.factories && 'Factories: no facility registry connected — showing mapped industrial land and power plants instead.',
    layers.construction && 'Construction sites: data source not connected (integration point: services/index.ts).',
    layers.fires && 'Satellite fire detections: requires a NASA FIRMS API key — not connected.',
    layers.view !== 'now' && (layers.view === 'forecast' ? 'Showing illustrative +24h predicted values.' : 'Showing illustrative same-day-last-year values.'),
  ].filter(Boolean) as string[];
  if (!items.length) return null;
  return (
    <div className="pointer-events-none flex flex-col items-center gap-2" role="status">
      {items.map((s) => <div key={s} className="glass glass-strong pointer-events-auto max-w-md rounded-2xl! px-4 py-2 text-center text-xs text-white/85">{s}</div>)}
    </div>
  );
}

export function Legend({ layers }: { layers: LayerState }) {
  const info = metricInfo(layers.metric);
  const max = 330;
  const ticks = layers.metric === 'aqi' ? [0, 50, 100, 150, 200, 300] : [0, 100, 200, 300].map((v) => Math.round(v / info.scale));
  return (
    <Glass strong className="w-[min(92vw,300px)] rounded-2xl! px-4 py-3 text-xs">
      <div className="mb-2 flex items-center justify-between"><span className="font-medium text-white/90">{info.label}{info.unit && <span className="text-white/50"> · {info.unit}</span>}</span><SampleBadge text="Sample" className="text-[10px]!" /></div>
      <div className="h-2 rounded-full" style={{ background: `linear-gradient(90deg, ${RAMP.map(([v, c]) => `${c} ${(v / max) * 100}%`).join(',')})` }} />
      <div className="mt-1 flex justify-between text-white/50">{ticks.map((t) => <span key={t}>{t}</span>)}</div>
      {layers.traffic && <div className="mt-2 flex items-center gap-2 text-white/60"><Route size={13} /> Road class proxy: <i className="h-1 w-4 rounded bg-[#ff4d4d]" />motorway <i className="h-1 w-4 rounded bg-[#ffc93d]" />primary</div>}
      {layers.plants && <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-white/60">{Object.entries({ Coal: '#f87171', Gas: '#fb923c', Hydro: '#38bdf8', Solar: '#fde047', Wind: '#5eead4', Nuclear: '#c084fc' }).map(([k, c]) => <span key={k} className="flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: c }} />{k}</span>)}</div>}
    </Glass>
  );
}

/* ───────────────────────── Search & breadcrumbs ───────────────────────── */
type Hit = { label: string; sub: string; t: MapTarget };
const STATES = [...new Set(CITIES.map((c) => c.state))].sort();
const INDEX: Hit[] = [
  ...STATES.map((s) => ({ label: s, sub: 'State / UT', t: { kind: 'state', name: s } as MapTarget })),
  ...CITIES.map((c) => ({ label: c.name, sub: `City · ${c.state}`, t: { kind: 'city', id: c.id } as MapTarget })),
  ...NEIGHBORHOODS.map((n) => ({ label: n.name, sub: `Neighbourhood · ${cityById(n.city)?.name}`, t: { kind: 'neighborhood', id: n.id } as MapTarget })),
];

export function SearchBox({ onGo }: { onGo: (t: MapTarget) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const hits = useMemo(() => (q.trim() ? INDEX.filter((h) => h.label.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : []), [q]);
  const choose = (h: Hit) => { onGo(h.t); setQ(h.label); setOpen(false); };
  return (
    <div className="relative">
      <Glass strong className="flex items-center gap-2 rounded-2xl! px-3">
        <Search size={17} className="text-white/60" aria-hidden />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setI(0); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(x + 1, hits.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
            if (e.key === 'Enter' && hits[i]) choose(hits[i]);
            if (e.key === 'Escape') setOpen(false);
          }}
          role="combobox" aria-expanded={open && hits.length > 0} aria-controls="search-list" aria-autocomplete="list" aria-label="Search states, cities, neighbourhoods"
          placeholder="Search Chennai, Guindy, Delhi…" className="h-11 w-full bg-transparent text-sm text-white outline-none placeholder:text-white/40" />
      </Glass>
      {open && hits.length > 0 && (
        <ul id="search-list" role="listbox" className="glass glass-strong absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-2xl! p-1.5">
          {hits.map((h, k) => (
            <li key={h.label + h.sub} role="option" aria-selected={k === i}>
              <button onMouseDown={() => choose(h)} className={cx('flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm', k === i ? 'bg-white/10' : 'hover:bg-white/5')}>
                <span>{h.label}</span><span className="text-[11px] text-white/45">{h.sub}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Breadcrumbs({ sel, onGo }: { sel: Selection; onGo: (t: MapTarget) => void }) {
  const city = sel.cityId ? cityById(sel.cityId) : undefined;
  const crumbs: { label: string; t?: MapTarget }[] = [{ label: 'India', t: { kind: 'india' } }];
  if (sel.state) crumbs.push({ label: sel.state, t: { kind: 'state', name: sel.state } });
  if (sel.district && sel.district !== city?.name) crumbs.push({ label: sel.district, t: sel.state ? { kind: 'district', name: sel.district, state: sel.state } : undefined });
  if (city && sel.level !== 'state' && sel.level !== 'district') crumbs.push({ label: city.name, t: { kind: 'city', id: city.id } });
  if (sel.neighborhood && ['neighborhood', 'building'].includes(sel.level)) crumbs.push({ label: sel.neighborhood.name, t: { kind: 'neighborhood', id: sel.neighborhood.id } });
  if (sel.level === 'building') crumbs.push({ label: 'Building' });
  if (sel.level === 'facility') crumbs.push({ label: sel.facility?.kind === 'plant' ? 'Power plant' : 'Industrial area' });
  return (
    <nav aria-label="Location" className="glass glass-strong flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl! px-2 py-1.5 text-sm">
      {crumbs.map((c, i) => (
        <span key={i} className="flex shrink-0 items-center gap-1">
          {i > 0 && <ChevronRight size={14} className="text-white/35" aria-hidden />}
          {c.t && i < crumbs.length - 1
            ? <button onClick={() => onGo(c.t!)} className="rounded-lg px-2 py-1 text-white/70 hover:bg-white/10 hover:text-white">{c.label}</button>
            : <span aria-current="location" className="px-2 py-1 font-medium text-white">{c.label}</span>}
        </span>
      ))}
    </nav>
  );
}

/* ───────────────────────── Context panels ───────────────────────── */
function Section({ title, icon, children, note }: { title: string; icon?: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="rounded-2xl bg-white/[0.035] p-3" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.06)' }}>
      <h3 className="mb-2 flex items-center gap-2 text-[12px] font-medium uppercase tracking-[0.12em] text-white/55">{icon}{title}</h3>
      {children}
      {note && <p className="mt-2 text-[11px] leading-snug text-white/40">{note}</p>}
    </section>
  );
}
const Row = ({ k, v }: { k: ReactNode; v: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3 py-1 text-sm"><span className="text-white/50">{k}</span><span className="text-right text-white/90">{v}</span></div>
);
const Missing = ({ children }: { children: ReactNode }) => <span className="text-white/40 italic">{children}</span>;

function Pollutants({ r }: { r: CityReading }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {METRICS.filter((m) => m.id !== 'aqi').map((m) => <Stat key={m.id} label={m.label} value={r[m.id]} unit={m.unit} />)}
    </div>
  );
}

function Spark({ id, base }: { id: string; base: number }) {
  const data = useMemo(() => hourlySeries(id, 24, base), [id, base]);
  return (
    <div className="h-20">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <defs><linearGradient id={`sp-${id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#5fd4f5" stopOpacity={0.5} /><stop offset="1" stopColor="#5fd4f5" stopOpacity={0} /></linearGradient></defs>
          <YAxis hide domain={['dataMin - 10', 'dataMax + 10']} />
          <Tooltip content={<ChartTip fmt={(l) => new Date(Number(l)).toLocaleTimeString([], { hour: '2-digit' })} />} />
          <Area dataKey="aqi" name="AQI" type="monotone" stroke="#9be7ff" strokeWidth={1.6} fill={`url(#sp-${id})`} isAnimationActive />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function Head({ kicker, title, onClose, children }: { kicker: string; title: ReactNode; onClose?: () => void; children?: ReactNode }) {
  return (
    <header className="mb-3 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[11px] uppercase tracking-[0.16em] text-ice-300/80">{kicker}</div>
        <h2 className="truncate text-xl font-semibold text-white">{title}</h2>
        {children}
      </div>
      {onClose && <button onClick={onClose} aria-label="Close panel" className="rounded-lg p-1.5 text-white/70 hover:bg-white/10"><X size={18} /></button>}
    </header>
  );
}

export function ContextPanel({ sel, layers, onGo, onClose }: { sel: Selection; layers: LayerState; onGo: (t: MapTarget) => void; onClose?: () => void }) {
  const { askAssistant } = useApp();
  const { metric, view } = layers, info = metricInfo(metric);
  const ranked = [...CITY_READINGS].sort((a, b) => metricValue(b, metric, view) - metricValue(a, metric, view));

  if (sel.level === 'building' && sel.building) return <BuildingInspector sel={sel} onClose={onClose} />;
  if (sel.level === 'facility' && sel.facility) return <FacilityPanel sel={sel} onClose={onClose} />;

  if (sel.level === 'india') {
    return (
      <div className="space-y-3">
        <Head kicker="Country overview" title="India" onClose={onClose}><div className="mt-1"><SampleBadge /></div></Head>
        <div className="flex items-end gap-3">
          <div className="text-gradient-aqi text-5xl font-medium leading-none">{NATIONAL.aqi}</div>
          <div className="pb-1"><AqiPill v={NATIONAL.aqi} /><div className="mt-1 text-xs text-white/50">National AQI (sample)</div></div>
        </div>
        <Section title={`Highest ${info.label}`} icon={<TriangleAlert size={13} />}>
          {ranked.slice(0, 5).map((c) => <CityRow key={c.id} c={c} v={metricValue(c, metric, view)} onClick={() => onGo({ kind: 'city', id: c.id })} />)}
        </Section>
        <Section title="Cleanest" icon={<Sparkles size={13} />}>
          {ranked.slice(-3).reverse().map((c) => <CityRow key={c.id} c={c} v={metricValue(c, metric, view)} onClick={() => onGo({ kind: 'city', id: c.id })} />)}
        </Section>
        <p className="px-1 text-xs text-white/45">Hover a state to see it outlined, click to fly in. Keep zooming for districts, cities, streets and real 3D buildings.</p>
      </div>
    );
  }

  const city = sel.cityId ? cityReading(sel.cityId) : undefined;
  if (sel.level === 'state' || sel.level === 'district') {
    const cs = CITY_READINGS.filter((c) => c.state === sel.state);
    const near = sel.at ? [...CITY_READINGS].sort((a, b) => haversine(a.at, sel.at!) - haversine(b.at, sel.at!))[0] : undefined;
    const avg = cs.length ? Math.round(cs.reduce((s, c) => s + c.aqi, 0) / cs.length) : near?.aqi ?? 0;
    return (
      <div className="space-y-3">
        <Head kicker={sel.level === 'state' ? 'State / UT' : `District · ${sel.state}`} title={sel.level === 'state' ? sel.state : sel.district} onClose={onClose}><div className="mt-1"><SampleBadge /></div></Head>
        <div className="flex items-end gap-3">
          <div className="text-5xl font-medium leading-none text-white">{avg || '—'}</div>
          {avg > 0 && <div className="pb-1"><AqiPill v={avg} /><div className="mt-1 text-xs text-white/50">{sel.level === 'state' ? 'Average of sample city points' : `Nearest sample point: ${near?.name}`}</div></div>}
        </div>
        <Section title="Cities" icon={<MapPin size={13} />} note={sel.level === 'district' ? 'District-level readings are not connected; values come from the nearest sample city.' : undefined}>
          {(cs.length ? cs : near ? [near] : []).map((c) => <CityRow key={c.id} c={c} v={metricValue(c, metric, view)} onClick={() => onGo({ kind: 'city', id: c.id })} />)}
        </Section>
        <p className="px-1 text-xs text-white/45">Zoom in to see district boundaries; click a district or city to continue down.</p>
      </div>
    );
  }

  if (!city) return null;
  const hoods = NEIGHBORHOODS.filter((n) => n.city === city.id);
  return (
    <div className="space-y-3">
      <Head kicker={sel.level === 'neighborhood' ? `Neighbourhood · ${city.name}` : `City · ${city.state}`} title={sel.level === 'neighborhood' ? sel.neighborhood?.name ?? 'Selected area' : city.name} onClose={onClose}>
        <div className="mt-1 flex flex-wrap gap-1.5"><SampleBadge />{sel.district && <span className="chip">{sel.district} district</span>}</div>
      </Head>
      {sel.neighborhood?.note && <p className="text-sm text-white/60">{sel.neighborhood.note}</p>}
      <div className="flex items-end gap-3">
        <div className="text-gradient-aqi text-5xl font-medium leading-none">{city.aqi}</div>
        <div className="pb-1"><AqiPill v={city.aqi} /><div className="mt-1 text-xs text-white/50">{sel.level === 'neighborhood' ? `City-level sample for ${city.name}` : 'City sample reading'}</div></div>
      </div>
      <Section title="Last 24 hours" note="Illustrative series."><Spark id={city.id} base={city.aqi} /></Section>
      <Section title="Pollutants"><Pollutants r={city} /></Section>
      <Section title="Weather" icon={<Wind size={13} />}>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Wind" value={`${compass(city.windDir)}`} sub={`${city.windKmh} km/h`} />
          <Stat label="Temp" value={`${city.temp}°`} /><Stat label="Humidity" value={`${city.humidity}%`} />
        </div>
      </Section>
      {sel.level === 'city' && hoods.length > 0 && (
        <Section title="Explore neighbourhoods" icon={<Building2 size={13} />}>
          <div className="flex flex-wrap gap-1.5">
            {hoods.map((n) => <button key={n.id} onClick={() => onGo({ kind: 'neighborhood', id: n.id })} className="chip hover:bg-white/15">{n.name}</button>)}
          </div>
        </Section>
      )}
      {sel.level === 'neighborhood' && <p className="rounded-2xl bg-ice-400/10 px-3 py-2 text-sm text-ice-200">Click any 3D building to inspect it.</p>}
      <div className="flex gap-2">
        <button onClick={() => askAssistant(`${sel.neighborhood?.name ?? city.name}`)} className="glass glass-hover flex flex-1 items-center justify-center gap-2 rounded-2xl! py-2.5 text-sm"><Sparkles size={15} /> Ask assistant</button>
        <Link to={`/forecast?city=${city.id}`} className="glass glass-hover flex flex-1 items-center justify-center gap-2 rounded-2xl! py-2.5 text-sm">Forecast <ChevronRight size={15} /></Link>
      </div>
    </div>
  );
}

function CityRow({ c, v, onClick }: { c: CityReading; v: number; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-sm hover:bg-white/5">
      <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: aqiBand(c.aqi).color }} />{c.name}</span>
      <span className="text-white/70">{Math.round(v * 10) / 10}</span>
    </button>
  );
}

/* ───────────────────────── Building inspector ───────────────────────── */
function BuildingInspector({ sel, onClose }: { sel: Selection; onClose?: () => void }) {
  const { askAssistant } = useApp();
  const b = sel.building!;
  const [tab, setTab] = useState<'overview' | 'air' | 'sources' | 'forecast' | 'ai'>('overview');
  const city = cityReading(sel.cityId!)!;
  const km = haversine(b.at, city.at);
  const preds = useMemo(() => {
    const s = forecastSeries(city.id, 24, 'ens');
    return [1, 3, 6, 12, 24].map((h) => ({ h, v: s[h].v, band: s[h].band }));
  }, [city.id]);
  const name = b.place ? `Building near ${b.place}` : 'Mapped building';

  return (
    <div className="space-y-3">
      <Head kicker="Building inspector" title={name} onClose={onClose}>
        <div className="mt-1 flex flex-wrap gap-1.5"><span className="chip">Real OSM footprint</span><SampleBadge text="Air data: sample estimate" /></div>
      </Head>
      <Segmented id="insp" size="sm" value={tab} onChange={setTab}
        options={[{ value: 'overview', label: 'Overview' }, { value: 'air', label: 'Air' }, { value: 'sources', label: 'Sources' }, { value: 'forecast', label: 'Forecast' }, { value: 'ai', label: 'AI' }]} />

      {tab === 'overview' && (
        <>
          <Section title="Location" icon={<MapPin size={13} />}>
            <Row k="Coordinates" v={`${b.at[1].toFixed(5)}, ${b.at[0].toFixed(5)}`} />
            <Row k="Area" v={b.place ?? <Missing>Unnamed locality</Missing>} />
            <Row k="District" v={sel.district ?? <Missing>Unknown</Missing>} />
            <Row k="State" v={sel.state ?? '—'} />
          </Section>
          <Section title="Structure" icon={<Building2 size={13} />} note={b.heightSource === 'photogrammetry' ? 'Footprint from OpenStreetMap; height measured from the photorealistic 3D mesh.' : 'Footprint and height from OpenStreetMap via OpenFreeMap. Untagged buildings fall back to an estimate.'}>
            <Row k={b.heightSource === 'photogrammetry' ? 'Measured height' : 'Mapped height'} v={`${b.height} m`} />
            <Row k="Est. floors" v={b.levels ?? <Missing>Not tagged</Missing>} />
            <Row k="Footprint" v={`${b.area.toLocaleString()} m²`} />
          </Section>
          <div className="flex items-end gap-3 px-1">
            <div className="text-gradient-aqi text-4xl font-medium leading-none">{city.aqi}</div>
            <div className="pb-0.5"><AqiPill v={city.aqi} /><div className="mt-1 text-[11px] text-white/45">Estimate from {city.name} sample ({km.toFixed(1)} km)</div></div>
          </div>
        </>
      )}

      {tab === 'air' && (
        <>
          <Section title="Air quality (estimated)" note={<>Freshness: <b>sample — not live</b>. Source: nearest sample city point ({city.name}, {km.toFixed(1)} km). No sensor is mapped at building level.</>}>
            <div className="mb-3 flex items-center gap-3"><span className="text-3xl font-semibold">{city.aqi}</span><AqiPill v={city.aqi} /></div>
            <Pollutants r={city} />
          </Section>
          <Section title="Exposure estimate" note="Range widens with distance from the sample point; no sensor is mapped at this building.">
            <Row k="Estimated AQI" v={`${city.aqi} (likely ${Math.round(city.aqi * (0.8 - km / 100))}–${Math.round(city.aqi * (1.2 + km / 100))})`} />
            <Row k="Confidence" v="Low" />
            <Row k="Monitoring stations nearby" v={<Missing>Station feed not connected</Missing>} />
          </Section>
          <Section title="Weather & movement" icon={<Wind size={13} />}>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Wind from" value={compass(city.windDir)} sub={`${city.windDir}° · ${city.windKmh} km/h`} />
              <Stat label="Carries toward" value={compass((city.windDir + 180) % 360)} />
              <Stat label={<span className="flex items-center gap-1"><Thermometer size={11} />Temp</span>} value={`${city.temp}°C`} />
              <Stat label={<span className="flex items-center gap-1"><Droplets size={11} />Humidity</span>} value={`${city.humidity}%`} />
            </div>
          </Section>
        </>
      )}

      {tab === 'sources' && (
        <>
          <Section title="Nearby mapped sources" icon={<Factory size={13} />} note="Proximity is not evidence of pollution. Influence needs measured emissions and dispersion modelling.">
            <Row k="Industrial land parcels ≤2.5 km" v={b.industrialParcels ? `${b.industrialParcels} (OSM)` : <Missing>None in loaded tiles</Missing>} />
            <Row k="Construction activity" v={<Missing>Not connected</Missing>} />
            <div className="mt-2 text-[12px] text-white/50">Power plants within 40 km (WRI)</div>
            {b.plants.length ? b.plants.map((p) => <Row key={p.name} k={<span className="flex items-center gap-1.5"><Zap size={12} />{p.name}</span>} v={`${p.fuel} · ${p.km.toFixed(1)} km`} />) : <p className="text-sm text-white/40">None mapped.</p>}
          </Section>
          <Section title="Traffic corridors" icon={<Route size={13} />} note="Road names are real (OSM). Congestion and vehicle counts are not connected.">
            {b.roads.length ? b.roads.map((r) => <Row key={r} k={r} v={<Missing>congestion n/a</Missing>} />) : <p className="text-sm text-white/40">No named roads within 450 m in loaded tiles.</p>}
          </Section>
        </>
      )}

      {tab === 'forecast' && (
        <Section title="Predicted AQI (ensemble, demo)" note="Demonstration output — model not connected. Bands widen with horizon.">
          <div className="flex items-end justify-between gap-2 pt-2">
            {preds.map((p) => (
              <div key={p.h} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs text-white/80">{p.v}</span>
                <div className="relative w-full rounded-full bg-white/5" style={{ height: 90 }}>
                  <div className="absolute inset-x-1 rounded-full opacity-30" style={{ bottom: `${(p.band[0] / 350) * 100}%`, height: `${((p.band[1] - p.band[0]) / 350) * 100}%`, background: aqiBand(p.v).color }} />
                  <div className="absolute inset-x-2 bottom-0 rounded-full" style={{ height: `${(p.v / 350) * 100}%`, background: `linear-gradient(180deg, ${aqiBand(p.v).color}, transparent)` }} />
                </div>
                <span className="text-[11px] text-white/45">{p.h}h</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {tab === 'ai' && (
        <Section title="Assistant insight" icon={<Sparkles size={13} />} note="Demonstration content generated from the facts above — not real AI reasoning.">
          <p className="text-sm leading-relaxed text-white/85">
            The sample estimate here is <b>{city.aqi}</b> ({aqiBand(city.aqi).label}). Likely contributors in this scenario: traffic along{' '}
            {b.roads.slice(0, 2).join(' and ') || 'nearby arterial roads'}
            {b.industrialParcels ? `, ${b.industrialParcels} mapped industrial parcel${b.industrialParcels > 1 ? 's' : ''} within 2.5 km` : ''}
            {b.plants[0] ? `, and ${b.plants[0].name} (${b.plants[0].km.toFixed(0)} km)` : ''}. Wind from the {compass(city.windDir)} at {city.windKmh} km/h would carry emissions toward the {compass((city.windDir + 180) % 360)}.
          </p>
          <div className="mt-3 flex items-center gap-2 text-xs"><span className="chip">Confidence: low</span><span className="text-white/45">No building-level sensor; city sample used.</span></div>
          <button onClick={() => askAssistant(`${name} (${b.at[1].toFixed(4)}, ${b.at[0].toFixed(4)})`)} className="glass glass-hover mt-3 flex w-full items-center justify-center gap-2 rounded-2xl! py-2.5 text-sm"><Sparkles size={15} /> Ask about this building</button>
        </Section>
      )}
    </div>
  );
}

/* ───────────────────────── Facility panel ───────────────────────── */
function FacilityPanel({ sel, onClose }: { sel: Selection; onClose?: () => void }) {
  const f = sel.facility!;
  const nearest = [...CITY_READINGS].map((c) => ({ c, km: haversine(f.at, c.at) })).sort((a, b) => a.km - b.km).slice(0, 3);
  const n0 = nearest[0];
  const toward = (n0.c.windDir + 180) % 360, toCity = bearing(f.at, n0.c.at as LngLat);
  const diff = Math.abs(((toward - toCity + 540) % 360) - 180);
  return (
    <div className="space-y-3">
      <Head kicker={f.kind === 'plant' ? 'Power plant' : 'Industrial area'} title={f.kind === 'plant' ? f.props.name : f.name ?? 'Unnamed industrial land'} onClose={onClose}>
        <div className="mt-1 flex flex-wrap gap-1.5"><span className="chip"><Globe size={11} /> Mapped location</span><span className="chip">Not classified as a polluter</span></div>
      </Head>
      <Section title="1 · Mapped location (source data)" note={f.kind === 'plant' ? `WRI Global Power Plant Database v1.3 (CC BY 4.0) · original source: ${f.props.source || 'n/a'}` : 'OpenStreetMap land use = industrial.'}>
        {f.kind === 'plant' ? (
          <>
            <Row k="Fuel" v={f.props.fuel} /><Row k="Capacity" v={`${Math.round(f.props.capacity_mw).toLocaleString()} MW`} />
            <Row k="Commissioned" v={f.props.year ?? <Missing>n/a</Missing>} /><Row k="Owner" v={f.props.owner ?? <Missing>n/a</Missing>} />
          </>
        ) : <Row k="Mapped area" v={`${f.areaKm2 < 0.01 ? '<0.01' : f.areaKm2.toFixed(2)} km²`} />}
        <Row k="Coordinates" v={`${f.at[1].toFixed(4)}, ${f.at[0].toFixed(4)}`} /><Row k="State" v={sel.state ?? '—'} />
      </Section>
      <Section title="2 · Reported emissions" icon={<Factory size={13} />}>
        <p className="text-sm text-white/50">No reported or monitored emissions dataset is connected. Regulatory information (e.g. consent-to-operate status) is not available in this prototype.</p>
      </Section>
      <Section title="3 · Nearby air-quality points (sample)">
        {nearest.map(({ c, km }) => <Row key={c.id} k={c.name} v={`AQI ${c.aqi} · ${km.toFixed(0)} km`} />)}
      </Section>
      <Section title="4 · Model-estimated influence" icon={<CircleHelp size={13} />} note="Not computed: requires emissions inventory, stack data and a dispersion model.">
        <Row k={`Wind vs ${n0.c.name}`} v={diff < 45 ? `${n0.c.name} is downwind (sample wind)` : 'Not downwind (sample wind)'} />
        <div className="mt-2 text-[12px] text-white/50">Uncertainty</div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full w-[92%] rounded-full bg-gradient-to-r from-amber-300/70 to-rose-400/80" /></div>
        <div className="mt-1 flex justify-between text-[11px] text-white/40"><span>low</span><span>very high</span></div>
      </Section>
    </div>
  );
}
