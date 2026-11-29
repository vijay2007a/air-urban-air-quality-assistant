import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis, Legend as RLegend } from 'recharts';
import { ArrowDownUp, Search } from 'lucide-react';
import { Page, ChartCard, axis, grid, Select } from '../components/Page';
import { AqiPill, ChartTip, Glass, Segmented, SampleBadge, Skeleton, cx } from '../components/Glass';
import { aqiBand, METRICS } from '../lib/aqi';
import { hash01 } from '../lib/geo';
import { dailySeries, hourlySeries, NATIONAL, type CityReading } from '../data/sample';
import { getCityReadings, useData } from '../services';

type Range = '24h' | '7d' | '30d' | '1y';
const REGIONS: Record<string, string[]> = {
  North: ['Delhi', 'Haryana', 'Punjab', 'Uttar Pradesh', 'Chandigarh', 'Uttarakhand', 'Himachal Pradesh', 'Jammu & Kashmir', 'Ladakh', 'Rajasthan'],
  East: ['Bihar', 'Jharkhand', 'West Bengal', 'Odisha'],
  West: ['Gujarat', 'Maharashtra', 'Goa', 'Dadra and Nagar Haveli and Daman and Diu'],
  Central: ['Madhya Pradesh', 'Chhattisgarh'],
  South: ['Tamil Nadu', 'Karnataka', 'Kerala', 'Telangana', 'Andhra Pradesh', 'Puducherry', 'Lakshadweep', 'Andaman & Nicobar'],
  Northeast: ['Assam', 'Meghalaya', 'Mizoram', 'Manipur', 'Nagaland', 'Tripura', 'Sikkim', 'Arunachal Pradesh'],
};
const POLL_COLORS = ['#7dd3fc', '#a78bfa', '#f472b6', '#fb923c', '#facc15', '#34e0a1'];
const fmtT = (range: Range) => (t: unknown) => new Date(Number(t)).toLocaleString([], range === '24h' ? { hour: '2-digit' } : { day: 'numeric', month: 'short' });

