import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { motion } from 'motion/react';
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import { ArrowUp, ClipboardList, MapPin, Sparkles } from 'lucide-react';
import { AqiPill, ChartTip } from './Glass';
import { useApp } from '../state/app';
import { CITIES, NEIGHBORHOODS } from '../data/places';
import { CITY_READINGS, cityReading, forecastSeries } from '../data/sample';
import { aqiBand } from '../lib/aqi';
import { compass, haversine } from '../lib/geo';

type Card = { type: 'location'; cityId: string } | { type: 'forecast'; cityId: string };
type Msg = { id: number; role: 'user' | 'assistant'; text: string; cards?: Card[]; action?: { label: string; to: string }; sources?: string[]; confidence?: 'Low' | 'Medium'; done?: boolean };

export const SUGGESTIONS = [
  'Why is pollution high in Chennai today?', 'Which nearby area has cleaner air?', 'Is it safe to go jogging this evening?',
  'What factories are near this location?', 'Will pollution increase tomorrow?', 'Is traffic affecting air quality here?',
  'Why is this zone marked red?', 'Which pollutants are increasing?',
];

/** Canned, clearly-labelled demo answers composed from the sample dataset. Swap for a real model endpoint later. */
function answer(q: string, ctx: string | null): Omit<Msg, 'id' | 'role'> {
  const text = `${q} ${ctx ?? ''}`.toLowerCase();
  const hood = NEIGHBORHOODS.find((n) => text.includes(n.name.toLowerCase()));
  const city = cityReading(hood?.city ?? CITIES.find((c) => text.includes(c.name.toLowerCase()))?.id ?? 'chennai')!;
  const place = hood?.name ?? city.name;
  const band = aqiBand(city.aqi).label;
  const f = forecastSeries(city.id, 24, 'ens');
  const evening = f.find((p) => new Date(p.t).getHours() === 19) ?? f[8];
  const base = { sources: ['Sample city readings', 'OpenStreetMap context'], confidence: 'Low' as const, cards: [{ type: 'location', cityId: city.id }] as Card[], action: { label: `Show ${place} on map`, to: hood ? `/map?neighborhood=${hood.id}` : `/map?city=${city.id}` } };

  if (/jog|run|exercise|walk|outdoor|safe/.test(text)) return { ...base, cards: [...base.cards, { type: 'forecast', cityId: city.id }],
    text: `Around 7 PM the demo forecast for ${place} is AQI ${evening.v} (${aqiBand(evening.v).label}), with a band of ${evening.band[0]}–${evening.band[1]}. ${evening.v > 150 ? 'I would move a jog indoors or to early morning, especially for sensitive groups.' : evening.v > 100 ? 'Light jogging is reasonable for most people; sensitive groups should shorten it.' : 'Conditions look acceptable for a jog.'} Evening traffic usually pushes NO₂ and PM2.5 up, so routes away from arterial roads help.` };
  if (/cleaner|cleanest|better air|nearby area/.test(text)) {
    const near = CITY_READINGS.filter((c) => c.id !== city.id).map((c) => ({ c, km: haversine(c.at, city.at) })).sort((a, b) => a.km - b.km).slice(0, 4).sort((a, b) => a.c.aqi - b.c.aqi)[0];
    return { ...base, cards: [{ type: 'location', cityId: near.c.id }], action: { label: `Show ${near.c.name} on map`, to: `/map?city=${near.c.id}` },
      text: `Among nearby sample points, ${near.c.name} (${near.km.toFixed(0)} km away) reads AQI ${near.c.aqi} versus ${city.aqi} in ${place}. Coastal and greener areas with steady sea breeze tend to stay cleaner, but neighbourhood-level differences can't be confirmed without local sensors.` };
  }
  if (/factor|industr|plant|emission/.test(text)) return { ...base, sources: ['OSM industrial land use', 'WRI Global Power Plant Database'], action: { label: 'Open pollution sources', to: '/sources' },
    text: `Mapped industrial land and power plants near ${place} are shown on the Sources page — for Chennai that includes the Manali–Ennore industrial and thermal-power cluster to the north. Being near a facility is not proof it affects air here; that requires reported emissions and dispersion modelling, which aren't connected yet.` };
  if (/tomorrow|increase|forecast|predict|will/.test(text)) {
    const last = f[f.length - 1];
    return { ...base, cards: [{ type: 'forecast', cityId: city.id }], action: { label: 'Open forecast', to: `/forecast?city=${city.id}` },
      text: `The ensemble demo forecast for ${place} goes from ${f[0].v} now to about ${last.v} in 24 hours (band ${last.band[0]}–${last.band[1]}). ${last.v > f[0].v ? 'That is a rise, mostly from the overnight low-wind period.' : 'That is roughly stable or improving.'} Treat it as directional only — these are not real model outputs.` };
  }
  if (/traffic|vehicle|road|congestion/.test(text)) return { ...base, sources: ['OSM road network', 'Demo congestion proxy'],
    text: `Traffic is a plausible contributor in ${place}: NO₂ is ${city.no2} µg/m³ in the sample and the daily profile peaks with rush hours. The map's congestion layer is a road-class proxy, not live traffic, and vehicle counts aren't connected — so this is a likely factor, not a measured attribution.` };
  if (/red|zone|marked/.test(text)) return { ...base,
    text: `Zones turn red when the sample value crosses ~200 on the colour scale (Unhealthy or worse). ${city.name} is at ${city.aqi} (${band}). Alert zones are drawn around cities with active sample alerts; they are illustrative, not regulatory boundaries.` };
  if (/pollutant|increasing|rising|which/.test(text)) return { ...base,
    text: `In ${place}'s sample reading PM2.5 is ${city.pm25} µg/m³, PM10 ${city.pm10}, NO₂ ${city.no2} and O₃ ${city.o3}. Over the last 24 sample hours particulate matter shows the clearest evening rise; ozone typically peaks mid-afternoon instead.` };
  return { ...base,
    text: `${place} reads AQI ${city.aqi} (${band}) in the sample data. Main likely drivers: ${city.pm25 > 60 ? 'fine particulates' : 'moderate particulates'}, traffic NO₂ (${city.no2} µg/m³) and wind from the ${compass(city.windDir)} at ${city.windKmh} km/h ${city.windKmh < 8 ? '— light winds let pollutants accumulate' : 'helping disperse emissions'}.` };
}

