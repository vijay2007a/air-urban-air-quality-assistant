import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { ClipboardList, Database, FlaskConical, Footprints, HeartPulse, House, Leaf, LoaderCircle, Minus, Plus, RotateCcw, Route, Scale, School, ShieldCheck, Sparkles, TriangleAlert, Wind } from 'lucide-react';
import { Page } from '../components/Page';
import { Glass, Segmented, Toggle, cx } from '../components/Glass';
import { CITIES } from '../data/places';
import { useApp } from '../state/app';
import type { Evidence, Fuel, Mode, Plan, PlanInput, PlanResponse } from '../../api/plan.js';

type Form = {
  cityId: string; adults: number; children: number; elderly: number; sensitive: boolean;
  commuteOn: boolean; mode: Mode; km: number; leave: string; back: string; flexMin: 0 | 15 | 30 | 60;
  schoolOn: boolean; schoolMode: Mode; schoolTime: string;
  exerciseOn: boolean; exerciseTime: string;
  fuel: Fuel; exhaust: boolean; purifier: boolean; incense: boolean; smoking: boolean;
  budget: PlanInput['budget'];
};
const BLANK: Form = {
  cityId: '', adults: 2, children: 0, elderly: 0, sensitive: false,
  commuteOn: true, mode: 'bus', km: 8, leave: '09:00', back: '18:30', flexMin: 0,
  schoolOn: false, schoolMode: 'walk', schoolTime: '07:45', exerciseOn: false, exerciseTime: '06:30',
  fuel: 'lpg', exhaust: false, purifier: false, incense: false, smoking: false, budget: 'low',
};
/** One-click demo household. Always sent with demo: true, so the result is labelled "Demo input". */
const EXAMPLE: Form = {
  cityId: 'chennai', adults: 2, children: 1, elderly: 1, sensitive: true,
  commuteOn: true, mode: 'twowheeler', km: 12, leave: '08:30', back: '19:00', flexMin: 30,
  schoolOn: true, schoolMode: 'auto', schoolTime: '07:30', exerciseOn: true, exerciseTime: '18:00',
  fuel: 'lpg', exhaust: false, purifier: false, incense: true, smoking: false, budget: 'low',
};

const MODES: { value: Mode; label: string }[] = [
  { value: 'walk', label: 'Walk' }, { value: 'cycle', label: 'Cycle' }, { value: 'bus', label: 'Bus' }, { value: 'metro', label: 'Metro / train' },
  { value: 'auto', label: 'Auto-rickshaw' }, { value: 'twowheeler', label: 'Two-wheeler' }, { value: 'car', label: 'Car' },
];
const FUELS: { value: Fuel; label: string }[] = [
  { value: 'lpg', label: 'LPG cylinder' }, { value: 'png', label: 'Piped gas (PNG)' }, { value: 'electric', label: 'Induction / electric' },
  { value: 'biomass', label: 'Wood, dung or crop waste' }, { value: 'kerosene', label: 'Kerosene' },
];
const CITY_OPTIONS = [...CITIES].sort((a, b) => a.name.localeCompare(b.name));
const field = 'h-10 w-full rounded-xl bg-white/[0.06] px-3 text-sm text-white outline-none ring-1 ring-white/10 transition [color-scheme:dark] focus:ring-2 focus:ring-ice-300/70 [&>option]:bg-night-900';

function toInput(f: Form, demo: boolean): PlanInput {
  const c = CITIES.find((x) => x.id === f.cityId)!;
  return {
    city: { name: c.name, lat: c.at[1], lon: c.at[0] },
    household: { adults: f.adults, children: f.children, elderly: f.elderly, sensitive: f.sensitive },
    commute: f.commuteOn ? { mode: f.mode, km: f.km, leave: f.leave, back: f.back, flexMin: f.flexMin } : null,
    school: f.schoolOn ? { mode: f.schoolMode, time: f.schoolTime } : null,
    exercise: f.exerciseOn ? { time: f.exerciseTime } : null,
    home: { fuel: f.fuel, exhaust: f.exhaust, purifier: f.purifier, incense: f.incense, smoking: f.smoking },
    budget: f.budget, demo,
  };
}

const IST: Intl.DateTimeFormatOptions = { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false };
const fmtIST = (iso: string) => `${new Date(iso).toLocaleString('en-IN', IST)} IST`;
/** "2026-11-28T21:30" (already IST, from Open-Meteo) → "28 Nov, 21:30 IST". */
const fmtLocal = (s: string) => `${new Date(`${s.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${s.slice(11, 16)} IST`;
const ugm = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v)} µg/m³`);

