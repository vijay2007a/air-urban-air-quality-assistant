import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { motion } from 'motion/react';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend as RLegend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Award, CheckCircle2, Info } from 'lucide-react';
import { Page, ChartCard, axis, grid, Select } from '../components/Page';
import { AqiPill, ChartTip, Glass, Segmented, SampleBadge, Toggle, cx } from '../components/Glass';
import { CITIES } from '../data/places';
import { HORIZONS, MODELS, forecastSeries, type ModelId } from '../data/sample';

const fmtH = (t: unknown) => new Date(Number(t)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function Forecast() {
  const [params] = useSearchParams();
  const [city, setCity] = useState(() => (CITIES.some((c) => c.id === params.get('city')) ? params.get('city')! : 'chennai'));
  const [horizon, setHorizon] = useState<(typeof HORIZONS)[number]>(24);
  const best = useMemo(() => [...MODELS].sort((a, b) => a.rmse - b.rmse)[0], []);
  const [model, setModel] = useState<ModelId>(best.id);
  const [compare, setCompare] = useState(false);

  const data = useMemo(() => {
    const main = forecastSeries(city, horizon, model);
    const others = Object.fromEntries(MODELS.map((m) => [m.id, forecastSeries(city, horizon, m.id)]));
    return main.map((p, i) => ({ ...p, ...Object.fromEntries(MODELS.map((m) => [m.name, others[m.id][i].v])) }));
  }, [city, horizon, model]);
  const selected = MODELS.find((m) => m.id === model)!;
  const maxRmse = Math.max(...MODELS.map((m) => m.rmse));
  const weights = MODELS.filter((m) => m.id !== 'ens').map((m) => ({ ...m, w: 1 / m.rmse ** 2 }));
  const wSum = weights.reduce((s, m) => s + m.w, 0);
  const cityName = CITIES.find((c) => c.id === city)!.name;

  return (
    <Page kicker="AI forecasting" title="Pollution Forecast" actions={<>
      <SampleBadge text="Demonstration results · models not connected" />
      <Select label="Location" value={city} onChange={setCity} options={CITIES.map((c) => ({ value: c.id, label: c.name }))} />
      <Segmented id="horizon" value={horizon} onChange={setHorizon} options={HORIZONS.map((h) => ({ value: h, label: `${h}h` }))} />
    </>}>
      {/* model cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {MODELS.map((m) => {
          const isBest = m.id === best.id, active = m.id === model;
          return (
            <button key={m.id} onClick={() => setModel(m.id)} aria-pressed={active}
              className={cx('glass glass-hover p-4 text-left', active && 'ring-1 ring-ice-300/60')}>
              <div className="flex items-center justify-between">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: m.color, boxShadow: `0 0 12px ${m.color}` }} />
                {isBest && <span className="chip text-[10px]! text-emerald-200"><Award size={11} /> Best RMSE</span>}
              </div>
              <div className="mt-3 font-medium text-white">{m.name}</div>
              <div className="text-xs text-white/45">{m.kind}</div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div><div className="text-white/45">MAE</div><div className="text-base font-semibold">{m.mae}</div></div>
                <div><div className="text-white/45">RMSE</div><div className="text-base font-semibold">{m.rmse}</div></div>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10" title="Relative performance (lower RMSE = longer)">
                <motion.div className="h-full rounded-full" style={{ background: m.color }} initial={{ width: 0 }} animate={{ width: `${(1 - m.rmse / maxRmse + 0.25) * 100}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <ChartCard className="lg:col-span-2" big title={`${cityName} · next ${horizon} hours`} sub={`${selected.name} with confidence interval · demonstration`}
          right={<div className="w-40"><Toggle on={compare} onChange={setCompare} label="Compare all" /></div>}>
          {(x) => (
            <ResponsiveContainer>
              <ComposedChart data={data} margin={{ left: -18, right: 6, top: 6 }}>
                <defs><linearGradient id="band" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={selected.color} stopOpacity={0.35} /><stop offset="1" stopColor={selected.color} stopOpacity={0.08} /></linearGradient></defs>
                <CartesianGrid {...grid} /><XAxis dataKey="t" tickFormatter={fmtH} minTickGap={36} {...axis} /><YAxis {...axis} />
                <Tooltip content={<ChartTip fmt={fmtH} />} />
                <Area dataKey="band" name="Confidence band" stroke="none" fill="url(#band)" animationDuration={600} />
                {compare && MODELS.filter((m) => m.id !== model).map((m) => <Line key={m.id} dataKey={m.name} stroke={m.color} strokeOpacity={0.5} dot={false} strokeWidth={1.2} />)}
                <Line dataKey="v" name={selected.name} stroke={selected.color} strokeWidth={2.6} dot={horizon <= 12} animationDuration={600} />
                {(x || compare) && <RLegend wrapperStyle={{ fontSize: 11 }} />}
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <Glass strong className="p-5">
          <h2 className="text-[15px] font-medium">Forecast by horizon</h2>
          <div className="mb-3 text-xs text-white/45">{selected.name} · AQI with 90% band (demo)</div>
          <ul className="space-y-2">
            {HORIZONS.filter((h) => h <= horizon).map((h) => {
              const p = forecastSeries(city, h, model)[h];
              return (
                <li key={h} className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2">
                  <span className="w-10 text-sm text-white/55">+{h}h</span>
                  <span className="text-lg font-semibold">{p.v}</span>
                  <span className="text-xs text-white/45">{p.band[0]}–{p.band[1]}</span>
                  <AqiPill v={p.v} className="text-[10px]!" />
                </li>
              );
            })}
          </ul>
        </Glass>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <ChartCard title="Model comparison" sub="Backtest error (lower is better)">
          {() => (
            <ResponsiveContainer>
              <BarChart data={MODELS.map((m) => ({ name: m.name.replace(' Forecast', ''), MAE: m.mae, RMSE: m.rmse }))} margin={{ left: -18, right: 6 }}>
                <CartesianGrid {...grid} /><XAxis dataKey="name" {...axis} interval={0} tick={{ ...axis.tick, fontSize: 10 }} /><YAxis {...axis} />
                <Tooltip cursor={{ fill: 'rgba(255,255,255,.05)' }} content={<ChartTip />} />
                <Bar dataKey="MAE" fill="#7dd3fc" radius={[6, 6, 2, 2]} /><Bar dataKey="RMSE" fill="#a78bfa" radius={[6, 6, 2, 2]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <Glass strong className="p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-[15px] font-medium"><Info size={16} /> How the best model is selected</h2>
          <ol className="mt-4 grid gap-3 md:grid-cols-4">
            {[
              ['Backtest', 'Each model forecasts held-out past windows for every horizon.'],
              ['Score', 'MAE and RMSE are computed per horizon and location.'],
              ['Select', `Lowest RMSE wins: ${best.name} (${best.rmse}).`],
              ['Blend', 'The ensemble weights models by 1 / RMSE² and is re-scored.'],
            ].map(([t, d], i) => (
              <li key={t} className="rounded-2xl bg-white/[0.04] p-3">
                <div className="flex items-center gap-2 text-sm font-medium"><span className="grid h-6 w-6 place-items-center rounded-full bg-ice-400/20 text-xs text-ice-200">{i + 1}</span>{t}</div>
                <p className="mt-1.5 text-xs leading-relaxed text-white/55">{d}</p>
              </li>
            ))}
          </ol>
          <div className="mt-4 text-xs uppercase tracking-wider text-white/45">Ensemble weights</div>
          <div className="mt-2 flex h-3 overflow-hidden rounded-full">
            {weights.map((m) => <div key={m.id} title={`${m.name}: ${((m.w / wSum) * 100).toFixed(0)}%`} style={{ width: `${(m.w / wSum) * 100}%`, background: m.color }} />)}
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-white/60">
            {weights.map((m) => <span key={m.id} className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ background: m.color }} />{m.name} {((m.w / wSum) * 100).toFixed(0)}%</span>)}
          </div>
          <p className="mt-4 flex items-start gap-2 text-xs text-white/45"><CheckCircle2 size={14} className="mt-0.5 shrink-0" /> Metrics, forecasts and bands are demonstration values. Plug real model outputs into <code>getForecast()</code> in src/services.</p>
        </Glass>
      </div>
    </Page>
  );
}