function useStream(msgs: Msg[], setMsgs: (f: (m: Msg[]) => Msg[]) => void) {
  const [shown, setShown] = useState<Record<number, number>>({});
  const { settings } = useApp();
  useEffect(() => {
    const m = msgs.find((x) => x.role === 'assistant' && !x.done);
    if (!m) return;
    if (settings.reducedMotion) { setShown((s) => ({ ...s, [m.id]: m.text.length })); setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, done: true } : x))); return; }
    const t = setInterval(() => {
      setShown((s) => {
        const n = Math.min((s[m.id] ?? 0) + 4, m.text.length);
        if (n >= m.text.length) { clearInterval(t); setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, done: true } : x))); }
        return { ...s, [m.id]: n };
      });
    }, 18);
    return () => clearInterval(t);
  }, [msgs, setMsgs, settings.reducedMotion]);
  return shown;
}

function ForecastCard({ cityId }: { cityId: string }) {
  const data = useMemo(() => forecastSeries(cityId, 24, 'ens'), [cityId]);
  return (
    <div className="mt-2 rounded-2xl bg-white/[0.05] p-3">
      <div className="mb-1 text-[11px] uppercase tracking-wider text-white/45">Next 24 h · ensemble demo</div>
      <div className="h-20"><ResponsiveContainer><LineChart data={data}><YAxis hide domain={['dataMin - 10', 'dataMax + 10']} /><Tooltip content={<ChartTip fmt={(t) => new Date(Number(t)).toLocaleTimeString([], { hour: '2-digit' })} />} /><Line dataKey="v" name="AQI" stroke="#9be7ff" dot={false} strokeWidth={2} /></LineChart></ResponsiveContainer></div>
    </div>
  );
}