type State = { s: 'idle' } | { s: 'loading'; city: string } | { s: 'error'; msg: string } | { s: 'done'; data: PlanResponse };

export default function PlanPage() {
  const { settings } = useApp();
  const [form, setForm] = useState<Form>(BLANK);
  const [fromExample, setFromExample] = useState(false);
  const [state, setState] = useState<State>({ s: 'idle' });
  const results = useRef<HTMLDivElement>(null);
  const reqId = useRef(0);
  const set = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));

  async function run(f: Form, demo: boolean) {
    const id = ++reqId.current, input = toInput(f, demo);
    setState({ s: 'loading', city: input.city.name });
    requestAnimationFrame(() => results.current?.scrollIntoView({ behavior: settings.reducedMotion ? 'auto' : 'smooth', block: 'start' }));
    try {
      const r = await fetch('/api/plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(60_000) });
      const body = await r.json().catch(() => null);
      if (!r.ok || !body?.plan) throw new Error(body?.error ?? `The planner is unavailable right now (HTTP ${r.status}).`);
      if (id === reqId.current) setState({ s: 'done', data: body });
    } catch (e) {
      const msg = !(e instanceof Error) ? 'Something went wrong.' : e.name === 'TimeoutError' ? 'The planner took too long to answer.' : e.name === 'TypeError' ? 'Could not reach the planner. Check your connection and try again.' : e.message;
      if (id === reqId.current) setState({ s: 'error', msg });
    }
  }
  const loadExample = () => { setForm(EXAMPLE); setFromExample(true); void run(EXAMPLE, true); };
  const reset = () => { reqId.current++; setForm(BLANK); setFromExample(false); setState({ s: 'idle' }); };
  const submit = (e: FormEvent) => { e.preventDefault(); void run(form, fromExample); };
  const busy = state.s === 'loading';

  return (
    <Page kicker="Family clean-air planner" title="Plan a cleaner-air day" actions={
      <>
        <span className="chip"><ShieldCheck size={13} /> Built on the server · nothing stored</span>
        <button type="button" onClick={reset} className="glass glass-hover flex items-center gap-2 rounded-2xl! px-4 py-2 text-sm"><RotateCcw size={15} /> Start over</button>
      </>
    }>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <form onSubmit={submit} className="glass glass-strong space-y-5 p-4 md:p-6" aria-label="Your household and routine">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/[0.04] p-3" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.07)' }}>
            <div className="min-w-0 flex-1 text-sm"><div className="font-medium">Just looking?</div><div className="text-xs text-white/50">Load a sample Chennai family. The result is labelled as demo input.</div></div>
            <button type="button" onClick={loadExample} disabled={busy} className="glass glass-hover flex shrink-0 items-center gap-2 rounded-2xl! px-4 py-2.5 text-sm font-medium disabled:opacity-50"><FlaskConical size={15} /> Try the Chennai example</button>
          </div>

          <Step n={1} title="Where do you live?">
            <Field label="City">
              <select required value={form.cityId} onChange={(e) => set({ cityId: e.target.value })} className={field}>
                <option value="" disabled>Choose a city</option>
                {CITY_OPTIONS.map((c) => <option key={c.id} value={c.id}>{c.name}, {c.state}</option>)}
              </select>
            </Field>
            <p className="text-[11px] text-white/40">City level only. We never ask for your address or location.</p>
          </Step>

          <Step n={2} title="Who is at home?">
            <div className="divide-y divide-white/[0.05] rounded-2xl bg-white/[0.03]">
              <Stepper label="Adults" value={form.adults} onChange={(v) => set({ adults: v })} />
              <Stepper label="Children" value={form.children} onChange={(v) => set({ children: v })} />
              <Stepper label="Older adults (60+)" value={form.elderly} onChange={(v) => set({ elderly: v })} />
            </div>
            <Toggle on={form.sensitive} onChange={(v) => set({ sensitive: v })} label="Health-sensitive member" hint="Asthma, heart or lung condition, pregnancy" />
          </Step>

          <Step n={3} title="Your daily routine">
            <Toggle on={form.commuteOn} onChange={(v) => set({ commuteOn: v })} label="Daily commute" hint="Work or college trip" />
            {form.commuteOn && (
              <div className="grid grid-cols-2 gap-3 px-2">
                <Field label="Travel by"><select value={form.mode} onChange={(e) => set({ mode: e.target.value as Mode })} className={field}>{MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></Field>
                <Field label="Km each way"><input type="number" inputMode="decimal" min={0.5} max={150} step={0.5} required value={form.km} onChange={(e) => set({ km: Number(e.target.value) })} className={field} /></Field>
                <Field label="Leave home"><input type="time" required value={form.leave} onChange={(e) => set({ leave: e.target.value })} className={field} /></Field>
                <Field label="Head back"><input type="time" required value={form.back} onChange={(e) => set({ back: e.target.value })} className={field} /></Field>
                <div className="col-span-2">
                  <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/45">Can shift departure by</span>
                  <Segmented id="flex" size="sm" value={form.flexMin} onChange={(v) => set({ flexMin: v })} options={[{ value: 0, label: 'Fixed' }, { value: 15, label: '15 min' }, { value: 30, label: '30 min' }, { value: 60, label: '1 hour' }]} />
                </div>
              </div>
            )}
            <Toggle on={form.schoolOn} onChange={(v) => set({ schoolOn: v })} label="School drop-off" />
            {form.schoolOn && (
              <div className="grid grid-cols-2 gap-3 px-2">
                <Field label="Travel by"><select value={form.schoolMode} onChange={(e) => set({ schoolMode: e.target.value as Mode })} className={field}>{MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></Field>
                <Field label="Leave at"><input type="time" required value={form.schoolTime} onChange={(e) => set({ schoolTime: e.target.value })} className={field} /></Field>
              </div>
            )}
            <Toggle on={form.exerciseOn} onChange={(v) => set({ exerciseOn: v })} label="Outdoor walk or exercise" />
            {form.exerciseOn && (
              <div className="grid grid-cols-2 gap-3 px-2">
                <Field label="Usually at"><input type="time" required value={form.exerciseTime} onChange={(e) => set({ exerciseTime: e.target.value })} className={field} /></Field>
              </div>
            )}
          </Step>

          <Step n={4} title="Home and budget">
            <Field label="Cooking fuel" className="px-2"><select value={form.fuel} onChange={(e) => set({ fuel: e.target.value as Fuel })} className={field}>{FUELS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></Field>
            <div>
              <Toggle on={form.exhaust} onChange={(v) => set({ exhaust: v })} label="Kitchen chimney or exhaust fan" />
              <Toggle on={form.purifier} onChange={(v) => set({ purifier: v })} label="Air purifier at home" />
              <Toggle on={form.incense} onChange={(v) => set({ incense: v })} label="Incense or mosquito coils indoors" />
              <Toggle on={form.smoking} onChange={(v) => set({ smoking: v })} label="Someone smokes indoors" />
            </div>
            <div className="px-2">
              <span className="mb-1 block text-[11px] uppercase tracking-wider text-white/45">Spending on air quality</span>
              <Segmented id="budget" size="sm" value={form.budget} onChange={(v) => set({ budget: v })} options={[{ value: 'none', label: 'No-cost only' }, { value: 'low', label: 'Small spend' }, { value: 'flexible', label: 'Open to buying' }]} />
            </div>
          </Step>

          <button type="submit" disabled={busy} className="droplet flex h-14 w-full items-center justify-center gap-2 text-base font-medium text-white disabled:opacity-60">
            {busy ? <><LoaderCircle size={18} className="animate-spin" /> Building your plan…</> : <><Sparkles size={18} /> Get my plan</>}
          </button>
          <p className="text-center text-[11px] text-white/40">Your answers are used once to build the plan, then discarded. Not medical advice.</p>
        </form>

        <div ref={results} className="min-w-0 scroll-mt-24 space-y-4" aria-busy={busy}>
          <p className="sr-only" role="status">{state.s === 'loading' ? 'Building your plan' : state.s === 'done' ? 'Your plan is ready' : state.s === 'error' ? 'The plan could not be built' : ''}</p>
          {state.s === 'idle' && <Empty onExample={loadExample} />}
          {state.s === 'loading' && <Loading city={state.city} />}
          {state.s === 'error' && <ErrorBox msg={state.msg} onRetry={() => void run(form, fromExample)} />}
          {state.s === 'done' && <Result data={state.data} />}
        </div>
      </div>
    </Page>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`step-${n}`} className="space-y-3 border-t border-white/[0.07] pt-4">
      <h2 id={`step-${n}`} className="flex items-center gap-2 text-[15px] font-medium text-white/90">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-ice-400/20 text-xs text-ice-200">{n}</span>{title}
      </h2>
      {children}
    </section>
  );
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <label className={cx('block', className)}><span className="mb-1 block text-[11px] uppercase tracking-wider text-white/45">{label}</span>{children}</label>;
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const btn = 'grid h-9 w-9 place-items-center rounded-full bg-white/[0.06] transition hover:bg-white/12 disabled:opacity-30';
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-1.5">
      <span className="text-sm text-white/90">{label}</span>
      <div className="flex items-center gap-1" role="group" aria-label={label}>
        <button type="button" className={btn} onClick={() => onChange(Math.max(0, value - 1))} disabled={value <= 0} aria-label={`Remove one: ${label}`}><Minus size={15} /></button>
        <output className="w-7 text-center text-sm font-medium tabular-nums" aria-live="polite">{value}</output>
        <button type="button" className={btn} onClick={() => onChange(Math.min(12, value + 1))} disabled={value >= 12} aria-label={`Add one: ${label}`}><Plus size={15} /></button>
      </div>
    </div>
  );
}

function Empty({ onExample }: { onExample: () => void }) {
  return (
    <Glass strong className="p-5 md:p-6">
      <div className="grid h-11 w-11 place-items-center rounded-full bg-ice-400/15 text-ice-200"><ClipboardList size={20} /></div>
      <h2 className="mt-3 text-lg font-medium">Your plan will appear here</h2>
      <ul className="mt-2 space-y-1.5 text-sm text-white/65">
        <li>• A low-emission routine built around your family's day</li>
        <li>• Practical indoor-air steps that fit your budget</li>
        <li>• Tradeoffs in plain words, with the public data behind them</li>
      </ul>
      <button type="button" onClick={onExample} className="glass glass-hover mt-4 flex items-center gap-2 rounded-2xl! px-4 py-2.5 text-sm"><FlaskConical size={15} /> Try the Chennai example</button>
      <p className="mt-3 text-xs text-white/45">Evidence comes from a public model forecast fetched when you ask. Nothing you enter is stored.</p>
    </Glass>
  );
}

function Loading({ city }: { city: string }) {
  return (
    <Glass strong className="p-5">
      <div className="flex items-center gap-2 text-sm text-white/80"><LoaderCircle size={16} className="shrink-0 animate-spin" /> Fetching the public forecast for {city} and building your plan…</div>
      <div className="mt-4 space-y-3" aria-hidden><div className="skeleton h-6 w-3/4" /><div className="skeleton h-24" /><div className="skeleton h-40" /></div>
    </Glass>
  );
}

function ErrorBox({ msg, onRetry }: { msg: string; onRetry: () => void }) {
  return (
    <Glass strong className="p-5" role="alert">
      <div className="flex items-start gap-3">
        <TriangleAlert size={18} className="mt-0.5 shrink-0 text-amber-300" />
        <div>
          <h2 className="font-medium">Couldn't build the plan</h2>
          <p className="mt-1 text-sm text-white/70">{msg}</p>
          <p className="mt-1 text-xs text-white/45">Your answers are still in the form.</p>
          <button type="button" onClick={onRetry} className="glass glass-hover mt-3 flex items-center gap-2 rounded-2xl! px-4 py-2 text-sm"><RotateCcw size={14} /> Try again</button>
        </div>
      </div>
    </Glass>
  );
}

function Card({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Glass strong className="p-4 md:p-5">
      <h3 className="mb-2 flex items-center gap-2 text-[15px] font-medium text-white/90">{icon}{title}</h3>
      {children}
    </Glass>
  );
}

const TAG_ICON: Record<Plan['routine'][number]['tag'], ReactNode> = {
  commute: <Route size={15} />, school: <School size={15} />, exercise: <Footprints size={15} />, ventilation: <Wind size={15} />, health: <HeartPulse size={15} />,
};
const COST = { free: ['Free', '#34e0a1'], low: ['Low cost', '#facc15'], higher: ['Costs more', '#fb923c'] } as const;

function Result({ data }: { data: PlanResponse }) {
  const { plan } = data;
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="space-y-4">
      <Glass strong className="p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="chip text-[10px]!" data-testid="engine">{data.engine === 'ai' ? <><Sparkles size={11} /> AI plan · validated</> : <><ShieldCheck size={11} /> Rule-based plan</>}</span>
          {data.demoInput && <span className="chip text-[10px]!" data-testid="demo"><i className="h-1.5 w-1.5 rounded-full bg-amber-300/90" /> Demo input · sample household</span>}
          <span className="text-[11px] text-white/45">Generated {fmtIST(data.generatedAt)}</span>
        </div>
        <h2 className="mt-3 text-lg font-medium leading-snug text-white md:text-xl">{plan.headline}</h2>
        <p className="mt-1.5 text-xs text-white/50">{data.engineNote}</p>
      </Glass>

      <EvidencePanel ev={data.evidence} />

      <Card icon={<ClipboardList size={16} />} title="Your low-emission day">
        <ol className="divide-y divide-white/[0.06]">
          {plan.routine.map((s, i) => (
            <li key={i} className="flex gap-3 py-3">
              <div className="w-14 shrink-0 pt-0.5 text-sm font-medium tabular-nums text-ice-200">{s.time ?? 'All day'}</div>
              <div className="min-w-0">
                <div className="flex items-start gap-2 font-medium text-white/95"><span className="mt-0.5 shrink-0 text-ice-300">{TAG_ICON[s.tag]}</span>{s.title}</div>
                <p className="mt-0.5 text-sm text-white/65">{s.detail}</p>
                {s.why && <p className="mt-1 text-xs text-white/45">{s.why}</p>}
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <Card icon={<House size={16} />} title="Indoor air steps">
        <ul className="divide-y divide-white/[0.06]">
          {plan.indoor.map((s, i) => (
            <li key={i} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0"><div className="font-medium text-white/95">{s.title}</div><p className="mt-0.5 text-sm text-white/65">{s.detail}</p></div>
              <span className="chip shrink-0 text-[10px]!"><i className="h-1.5 w-1.5 rounded-full" style={{ background: COST[s.cost][1] }} />{COST[s.cost][0]}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card icon={<Scale size={16} />} title="Tradeoffs, in plain words">
        <div className="grid gap-2 sm:grid-cols-2">
          {plan.tradeoffs.map((t, i) => (
            <div key={i} className="rounded-2xl bg-white/[0.04] p-3 text-sm" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.07)' }}>
              <div className="font-medium text-white/95">{t.choice}</div>
              <p className="mt-1 text-white/70"><span className="text-leaf-400">You gain: </span>{t.gain}</p>
              <p className="mt-1 text-white/70"><span className="text-amber-300">It costs: </span>{t.cost}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card icon={<Leaf size={16} />} title="What changes">
        <ul className="space-y-1.5 text-sm text-white/80">{plan.impact.map((s, i) => <li key={i}>• {s}</li>)}</ul>
        <ul className="mt-3 space-y-1 border-t border-white/[0.06] pt-3 text-xs text-white/45">{plan.caveats.map((s, i) => <li key={i}>{s}</li>)}</ul>
      </Card>
    </motion.div>
  );
}

function Status({ label, tone }: { label: string; tone: 'ok' | 'off' }) {
  return <span className="chip shrink-0 text-[10px]!"><i className="h-1.5 w-1.5 rounded-full" style={{ background: tone === 'ok' ? '#34e0a1' : '#94a3b8' }} />{label}</span>;
}

function EvidencePanel({ ev }: { ev: Evidence }) {
  const f = ev.forecast;
  return (
    <Card icon={<Database size={16} />} title="Evidence behind this plan">
      <ul className="divide-y divide-white/[0.06] text-sm" data-testid="evidence">
        <li className="py-3">
          <div className="flex items-center justify-between gap-2"><span className="font-medium text-white/90">Model forecast</span><Status label={f.status === 'ok' ? 'Public data' : 'Unavailable'} tone={f.status === 'ok' ? 'ok' : 'off'} /></div>
          {f.status === 'ok' ? (
            <>
              <p className="mt-1 text-white/80">PM2.5 now <b>{ugm(f.current.pm25)}</b> · PM10 <b>{ugm(f.current.pm10)}</b> · next-24-hour average PM2.5 <b>{f.mean24} µg/m³</b></p>
              <p className="mt-1 text-xs text-white/45">For scale: India's 24-hour PM2.5 standard is 60 µg/m³ and the WHO guideline is 15. These are model estimates, not compliance measurements.</p>
              <p className="mt-1 text-xs text-white/45">Valid for {fmtLocal(f.validAt)} · fetched {fmtIST(f.fetchedAt)} · <a href={f.url} target="_blank" rel="noreferrer" className="text-ice-300 hover:underline">{f.source}</a> (CC BY 4.0)</p>
            </>
          ) : <p className="mt-1 text-xs text-white/55">{f.reason} Checked {fmtIST(f.fetchedAt)}.</p>}
        </li>
        <li className="py-3">
          <div className="flex items-center justify-between gap-2"><span className="font-medium text-white/90">Station observation</span><Status label="Unavailable" tone="off" /></div>
          <p className="mt-1 text-xs text-white/55">{ev.station.reason}</p>
        </li>
        <li className="py-3">
          <div className="flex items-center justify-between gap-2"><span className="font-medium text-white/90">Indian AQI (CPCB)</span><Status label="Not computed" tone="off" /></div>
          <p className="mt-1 text-xs text-white/55">{ev.indianAqi.reason}</p>
        </li>
      </ul>
    </Card>
  );
}