export default function Analytics() {
  const nav = useNavigate();
  const { data: cities, loading } = useData(getCityReadings);
  const [loc, setLoc] = useState('all');
  const [range, setRange] = useState<Range>('7d');
  const [sortDesc, setSortDesc] = useState(true);
  const [q, setQ] = useState('');

  const focus = useMemo(() => (loc === 'all' ? { id: 'india', aqi: NATIONAL.aqi } : cities?.find((c) => c.id === loc)), [loc, cities]);
  const series = useMemo(() => {
    if (!focus) return [];
    return range === '24h' ? hourlySeries(focus.id, 24, focus.aqi)
      : range === '7d' ? hourlySeries(focus.id, 24 * 7, focus.aqi).filter((_, i) => i % 3 === 0)
      : dailySeries(focus.id, range === '30d' ? 30 : 365, focus.aqi);
  }, [focus, range]);

  if (loading || !cities) return <Page kicker="Scientific dashboard" title="Air Quality Analytics"><div className="grid gap-4 md:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-64" />)}</div></Page>;

  const pool = loc === 'all' ? cities : cities.filter((c) => c.id === loc);
  const avg = (k: keyof CityReading) => pool.reduce((s, c) => s + Number(c[k]), 0) / pool.length;
  const distribution = METRICS.filter((m) => m.id !== 'aqi').map((m, i) => ({ name: m.label, value: Math.round(avg(m.id) * m.scale), raw: Math.round(avg(m.id) * 10) / 10, unit: m.unit, color: POLL_COLORS[i] }));
  const regions = Object.entries(REGIONS).map(([r, states]) => {
    const cs = cities.filter((c) => states.includes(c.state));
    return { region: r, aqi: Math.round(cs.reduce((s, c) => s + c.aqi, 0) / cs.length) };
  });
  const ranking = cities.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (sortDesc ? b.aqi - a.aqi : a.aqi - b.aqi));
  const hotspotCities = [...cities].sort((a, b) => b.aqi - a.aqi).slice(0, 8);
  const hours = [0, 3, 6, 9, 12, 15, 18, 21];
  const status = [
    { name: 'Online', value: 962, color: '#34e0a1' }, { name: 'Delayed', value: 71, color: '#facc15' }, { name: 'Offline', value: 35, color: '#ff4d6d' },
  ];
  const trends = dailySeries('trend', 30, 1).map((d, i) => ({
    t: d.t, 'PM2.5': Math.round(avg('pm25') * (0.85 + hash01('p' + i) * 0.3)), PM10: Math.round(avg('pm10') * (0.85 + hash01('q' + i) * 0.3)), 'NO₂': Math.round(avg('no2') * (0.85 + hash01('r' + i) * 0.3)),
  }));

  return (
    <Page kicker="Scientific dashboard" title="Air Quality Analytics" actions={<>
      <SampleBadge />
      <Select label="Location" value={loc} onChange={setLoc} options={[{ value: 'all', label: 'All India' }, ...cities.map((c) => ({ value: c.id, label: c.name }))]} />
      <Segmented id="range" value={range} onChange={setRange} options={(['24h', '7d', '30d', '1y'] as Range[]).map((r) => ({ value: r, label: r }))} />
    </>}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { k: loc === 'all' ? 'National AQI' : 'Location AQI', v: focus?.aqi ?? '—', pill: focus?.aqi },
          { k: 'Sample points', v: pool.length, sub: 'city-level, not stations' },
          { k: 'Stations reporting', v: '962 / 1,068', sub: 'sample status' },
          { k: 'Dominant pollutant', v: 'PM2.5', sub: `avg ${Math.round(avg('pm25'))} µg/m³` },
        ].map((s) => (
          <Glass strong key={s.k} className="p-5">
            <div className="text-xs uppercase tracking-wider text-white/45">{s.k}</div>
            <div className="mt-2 flex items-center gap-3 text-3xl font-semibold">{s.v}{s.pill && <AqiPill v={s.pill} />}</div>
            {s.sub && <div className="mt-1 text-xs text-white/45">{s.sub}</div>}
          </Glass>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <ChartCard className="lg:col-span-2" big title="Historical AQI" sub={`${loc === 'all' ? 'All India' : focus && 'name' in focus ? focus.name : ''} · ${range} · illustrative`}>
          {() => (
            <ResponsiveContainer>
              <AreaChart data={series} margin={{ left: -18, right: 6, top: 6 }}>
                <defs><linearGradient id="hist" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ff8f9c" stopOpacity={0.45} /><stop offset="1" stopColor="#5fd4f5" stopOpacity={0.02} /></linearGradient></defs>
                <CartesianGrid {...grid} />
                <XAxis dataKey="t" tickFormatter={fmtT(range)} minTickGap={40} {...axis} />
                <YAxis {...axis} />
                <Tooltip content={<ChartTip fmt={fmtT(range)} />} />
                <Area type="monotone" dataKey="aqi" name="AQI" stroke="#ffc0c6" strokeWidth={2} fill="url(#hist)" animationDuration={700} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
        <ChartCard big title="Pollutant distribution" sub="Share of AQI-scaled load">
          {(x) => (
            <ResponsiveContainer>
              <PieChart>
                <Pie data={distribution} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="85%" paddingAngle={3} stroke="none">
                  {distribution.map((d) => <Cell key={d.name} fill={d.color} />)}
                </Pie>
                <Tooltip content={({ active, payload }) => active && payload?.[0] ? <ChartTip active label={payload[0].name} payload={[{ name: 'Average', value: `${(payload[0].payload as { raw: number }).raw} ${(payload[0].payload as { unit: string }).unit}`, color: (payload[0].payload as { color: string }).color }]} /> : null} />
                {x && <RLegend />}
              </PieChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <ChartCard title="Regional comparison" sub="Average sample AQI">
          {() => (
            <ResponsiveContainer>
              <BarChart data={regions} margin={{ left: -18, right: 6 }}>
                <CartesianGrid {...grid} /><XAxis dataKey="region" {...axis} /><YAxis {...axis} />
                <Tooltip cursor={{ fill: 'rgba(255,255,255,.05)' }} content={<ChartTip />} />
                <Bar dataKey="aqi" name="AQI" radius={[8, 8, 2, 2]} animationDuration={700}>{regions.map((r) => <Cell key={r.region} fill={aqiBand(r.aqi).color} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <Glass strong className="flex flex-col p-4 md:p-5 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-medium text-white/90">City ranking</h2>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-1.5 text-sm"><Search size={14} className="text-white/50" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" aria-label="Filter cities" className="w-28 bg-transparent outline-none" /></label>
              <button onClick={() => setSortDesc((v) => !v)} className="flex items-center gap-1 rounded-xl bg-white/5 px-3 py-1.5 text-sm hover:bg-white/10"><ArrowDownUp size={14} /> {sortDesc ? 'Worst first' : 'Best first'}</button>
            </div>
          </div>
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-night-900/90 text-left text-[11px] uppercase tracking-wider text-white/45 backdrop-blur">
                <tr><th className="py-2 pl-2">#</th><th>City</th><th>State</th><th>AQI</th><th className="hidden sm:table-cell">PM2.5</th><th className="hidden sm:table-cell">PM10</th><th className="hidden md:table-cell">Category</th></tr>
              </thead>
              <tbody>
                {ranking.map((c, i) => (
                  <tr key={c.id} onClick={() => nav(`/map?city=${c.id}`)} className="cursor-pointer border-t border-white/5 hover:bg-white/5">
                    <td className="py-2 pl-2 text-white/40">{i + 1}</td><td className="text-white">{c.name}</td><td className="text-white/55">{c.state}</td>
                    <td><span className="font-semibold" style={{ color: aqiBand(c.aqi).color }}>{c.aqi}</span></td>
                    <td className="hidden sm:table-cell text-white/70">{c.pm25}</td><td className="hidden sm:table-cell text-white/70">{c.pm10}</td>
                    <td className="hidden md:table-cell"><AqiPill v={c.aqi} className="text-[10px]!" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Glass>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Glass strong className="p-4 md:p-5 lg:col-span-2">
          <h2 className="text-[15px] font-medium text-white/90">Hotspot matrix</h2>
          <div className="mb-3 text-xs text-white/45">Worst sample cities by hour of day</div>
          <div className="overflow-x-auto">
            <div className="grid min-w-[520px] gap-1" style={{ gridTemplateColumns: `110px repeat(${hours.length}, 1fr)` }}>
              <div />{hours.map((h) => <div key={h} className="text-center text-[11px] text-white/45">{String(h).padStart(2, '0')}:00</div>)}
              {hotspotCities.map((c) => (
                <div key={c.id} className="contents">
                  <div className="truncate py-1 text-sm text-white/80">{c.name}</div>
                  {hours.map((h) => {
                    const v = Math.round(c.aqi * (1 + 0.22 * Math.cos(((h - 8) / 24) * 2 * Math.PI) + 0.12 * Math.cos(((h - 21) / 12) * 2 * Math.PI)));
                    return <div key={h} title={`${c.name} ${h}:00 — ${v}`} className="grid h-8 place-items-center rounded-lg text-[11px] font-medium text-white/90 transition hover:scale-105" style={{ background: `${aqiBand(v).color}${v > 300 ? 'ee' : 'aa'}` }}>{v}</div>;
                  })}
                </div>
              ))}
            </div>
          </div>
        </Glass>
        <ChartCard title="Monitoring-station status" sub="Sample network health">
          {() => (
            <div className="flex h-full items-center gap-4">
              <ResponsiveContainer width="55%"><PieChart><Pie data={status} dataKey="value" innerRadius="60%" outerRadius="90%" stroke="none">{status.map((s) => <Cell key={s.name} fill={s.color} />)}</Pie><Tooltip content={<ChartTip />} /></PieChart></ResponsiveContainer>
              <ul className="space-y-2 text-sm">{status.map((s) => <li key={s.name} className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.name} <b className="ml-auto pl-3">{s.value}</b></li>)}</ul>
            </div>
          )}
        </ChartCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <ChartCard title="Weather relationship" sub="AQI vs wind speed (bubble = humidity)">
          {() => (
            <ResponsiveContainer>
              <ScatterChart margin={{ left: -18, right: 6 }}>
                <CartesianGrid {...grid} vertical />
                <XAxis dataKey="windKmh" name="Wind" unit=" km/h" {...axis} /><YAxis dataKey="aqi" name="AQI" {...axis} /><ZAxis dataKey="humidity" range={[30, 220]} name="Humidity" />
                <Tooltip content={({ active, payload }) => active && payload?.[0] ? <ChartTip active label={(payload[0].payload as CityReading).name} payload={[{ name: 'AQI', value: (payload[0].payload as CityReading).aqi, color: '#ffc0c6' }, { name: 'Wind', value: `${(payload[0].payload as CityReading).windKmh} km/h`, color: '#9be7ff' }]} /> : null} />
                <Scatter data={cities} fill="#9be7ff" fillOpacity={0.7} />
              </ScatterChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
        <ChartCard className="lg:col-span-2" title="Pollutant trends" sub="30-day averages across selection · illustrative">
          {(x) => (
            <ResponsiveContainer>
              <LineChart data={trends} margin={{ left: -18, right: 6 }}>
                <CartesianGrid {...grid} /><XAxis dataKey="t" tickFormatter={fmtT('30d')} minTickGap={30} {...axis} /><YAxis {...axis} />
                <Tooltip content={<ChartTip fmt={fmtT('30d')} />} />
                <Line dataKey="PM2.5" stroke="#7dd3fc" dot={false} strokeWidth={2} /><Line dataKey="PM10" stroke="#a78bfa" dot={false} strokeWidth={2} /><Line dataKey="NO₂" stroke="#f472b6" dot={false} strokeWidth={2} />
                <RLegend wrapperStyle={{ fontSize: x ? 13 : 11 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>
      <p className={cx('mt-6 text-center text-xs text-white/40')}>All readings on this page are illustrative samples for interface demonstration. Connect real feeds in <code>src/services/index.ts</code>.</p>
    </Page>
  );
}