function LocationCard({ cityId }: { cityId: string }) {
  const c = cityReading(cityId)!;
  return (
    <div className="mt-2 flex items-center justify-between gap-3 rounded-2xl bg-white/[0.05] p-3">
      <div><div className="flex items-center gap-1.5 text-sm font-medium"><MapPin size={13} />{c.name}</div><div className="text-[11px] text-white/45">PM2.5 {c.pm25} · wind {compass(c.windDir)} {c.windKmh} km/h</div></div>
      <div className="flex items-center gap-2"><span className="text-xl font-semibold">{c.aqi}</span><AqiPill v={c.aqi} className="text-[10px]!" /></div>
    </div>
  );
}

export function Chat({ full, onNavigate }: { full?: boolean; onNavigate?: () => void }) {
  const { assistantContext, askAssistant } = useApp();
  const nav = useNavigate();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const shown = useStream(msgs, setMsgs);
  const end = useRef<HTMLDivElement>(null);
  const busy = msgs.some((m) => m.role === 'assistant' && !m.done);

  const send = (q: string) => {
    if (!q.trim() || busy) return;
    const id = Date.now();
    setMsgs((m) => [...m, { id, role: 'user', text: q.trim() }, { id: id + 1, role: 'assistant', ...answer(q, assistantContext) }]);
    setInput('');
  };
  useEffect(() => {
    if (assistantContext) { send(`What's the air like at ${assistantContext}?`); askAssistant(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assistantContext]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, shown]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-1 pb-2" aria-live="polite">
        {msgs.length === 0 && (
          <div className="px-2 pt-2">
            <Link to="/plan" onClick={onNavigate} className="glass glass-hover mb-3 flex items-center justify-between gap-2 rounded-2xl! px-3 py-2.5 text-sm">
              <span className="flex items-center gap-2"><ClipboardList size={15} /> Plan my family's clean-air day</span><span className="text-[11px] text-white/50">Live forecast →</span>
            </Link>
            <div className="text-sm text-white/70">Ask about air quality anywhere in India. Answers here are <b>demonstration content</b> built from sample data.</div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {SUGGESTIONS.slice(0, full ? 8 : 5).map((s) => <button key={s} onClick={() => send(s)} className="chip hover:bg-white/15">{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m) => m.role === 'user' ? (
          <div key={m.id} className="flex justify-end"><div className="glass-lens max-w-[85%] rounded-3xl! rounded-br-lg! px-4 py-2 text-sm">{m.text}</div></div>
        ) : (
          <div key={m.id} className="flex gap-2">
            <div className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ice-400/20 text-ice-200"><Sparkles size={14} /></div>
            <div className="min-w-0 max-w-[92%] rounded-3xl rounded-tl-lg bg-white/[0.06] px-4 py-3 text-sm leading-relaxed" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.08)' }}>
              <div className="mb-1 flex flex-wrap items-center gap-1.5"><span className="chip text-[10px]!">Demo response</span>{m.confidence && <span className="chip text-[10px]! text-amber-100">Confidence: {m.confidence}</span>}</div>
              <p className="text-white/90">{m.text.slice(0, shown[m.id] ?? 0)}{!m.done && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-ice-300 align-middle" />}</p>
              {m.done && (
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                  {m.cards?.map((c, i) => c.type === 'location' ? <LocationCard key={i} cityId={c.cityId} /> : <ForecastCard key={i} cityId={c.cityId} />)}
                  {m.action && <button onClick={() => { nav(m.action!.to); onNavigate?.(); }} className="glass glass-hover mt-2 flex items-center gap-2 rounded-2xl! px-3 py-2 text-xs"><MapPin size={13} /> {m.action.label}</button>}
                  {m.sources && <div className="mt-2 flex flex-wrap gap-1 text-[10px] text-white/45">Sources: {m.sources.map((s) => <span key={s} className="rounded-full bg-white/5 px-2 py-0.5">{s}</span>)}</div>}
                </motion.div>
              )}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="mt-2 flex items-center gap-2 rounded-3xl bg-white/[0.06] p-1.5 pl-4" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.1)' }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about a city, area or building…" aria-label="Message the assistant" className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/35" />
        <button type="submit" disabled={!input.trim() || busy} aria-label="Send" className="droplet grid h-9 w-9 shrink-0 place-items-center disabled:opacity-40"><ArrowUp size={17} /></button>
      </form>
    </div>
  );
}
